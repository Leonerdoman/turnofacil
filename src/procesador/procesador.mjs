import { armarRespuesta, respuestaDeRechazo } from './respuestas.mjs';
import { detectarComando } from '../interprete/comando.mjs';
import { interpretarRegistrar } from '../interprete/registrar.mjs';
import { interpretarVista } from '../interprete/vista.mjs';
import { diaTexto, horaTexto, hoyColombia } from '../interprete/fecha-hora.mjs';
import { registrarCita } from '../dominio/cita.mjs';
import { seudonimo } from '../comun/seudonimo.mjs';

const LENTA_MS = 10000;
const sinMetricas = { publicar() {} };
// Listas de la vista (api-contract § 3.1.3). cancelada_duena no aparece (RB-10).
const CONFIRMADAS = ['confirmada', 'confirmada_cerrada'];
const SIN_CONFIRMAR = ['guardada', 'sin_confirmar', 'cancelada_clienta', 'cancelada_clienta_cerrada'];

// Procesador: clasifica al remitente solo por su número (ADR-006) e interpreta los comandos de la dueña.
// Cualquier otro número → no responde. Nunca registra nombre, servicio, teléfono ni texto (ADR-007).
export function crearProcesador({ repo, canal, log, reloj = () => new Date(), metricas = sinMetricas, claveSeudonimo = () => undefined }) {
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

  async function registrar(mensaje, salon, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    log.info('comando_interpretado', { ...base, tipo: 'registrar' });
    const ahora = reloj();
    const interpretado = interpretarRegistrar(mensaje.texto, hoyColombia(ahora));
    // El salon_id sale solo del remitente; el intérprete no lee ningún identificador de salón.
    const armado = interpretado.ok
      ? registrarCita({ datos: interpretado.datos, salon_id: salon.salon_id, ahora })
      : interpretado;
    let motivo = armado.ok ? null : armado.motivo;
    let fecha = {};
    if (motivo === 'fecha_pasada') fecha = { dia_texto: diaTexto(armado.inicio), hora_texto: horaTexto(armado.inicio) };
    if (motivo === 'dato_faltante') fecha = { dato_faltante: armado.dato_faltante };

    if (armado.ok) {
      const { cita } = armado;
      const guardado = await repo.guardarCita(cita, { telefono_seudonimo: seudonimo(cita.telefono, claveSeudonimo()) });
      if (!guardado.ok) {
        log.error('fallo_guardado', { ...base, operacion: 'registrar', error_tipo: guardado.error.codigo, resultado: 'error_al_guardar' });
        metricas.publicar('FallosGuardado', 1);
        const envio = await responder(mensaje, salon, 'R-07', {}, null, inicio);
        if (!envio.ok) return fallo(envio, mensaje);
        return { ok: true, valor: { clasificacion: 'duena', resultado: 'error_al_guardar' } };
      }
      if (guardado.valor === 'ok') {
        const evento = await repo.agregarEvento({
          tipo: 'CitaRegistrada', version: 1, salon_id: salon.salon_id, cita_id: cita.cita_id,
          causado_por: mensaje.mensaje_id, clave_idempotencia: `CitaRegistrada:${mensaje.mensaje_id}`,
          datos: { inicio: cita.inicio, clienta_dada_de_baja: false, recordatorios_programados: [] },
        });
        if (evento.ok) log.info('CitaRegistrada', { ...base, cita_id: cita.cita_id });
        else {
          // La cita ya existe: se confirma igual (OQ-H2-7).
          log.error('fallo_guardado', { ...base, cita_id: cita.cita_id, operacion: 'evento_cita_registrada', error_tipo: evento.error.codigo });
          metricas.publicar('FallosGuardado', 1);
        }
        const variables = { clienta: cita.nombre_clienta, servicio: cita.servicio, dia_texto: diaTexto(cita.inicio), hora_texto: horaTexto(cita.inicio) };
        const envio = await responder(mensaje, salon, 'R-01', variables, cita.cita_id, inicio);
        if (!envio.ok) return fallo(envio, mensaje);
        return { ok: true, valor: { clasificacion: 'duena', resultado: 'guardada', cita_id: cita.cita_id } };
      }
      motivo = 'duplicada';
      fecha = { dia_texto: diaTexto(cita.inicio), hora_texto: horaTexto(cita.inicio) };
    }

    // El dato faltante es un nombre interno, no un dato personal (ADR-007).
    const detalle = motivo === 'dato_faltante' ? { dato_faltante: armado.dato_faltante } : {};
    log.info('RegistroRechazado', { ...base, motivo, ...detalle, resultado: `rechazado:${motivo}` });
    metricas.publicar('RegistrosRechazados', 1, 'Count');
    const { codigo, variables } = respuestaDeRechazo(motivo, fecha);
    const envio = await responder(mensaje, salon, codigo, variables, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: `rechazado:${motivo}` } };
  }

  async function vista(mensaje, salon, inicio) {
    const base = { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id };
    log.info('comando_interpretado', { ...base, tipo: 'vista' });
    const pedido = interpretarVista(mensaje.texto, hoyColombia(reloj()));
    let codigo = 'R-12';
    let variables = {};
    if (pedido.ok) {
      const lectura = await repo.listarCitas(salon.salon_id);
      if (!lectura.ok) return fallo(lectura, mensaje);
      const delDia = lectura.valor
        .filter((c) => c.inicio.slice(0, 10) === pedido.fecha)
        .sort((a, b) => a.inicio.localeCompare(b.inicio));
      const lista = (estados) => delDia.filter((c) => estados.includes(c.estado))
        .map((c) => `${horaTexto(c.inicio)} · ${c.nombre_clienta} · ${c.servicio}`).join('\n') || '— ninguna';
      const visibles = delDia.filter((c) => CONFIRMADAS.includes(c.estado) || SIN_CONFIRMAR.includes(c.estado));
      const dia_texto = diaTexto(pedido.fecha);
      codigo = visibles.length ? 'R-10' : 'R-11';
      variables = { dia_texto, lista_confirmadas: lista(CONFIRMADAS), lista_sin_confirmar: lista(SIN_CONFIRMAR) };
    }
    const envio = await responder(mensaje, salon, codigo, variables, null, inicio);
    if (!envio.ok) return fallo(envio, mensaje);
    return { ok: true, valor: { clasificacion: 'duena', resultado: pedido.ok ? 'vista' : 'dia_no_entendido' } };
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

      if (!salon) {
        log.info('remitente_clasificado', { correlacion_id: mensaje.mensaje_id, remitente: 'no_duena', resultado: 'sin_efecto', duracion_ms: Date.now() - inicio });
        return { ok: true, valor: { clasificacion: 'no_duena', resultado: 'sin_efecto' } };
      }

      log.info('remitente_clasificado', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, remitente: 'duena' });
      const comando = detectarComando(mensaje.texto);
      if (comando === 'registrar') return registrar(mensaje, salon, inicio);
      if (comando === 'vista') return vista(mensaje, salon, inicio);

      log.info('comando_no_entendido', { correlacion_id: mensaje.mensaje_id, salon_id: salon.salon_id, resultado: 'no_entendido' });
      const envio = await responder(mensaje, salon, 'R-06', {}, null, inicio);
      if (!envio.ok) return fallo(envio, mensaje);
      return { ok: true, valor: { clasificacion: 'duena', resultado: 'no_entendido' } };
    },
  };
}
