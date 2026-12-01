import { armarRespuesta, respuestaDeRechazo } from './respuestas.mjs';
import { detectarComando } from '../interprete/comando.mjs';
import { interpretarRegistrar } from '../interprete/registrar.mjs';
import { interpretarVista } from '../interprete/vista.mjs';
import { interpretarCancelar } from '../interprete/cancelar.mjs';
import { normalizar } from '../interprete/normalizar.mjs';
import { diaTexto, horaTexto, hoyColombia, armarInicio, textoHoraAmbigua } from '../interprete/fecha-hora.mjs';
import { leerAclaracion } from '../interprete/aclaracion.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { registrarCita, cancelarPorDuena } from '../dominio/cita.mjs';
import { estaDadaDeBaja } from '../dominio/contacto.mjs';
import { armarVista } from '../dominio/vista.mjs';
import { seudonimo } from '../comun/seudonimo.mjs';
import { crearProgramacion } from '../recordatorios/programar.mjs';
import { programadorNulo } from '../recordatorios/programador.mjs';
import { crearAtenderRespuesta } from '../respuestas/aplicar-respuesta.mjs';

const LENTA_MS = 10000;
const VENCE_ACLARACION_MS = 30 * 60 * 1000;
const INTENTOS_CANCELAR = 2; // se relee una sola vez tras un conflicto de versión (OQ-H6-5)
const sinMetricas = { publicar() {} };

// Procesador: clasifica al remitente solo por su número (ADR-006) e interpreta los comandos de la dueña.
// Cualquier otro número → no responde. Nunca registra nombre, servicio, teléfono ni texto (ADR-007).
export function crearProcesador({ repo, canal, log, reloj = () => new Date(), metricas = sinMetricas, claveSeudonimo = () => undefined, programador = programadorNulo }) {
  const programacion = crearProgramacion({ repo, programador, log, metricas });
  const atenderRespuesta = crearAtenderRespuesta({ repo, canal, log, metricas, reloj });
  function fallo(r, mensaje) {
    log.error('fallo_almacen', { correlacion_id: mensaje.mensaje_id, error_tipo: r.error.codigo, resultado: 'error' });
    return { ok: false, error: r.error };
  }

  async function responder(mensaje, salon, codigo, variables, cita_id, inicio) {
    const envio = await canal.enviarTexto({
      destino: salon.numero_duena,
      codigo,
      texto: armarRespuesta(codigo, variables),
      referencia: { salon_id: salon.salon_id, cita_id, tipo_mensaje: 'respuesta_duena' },
    });
    if (!envio.ok) return envio;
    const latencia = Date.parse(envio.valor.aceptado_en) - Date.parse(mensaje.recibido_en);
    if (!Number.isNaN(latencia)) {
      metricas.publicar('LatenciaRespuestaDueña', latencia, 'Milliseconds');
      metricas.publicar('RespuestaDueñaLenta', latencia > LENTA_MS ? 1 : 0, 'Count');
    }
    log.info('respuesta_enviada', {
      correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, cita_id, codigo,
      mensaje_salida_id: envio.valor.mensaje_id, resultado: 'ok', duracion_ms: Date.now() - inicio,
    });
    return envio;
  }

  async function falloGuardado(mensaje, salon, operacion, error, inicio, extra = {}) {
    log.error('fallo_guardado', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, ...extra, operacion, error_tipo: error.codigo, resultado: 'error_al_guardar' });
    metricas.publicar('FallosGuardado', 1);
    const envio = await responder(mensaje, salon, 'R-07', {}, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'error_al_guardar' } };
  }

  async function rechazar(mensaje, salon, motivo, fecha, inicio) {
    // El dato faltante es un nombre interno, no un dato personal (ADR-007).
    const detalle = motivo === 'dato_faltante' ? { dato_faltante: fecha.dato_faltante } : {};
    log.info('RegistroRechazado', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, motivo, ...detalle, resultado: `rechazado:${motivo}` });
    metricas.publicar('RegistrosRechazados', 1, 'Count');
    const { codigo, variables } = respuestaDeRechazo(motivo, fecha);
    const envio = await responder(mensaje, salon, codigo, variables, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: `rechazado:${motivo}` } };
  }

  // Desde datos ya leídos (registro directo o tras la aclaración): fecha futura → duplicada → guardar.
  async function completarRegistro(mensaje, salon, datos, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    // Condición de la clienta antes de guardar (RB-07). Si no se puede leer se toma como activa: el emisor
    // vuelve a verificar antes de enviar (OQ-H10-7).
    const telefono_seudonimo = datos?.telefono ? seudonimo(datos.telefono, claveSeudonimo()) : null;
    let clienta_dada_de_baja = false;
    if (telefono_seudonimo) {
      const leido = await repo.buscarContactoClienta(telefono_seudonimo);
      if (leido.ok) clienta_dada_de_baja = estaDadaDeBaja(leido.valor);
      else log.warn('contacto_no_leido', { ...base, error_tipo: leido.error.codigo });
    }
    // El salon_id sale solo del remitente; el intérprete no lee ningún identificador de salón.
    const armado = registrarCita({ datos, salon_id: salon.salon_id, ahora: reloj(), clienta_dada_de_baja });
    if (!armado.ok) {
      const fecha = armado.motivo === 'fecha_pasada' ? { dia_texto: diaTexto(armado.inicio), hora_texto: horaTexto(armado.inicio) } : {};
      return rechazar(mensaje, salon, armado.motivo, fecha, inicio);
    }
    const { cita } = armado;
    const guardado = await repo.guardarCita(cita, { telefono_seudonimo });
    if (!guardado.ok) return falloGuardado(mensaje, salon, 'registrar', guardado.error, inicio);
    if (guardado.valor !== 'ok') {
      return rechazar(mensaje, salon, 'duplicada', { dia_texto: diaTexto(cita.inicio), hora_texto: horaTexto(cita.inicio) }, inicio);
    }
    // El Contacto de clienta permite reconocerla después (api-contract § 3). La cita ya está guardada: se confirma igual.
    const contacto = await repo.asegurarContactoClienta(telefono_seudonimo);
    if (!contacto.ok) {
      log.error('fallo_guardado', { ...base, cita_id: cita.cita_id, operacion: 'contacto_clienta', error_tipo: contacto.error.codigo });
      metricas.publicar('FallosGuardado', 1);
    }
    const recordatorios_programados = await programacion.programarRecordatorios({ cita, telefono_seudonimo, ahora: reloj(), correlacion_id: mensaje.mensaje_id });
    const evento = await repo.agregarEvento({
      tipo: 'CitaRegistrada', version: 1, salon_id: salon.salon_id, cita_id: cita.cita_id,
      causado_por: mensaje.mensaje_id, clave_idempotencia: `CitaRegistrada:${mensaje.mensaje_id}`,
      datos: { inicio: cita.inicio, clienta_dada_de_baja, recordatorios_programados },
    });
    const codigo = clienta_dada_de_baja ? 'R-01b' : 'R-01';
    if (evento.ok) log.info('CitaRegistrada', { ...base, cita_id: cita.cita_id, clienta_dada_de_baja, codigo_respuesta: codigo });
    else {
      // La cita ya existe: se confirma igual (OQ-H2-7).
      log.error('fallo_guardado', { ...base, cita_id: cita.cita_id, operacion: 'evento_cita_registrada', error_tipo: evento.error.codigo });
      metricas.publicar('FallosGuardado', 1);
    }
    const variables = { clienta: cita.nombre_clienta, servicio: cita.servicio, dia_texto: diaTexto(cita.inicio), hora_texto: horaTexto(cita.inicio) };
    const envio = await responder(mensaje, salon, codigo, variables, cita.cita_id, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'guardada', cita_id: cita.cita_id } };
  }

  async function preguntarHora(mensaje, salon, hora, inicio) {
    const envio = await responder(mensaje, salon, 'R-13', { hora: textoHoraAmbigua(hora) }, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'pendiente_aclaracion' } };
  }

  async function registrar(mensaje, salon, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    log.info('comando_interpretado', { ...base, tipo: 'registrar' });
    const ahora = reloj();
    const interpretado = interpretarRegistrar(mensaje.texto, hoyColombia(ahora));
    if (interpretado.ok) return completarRegistro(mensaje, salon, interpretado.datos, inicio);
    if (interpretado.motivo !== 'hora_ambigua') {
      return rechazar(mensaje, salon, interpretado.motivo, { dato_faltante: interpretado.dato_faltante }, inicio);
    }
    // La cita todavía no existe: se guarda la aclaración y se pregunta (api-contract § 3.1.1.1).
    const { datos, hora } = interpretado;
    const guardada = await repo.guardarAclaracion({
      salon_id: salon.salon_id, ...datos, hora_ambigua: hora.h, minutos: hora.mm,
      mensaje_origen: mensaje.mensaje_id, creada_en: ahoraColombia(ahora),
      vence_en: ahoraColombia(new Date(ahora.getTime() + VENCE_ACLARACION_MS)),
    });
    if (!guardada.ok) return falloGuardado(mensaje, salon, 'guardar_aclaracion', guardada.error, inicio);
    log.info('AclaracionPedida', { ...base, hora_ambigua: hora.h, resultado: 'pendiente_aclaracion' });
    return preguntarHora(mensaje, salon, hora, inicio);
  }

  // Mensaje de la dueña con una aclaración pendiente. Devuelve null si hay que seguir como si no la hubiera.
  async function atenderAclaracion(mensaje, salon, pendiente, comando, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    const descartar = async (motivo) => {
      const cierre = await repo.cerrarAclaracion(salon.salon_id, motivo);
      if (!cierre.ok) log.error('fallo_guardado', { ...base, operacion: 'cerrar_aclaracion', error_tipo: cierre.error.codigo });
      log.info('AclaracionDescartada', { ...base, motivo });
      return null;
    };
    if (reloj().getTime() > Date.parse(pendiente.vence_en)) return descartar('vencida');
    if (comando !== null) return descartar('otro_comando');

    const hora = { h: pendiente.hora_ambigua, mm: pendiente.minutos };
    const lectura = leerAclaracion(mensaje.texto, hora);
    if (!lectura) {
      log.info('AclaracionRepetida', base);
      return preguntarHora(mensaje, salon, hora, inicio);
    }
    log.info('AclaracionResuelta', { ...base, respuesta: lectura.respuesta, mensaje_origen: pendiente.mensaje_origen });
    const { nombre_clienta, telefono, servicio, fecha } = pendiente;
    const datos = { nombre_clienta, telefono, servicio, inicio: armarInicio(fecha, lectura) };
    // La cita se guarda antes de cerrar: si el cierre falla, un segundo "noche" da R-05 (Inv-CIT-04).
    const r = await completarRegistro(mensaje, salon, datos, inicio);
    const cierre = await repo.cerrarAclaracion(salon.salon_id, 'resuelta');
    if (!cierre.ok) log.error('fallo_guardado', { ...base, operacion: 'cerrar_aclaracion', error_tipo: cierre.error.codigo });
    return r;
  }

  // Comando Cancelar (api-contract § 3.1.2). Busca solo en el salón del remitente (ADR-006) y responde
  // solo a la dueña: a la clienta no se le avisa (US-01·1.3).
  async function cancelar(mensaje, salon, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    log.info('comando_interpretado', { ...base, tipo: 'cancelar' });
    const pedido = interpretarCancelar(mensaje.texto, hoyColombia(reloj()));
    if (!pedido.ok) return noEntendido(mensaje, salon, inicio);
    const { nombre_clienta, telefono } = pedido.datos;
    const nombre = normalizar(nombre_clienta);

    for (let intento = 1; intento <= INTENTOS_CANCELAR; intento++) {
      const busqueda = await repo.buscarCitasParaCancelar({ salon_id: salon.salon_id, inicio: pedido.datos.inicio });
      if (!busqueda.ok) return falloGuardado(mensaje, salon, 'cancelar', busqueda.error, inicio);
      const ahora = reloj();
      const coinciden = busqueda.valor.filter(({ cita }) => normalizar(cita.nombre_clienta) === nombre
        && (!telefono || cita.telefono === telefono) && Date.parse(cita.inicio) > ahora.getTime());
      if (coinciden.length !== 1) return noEncontrada(mensaje, salon, pedido.datos, coinciden.length, inicio);

      const [{ cita, telefono_seudonimo }] = coinciden;
      const cambio = cancelarPorDuena({ cita, ahora });
      if (!cambio.ok) return noEncontrada(mensaje, salon, pedido.datos, 0, inicio);
      const escrito = await repo.actualizarCita(cambio.cita, { version_esperada: cita.version, telefono_seudonimo });
      if (!escrito.ok) return falloGuardado(mensaje, salon, 'cancelar', escrito.error, inicio, { cita_id: cita.cita_id });
      if (escrito.valor === 'conflicto') {
        log.warn('cancelacion_conflicto', { ...base, cita_id: cita.cita_id, intento });
        continue;
      }
      return cancelada(mensaje, salon, cambio, inicio);
    }
    return falloGuardado(mensaje, salon, 'cancelar', { codigo: 'conflicto' }, inicio);
  }

  async function cancelada(mensaje, salon, { cita, estado_anterior }, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, cita_id: cita.cita_id };
    await programacion.omitirPendientes({ cita, correlacion_id: mensaje.mensaje_id, ahora: reloj() });
    const evento = await repo.agregarEvento({
      tipo: 'CitaCanceladaPorLaDueña', version: 1, salon_id: salon.salon_id, cita_id: cita.cita_id,
      causado_por: mensaje.mensaje_id, clave_idempotencia: `CitaCanceladaPorLaDueña:${mensaje.mensaje_id}`,
      datos: { estado_anterior },
    });
    if (evento.ok) log.info('CitaCanceladaPorLaDueña', { ...base, estado_anterior, resultado: 'cancelada' });
    else {
      // La cita ya está cancelada: se confirma igual (mismo criterio que OQ-H2-7).
      log.error('fallo_guardado', { ...base, operacion: 'evento_cita_cancelada', error_tipo: evento.error.codigo });
      metricas.publicar('FallosGuardado', 1);
    }
    const variables = { clienta: cita.nombre_clienta, dia_texto: diaTexto(cita.inicio), hora_texto: horaTexto(cita.inicio) };
    const envio = await responder(mensaje, salon, 'R-08', variables, cita.cita_id, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'cancelada', cita_id: cita.cita_id } };
  }

  // Ninguna coincidencia (o una cita pasada o final) → R-09; varias → R-09b sin cancelar ninguna.
  async function noEncontrada(mensaje, salon, { nombre_clienta, inicio: inicioCita }, coincidencias, inicio) {
    const ambigua = coincidencias > 1;
    const evento = await repo.agregarEvento({
      tipo: 'CancelacionNoEncontrada', version: 1, salon_id: salon.salon_id,
      causado_por: mensaje.mensaje_id, clave_idempotencia: `CancelacionNoEncontrada:${mensaje.mensaje_id}`,
      datos: { ambigua },
    });
    if (!evento.ok) log.error('fallo_guardado', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, operacion: 'evento_cancelacion_no_encontrada', error_tipo: evento.error.codigo });
    log.info('CancelacionNoEncontrada', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, ambigua, coincidencias, resultado: 'no_encontrada' });
    // R-09 repite el nombre que escribió la propia dueña (OQ-H6-8).
    const [codigo, variables] = ambigua
      ? ['R-09b', {}]
      : ['R-09', { clienta: nombre_clienta, dia_texto: diaTexto(inicioCita), hora_texto: horaTexto(inicioCita) }];
    const envio = await responder(mensaje, salon, codigo, variables, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'no_encontrada' } };
  }

  async function noEntendido(mensaje, salon, inicio) {
    log.info('comando_no_entendido', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, resultado: 'no_entendido' });
    const envio = await responder(mensaje, salon, 'R-06', {}, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: 'no_entendido' } };
  }

  // Comando Vista (api-contract § 3.1.3, FI-3): lee solo el día pedido del salón del remitente (ADR-006)
  // y responde solo a la dueña. Nunca se arma en otro camino (US-03·3.6).
  async function vista(mensaje, salon, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    log.info('comando_interpretado', { ...base, tipo: 'vista' });
    const pedido = interpretarVista(mensaje.texto, hoyColombia(reloj()));
    if (!pedido.ok) {
      log.info('VistaDiaNoEntendido', { ...base, resultado: 'dia_no_entendido' });
      const envio = await responder(mensaje, salon, 'R-12', {}, null, inicio);
      if (!envio.ok) return fallo(envio, mensaje);
      return { ok: true, valor: { clasificacion: 'duena', resultado: 'dia_no_entendido' } };
    }

    const lectura = await repo.listarCitasDelDia({ salon_id: salon.salon_id, dia: pedido.fecha });
    if (!lectura.ok) return falloGuardado(mensaje, salon, 'vista', lectura.error, inicio);
    const { confirmadas, sin_confirmar } = armarVista(lectura.valor);
    const lista = (citas) => citas.map((c) => `${horaTexto(c.inicio)} · ${c.nombre_clienta} · ${c.servicio}`).join('\n') || '— ninguna';
    const dia_texto = diaTexto(pedido.fecha);
    const conCitas = confirmadas.length + sin_confirmar.length > 0;
    const [codigo, variables, resultado] = conCitas
      ? ['R-10', { dia_texto, lista_confirmadas: lista(confirmadas), lista_sin_confirmar: lista(sin_confirmar) }, 'vista_enviada']
      : ['R-11', { dia_texto }, 'sin_citas'];
    const envio = await responder(mensaje, salon, codigo, variables, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);

    // Después de responder (OQ-H7-6): solo el día y cantidades, sin datos personales (ADR-007).
    const datos = { dia: pedido.fecha, cantidad_confirmadas: confirmadas.length, cantidad_sin_confirmar: sin_confirmar.length };
    const evento = await repo.agregarEvento({
      tipo: 'VistaEntregada', version: 1, salon_id: salon.salon_id,
      causado_por: mensaje.mensaje_id, clave_idempotencia: `VistaEntregada:${mensaje.mensaje_id}`, datos,
    });
    // La dueña ya tiene su vista: el evento es solo medición, sin FallosGuardado (OQ-H7-4).
    if (!evento.ok) log.error('fallo_guardado', { ...base, operacion: 'evento_vista_entregada', error_tipo: evento.error.codigo });
    log.info('VistaEntregada', { ...base, ...datos, por_defecto: pedido.por_defecto, resultado });
    return { ok: true, valor: { clasificacion: 'duena', resultado } };
  }

  // Clienta o número desconocido: nunca recibe respuesta ni toca la vista o la aclaración (security-design § 4.2).
  // Las dos callan igual, así que la respuesta no revela si el número es de una clienta. La clienta solo puede
  // confirmar o cancelar sus propias citas (H9); un comando suyo se clasifica igual y termina no entendido.
  async function noDuena(mensaje, inicio) {
    const telefono_seudonimo = seudonimo(mensaje.telefono_remitente, claveSeudonimo());
    const contacto = await repo.buscarContactoClienta(telefono_seudonimo);
    // Si la búsqueda falla se trata como desconocido: el resultado visible es el mismo y no vale reintentar.
    const remitente = contacto.ok && contacto.valor ? 'clienta' : 'desconocido';
    const base = { correlacion_id: mensaje.mensaje_id, telefono_seudonimo };
    log.info('remitente_clasificado', { ...base, remitente, resultado: remitente === 'clienta' ? 'respuesta' : 'sin_efecto', duracion_ms: Date.now() - inicio });
    const comando = detectarComando(mensaje.texto);
    if (comando) log.warn('comando_de_no_duena', { ...base, remitente, tipo_comando: comando });
    if (remitente === 'clienta') return atenderRespuesta(mensaje, telefono_seudonimo, inicio);
    return { ok: true, valor: { clasificacion: remitente, resultado: 'sin_efecto' } };
  }

  return {
    async procesar(mensaje) {
      const inicio = Date.now();
      const registro = await repo.registrarMensajeProcesado(mensaje.mensaje_id);
      if (!registro.ok) return fallo(registro, mensaje);
      if (registro.valor === 'ya_procesado') {
        log.info('mensaje_repetido', { correlacion_id: mensaje.mensaje_id, resultado: 'ya_procesado' });
        return { ok: true, valor: { clasificacion: null, resultado: 'ya_procesado' } };
      }

      const busqueda = await repo.buscarSalonPorNumero(mensaje.telefono_remitente);
      if (!busqueda.ok) return fallo(busqueda, mensaje);
      const salon = busqueda.valor;

      if (!salon) return noDuena(mensaje, inicio);

      log.info('remitente_clasificado', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, remitente: 'duena' });
      const comando = detectarComando(mensaje.texto);
      // La aclaración se lee solo con el salon_id del remitente (ADR-006).
      const pendiente = await repo.leerAclaracion(salon.salon_id);
      if (!pendiente.ok) return falloGuardado(mensaje, salon, 'leer_aclaracion', pendiente.error, inicio);
      if (pendiente.valor) {
        const r = await atenderAclaracion(mensaje, salon, pendiente.valor, comando, inicio);
        if (r) return r;
      }
      if (comando === 'registrar') return registrar(mensaje, salon, inicio);
      if (comando === 'vista') return vista(mensaje, salon, inicio);
      if (comando === 'cancelar') return cancelar(mensaje, salon, inicio);
      return noEntendido(mensaje, salon, inicio);
    },
  };
}
