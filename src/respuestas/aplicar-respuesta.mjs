import { clasificarRespuesta } from '../interprete/respuesta-clienta.mjs';
import { detectarComando } from '../interprete/comando.mjs';
import { aplicarRespuesta } from '../dominio/cita.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { crearAplicarBaja } from './aplicar-baja.mjs';
import { crearAvisarDuena } from './avisar-duena.mjs';

const INTENTOS = 2; // se relee una sola vez tras un conflicto de versión (mismo criterio que OQ-H6-5)
const LARGO_RESPONDE_A = 256;
const sinMetricas = { publicar() {} };

// Respuesta de la clienta (api-contract § 3.3): clasifica, asocia la cita solo desde el número remitente
// (security § 4.2), aplica la transición y guarda la respuesta (RF-12). Solo le contesta la baja (R-20, H10).
// Nunca registra ni guarda el texto, el nombre, el servicio ni el teléfono (ADR-007, OQ-H9-3).
export function crearAtenderRespuesta({ repo, canal, log, metricas = sinMetricas, reloj = () => new Date(), avisarDuena = crearAvisarDuena({ repo, canal, log, metricas, reloj }) }) {
  const aplicarBaja = crearAplicarBaja({ repo, canal, log, metricas, reloj });
  async function citaAsociada(mensaje, telefono_seudonimo, base) {
    const r = mensaje.responde_a;
    if (typeof r === 'string' && r.length > 0 && r.length <= LARGO_RESPONDE_A) {
      const citado = await repo.buscarRecordatorioPorMensaje(r);
      if (!citado.ok) return citado;
      if (citado.valor?.telefono_seudonimo === telefono_seudonimo) return { ok: true, valor: { cita_id: citado.valor.cita_id, via: 'responde_a' } };
      if (citado.valor) log.warn('responde_a_ajeno', base);
    }
    const ultimo = await repo.buscarUltimoRecordatorioDeTelefono(telefono_seudonimo);
    if (!ultimo.ok) return ultimo;
    return { ok: true, valor: ultimo.valor ? { cita_id: ultimo.valor.cita_id, via: 'mas_reciente' } : { cita_id: null, via: 'ninguna' } };
  }

  async function evento(tipo, cita, mensaje, datos) {
    const e = await repo.agregarEvento({
      tipo, version: 1, salon_id: cita.salon_id, cita_id: cita.cita_id, causado_por: mensaje.mensaje_id,
      clave_idempotencia: `${tipo}:${mensaje.mensaje_id}`, datos: { respuesta_id: mensaje.mensaje_id, ...datos },
    });
    if (!e.ok) log.error('fallo_guardado', { correlacion_id: mensaje.mensaje_id, cita_id: cita.cita_id, operacion: `evento_${tipo}`, error_tipo: e.error.codigo });
  }

  function falloAlmacen(mensaje, error, operacion) {
    log.error('fallo_almacen', { correlacion_id: mensaje.mensaje_id, operacion, error_tipo: error.codigo, resultado: 'error' });
    metricas.publicar('FallosGuardado', 1);
    return { ok: false, error };
  }

  // Lee la cita, decide y escribe con versión. Devuelve el resultado de aplicarRespuesta o un error.
  async function decidir(cita_id, clasificacion, recibida_en, mensaje) {
    for (let intento = 1; intento <= INTENTOS; intento++) {
      const leida = await repo.buscarCitaPorId(cita_id);
      if (!leida.ok) return leida;
      if (!leida.valor) return { ok: true, valor: { aplicada: false, motivo: 'cita_inexistente' } };
      const { cita, telefono_seudonimo } = leida.valor;
      const r = aplicarRespuesta({ cita, clasificacion, recibida_en });
      if (!r.aplicada) return { ok: true, valor: { ...r, cita } };
      const w = await repo.actualizarCita(r.cita, { version_esperada: cita.version, telefono_seudonimo });
      if (!w.ok) return w;
      if (w.valor === 'ok') return { ok: true, valor: r };
      log.warn('respuesta_conflicto', { correlacion_id: mensaje.mensaje_id, cita_id, intento });
    }
    return { ok: false, error: { codigo: 'conflicto' } };
  }

  return async function atenderRespuesta(mensaje, telefono_seudonimo, inicio = Date.now()) {
    const base = { correlacion_id: mensaje.mensaje_id, telefono_seudonimo };
    // Un comando de la dueña escrito por la clienta no es una respuesta: queda no entendido (api-contract § 3).
    // Solo cuenta como comando si trae datos ("Cancelar: …"); "cancelar porfa" es una respuesta (decisiones H9).
    const { clasificacion, tipo_contenido } = detectarComando(mensaje.texto) && mensaje.texto.includes(':')
      ? { clasificacion: 'no_entendida', tipo_contenido: 'texto' }
      : clasificarRespuesta(mensaje.texto);
    const recibida_en = mensaje.recibido_en ?? ahoraColombia(reloj());

    const asociada = await citaAsociada(mensaje, telefono_seudonimo, base);
    if (!asociada.ok) return falloAlmacen(mensaje, asociada.error, 'cita_asociada');
    const { via } = asociada.valor;
    let { cita_id } = asociada.valor;

    let resultado = { aplicada: false, motivo: 'sin_recordatorio' };
    if (cita_id) {
      const d = await decidir(cita_id, clasificacion, recibida_en, mensaje);
      if (!d.ok) return falloAlmacen(mensaje, d.error, 'aplicar_respuesta');
      resultado = d.valor;
      if (resultado.motivo === 'cita_inexistente') cita_id = null;
    }
    const cita = resultado.cita;

    if (resultado.aplicada) {
      const datos = resultado.evento === 'CitaCanceladaPorLaClienta' ? { estado_anterior: resultado.estado_anterior } : {};
      await evento(resultado.evento, cita, mensaje, datos);
      log.info(resultado.evento, { ...base, salon_id: cita.salon_id, cita_id, ...datos });
      // Aviso a la dueña en la misma transición (RFC § 5.9, FI-5). Si falla, la cita queda igual
      // y el mensaje no se reintenta: el aviso tiene sus propios reintentos (ADR-004).
      await avisarDuena.avisar({ cita, evento: resultado.evento, respuesta_id: mensaje.mensaje_id });
    } else if (clasificacion === 'no_entendida') {
      if (cita) await evento('RespuestaNoEntendida', cita, mensaje, { tipo_contenido });
      log.info('RespuestaNoEntendida', { ...base, cita_id, tipo_contenido });
    }
    // La baja no cambia la cita (Inv-CON-04): la respuesta queda no aplicada con motivo baja.
    if (clasificacion === 'baja') {
      const b = await aplicarBaja({ mensaje, telefono_seudonimo, inicio });
      if (!b.ok) return b;
    }

    const respuesta = {
      mensaje_id: mensaje.mensaje_id, cita_id, salon_id: cita?.salon_id ?? null, telefono_seudonimo, clasificacion, tipo_contenido,
      recibida_en, aplicada: resultado.aplicada, motivo: resultado.aplicada ? null : resultado.motivo, via_asociacion: via,
    };
    const g = await repo.guardarRespuesta(respuesta);
    if (!g.ok) return falloAlmacen(mensaje, g.error, 'guardar_respuesta');

    log.info('respuesta_clasificada', {
      ...base, salon_id: respuesta.salon_id, cita_id, clasificacion, tipo_contenido, via_asociacion: via,
      aplicada: respuesta.aplicada, motivo: respuesta.motivo, resultado: respuesta.aplicada ? 'aplicada' : 'sin_efecto',
      duracion_ms: Date.now() - inicio,
    });
    return { ok: true, valor: { clasificacion: 'clienta', resultado: respuesta.aplicada ? 'aplicada' : 'sin_efecto', cita_id, aplicada: respuesta.aplicada, motivo: respuesta.motivo } };
  };
}
