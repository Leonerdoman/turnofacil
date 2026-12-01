import { TIPOS, PLANTILLA_DE_TIPO, LIMITE_RETRASO_S, decidirEnvio, decidirTrasError, retrasoS, isoColombia } from '../dominio/recordatorio.mjs';
import { horaTexto } from '../interprete/fecha-hora.mjs';
import { nombreTarea } from './programador.mjs';

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const sinMetricas = { publicar() {} };

// Carga opaca (api-contract § 4.3): solo version, cita_id y tipo. Lo demás sale de lo guardado (security § 2.5).
export const esCargaRecordatorio = (c) => !!c && c.version === 1 && typeof c.cita_id === 'string' && ULID.test(c.cita_id) && TIPOS.includes(c.tipo);

// Emisor: reserva, verifica justo antes de enviar, una sola llamada al canal y guarda el resultado (RF-12).
export function crearEmisor({ repo, canal, log, metricas = sinMetricas, reloj = () => new Date() }) {
  async function evento(rec, tipo, datos) {
    const r = await repo.agregarEvento({
      tipo, version: 1, salon_id: rec.salon_id, cita_id: rec.cita_id, causado_por: nombreTarea(rec.cita_id, rec.tipo),
      clave_idempotencia: `${tipo}:${rec.cita_id}:${rec.tipo}`, datos: { tipo: rec.tipo, ...datos },
    });
    if (!r.ok) log.error('fallo_guardado', { correlacion_id: nombreTarea(rec.cita_id, rec.tipo), operacion: `evento_${tipo}`, error_tipo: r.error.codigo });
  }

  async function guardar(rec, cambios, base) {
    const w = await repo.actualizarRecordatorio({ ...rec, ...cambios }, { version_esperada: rec.version });
    // Queda en enviando y el vigilante lo libera tras 60 s (OQ-H8-8).
    if (!w.ok || w.valor !== 'ok') log.error('fallo_guardado', { ...base, operacion: 'recordatorio', error_tipo: w.ok ? 'conflicto' : w.error.codigo });
  }

  return async function emitirRecordatorio(carga, { via = 'emisor' } = {}) {
    if (!esCargaRecordatorio(carga)) {
      log.warn('carga_invalida', { resultado: 'carga_invalida' });
      return { resultado: 'carga_invalida' };
    }
    const { cita_id, tipo } = carga;
    const ahora = reloj();
    const base = { correlacion_id: nombreTarea(cita_id, tipo), cita_id, tipo, via };
    const reserva = await repo.reservarEnvio(cita_id, tipo, { ahora });
    if (!reserva.ok) {
      log.error('fallo_almacen', { ...base, error_tipo: reserva.error.codigo, resultado: 'error' });
      return { resultado: 'error_almacen' };
    }
    if (reserva.valor.reserva !== 'ganada') {
      log.info('reserva_perdida', { ...base, resultado: 'perdida' });
      return { resultado: 'perdida' };
    }
    const rec = reserva.valor.recordatorio;
    Object.assign(base, { salon_id: rec.salon_id });
    log.info('reserva_ganada', base);

    // Un reintento que ya no llega a tiempo no se vuelve a enviar (Inv-REC-05).
    if (rec.estado_previo === 'reintentar') {
      const d = decidirTrasError({ recordatorio: rec, error: { tipo: 'transitorio' }, ahora, inicio: rec.inicio });
      if (d.estado === 'incumplido') return incumplido(rec, ahora, base, rec.intentos.at(-1)?.error_tipo ?? null);
      if (Date.parse(rec.proximo_intento_en) > ahora.getTime()) {
        await guardar(rec, { estado: 'reintentar' }, base);
        return { resultado: 'reintentar' };
      }
    }

    const leida = await repo.buscarCitaPorId(cita_id);
    if (!leida.ok) {
      await guardar(rec, { estado: 'reintentar', proximo_intento_en: isoColombia(ahora.getTime()) }, base);
      return { resultado: 'reintentar' };
    }
    const cita = leida.valor?.cita ?? null;
    const salon = cita ? await repo.buscarSalonPorId(cita.salon_id) : { ok: true, valor: null };
    const contacto = leida.valor ? await repo.buscarContactoClienta(leida.valor.telefono_seudonimo) : { ok: true, valor: null };
    const decision = decidirEnvio({ cita, salon: salon.ok ? salon.valor : null, contacto: contacto.ok ? contacto.valor : null });
    log.info('verificacion_previa', { ...base, resultado: decision === 'enviar' ? 'enviar' : decision.omitir });
    if (decision !== 'enviar') {
      const estado = decision.omitir === 'clienta_dada_de_baja' ? 'omitido_por_baja' : 'omitido';
      await guardar(rec, { estado, omitido_en: isoColombia(ahora.getTime()) }, base);
      await evento(rec, 'RecordatorioOmitido', { motivo: decision.omitir });
      log.info('RecordatorioOmitido', { ...base, motivo: decision.omitir, resultado: estado });
      return { resultado: estado };
    }

    const envio = await canal.enviarPlantilla({
      destino: cita.telefono,
      plantilla: PLANTILLA_DE_TIPO[tipo],
      variables: [cita.nombre_clienta, cita.servicio, salon.valor.nombre_salon, horaTexto(cita.inicio)],
      referencia: { salon_id: cita.salon_id, cita_id, tipo_mensaje: `recordatorio_${tipo}` },
    });
    const momento = reloj();
    if (envio.ok) {
      const retraso_s = retrasoS(rec, momento);
      const tarde = retraso_s > LIMITE_RETRASO_S;
      const intentos = [...rec.intentos, { en: isoColombia(momento.getTime()), resultado: 'aceptado', via }];
      const estado = tarde ? 'enviado_tarde' : 'enviado';
      const enviado_en = isoColombia(momento.getTime());
      await guardar(rec, { estado, intentos, enviado_en, retraso_s, via, mensaje_salida_id: envio.valor.mensaje_id }, base);
      // Índices para asociar la respuesta de la clienta (H9). Si fallan, el recordatorio queda enviado igual.
      const indice = await repo.registrarEnvioARespuesta({ mensaje_salida_id: envio.valor.mensaje_id, cita_id, tipo, telefono_seudonimo: leida.valor.telefono_seudonimo, enviado_en });
      if (!indice.ok) {
        log.error('fallo_guardado', { ...base, operacion: 'indice_respuesta', error_tipo: indice.error.codigo });
        metricas.publicar('FallosGuardado', 1);
      }
      await evento(rec, 'RecordatorioEnviado', { retraso_s, via, intentos: intentos.length, tarde });
      log.info('RecordatorioEnviado', { ...base, retraso_s, intentos: intentos.length, tarde, resultado: estado });
      metricas.publicar('RetrasoEnvio', retraso_s);
      return { resultado: estado };
    }

    // ErrorCanal: se guarda el tipo y el código del proveedor, nunca el detalle (ADR-007).
    const error = envio.error ?? {};
    const error_tipo = error.tipo === 'permanente' ? 'permanente' : 'transitorio';
    const intento = { en: isoColombia(momento.getTime()), resultado: 'error', error_tipo, codigo_proveedor: error.codigo_proveedor ?? null, via };
    const conIntento = { ...rec, intentos: [...rec.intentos, intento] };
    const d = decidirTrasError({ recordatorio: rec, error: { tipo: error_tipo }, ahora: momento, inicio: rec.inicio });
    log.warn('reintento_envio', { ...base, intento: conIntento.intentos.length, error_tipo, codigo_proveedor: intento.codigo_proveedor, resultado: d.estado });
    if (d.estado === 'incumplido') return incumplido(conIntento, momento, base, error_tipo);
    if (d.estado === 'no_entregable') {
      await guardar(rec, { intentos: conIntento.intentos, estado: 'no_entregable' }, base);
      await evento(rec, 'MensajeNoEntregado', { origen: 'rechazo_envio', codigo_proveedor: intento.codigo_proveedor });
      log.error('MensajeNoEntregado', { ...base, origen: 'rechazo_envio', codigo_proveedor: intento.codigo_proveedor, resultado: 'no_entregable' });
      metricas.publicar('MensajesNoEntregados', 1);
      return { resultado: 'no_entregable' };
    }
    await guardar(rec, { intentos: conIntento.intentos, estado: 'reintentar', proximo_intento_en: d.proximo_intento_en }, base);
    return { resultado: 'reintentar' };
  };

  async function incumplido(rec, ahora, base, ultimo_error) {
    const segundos = retrasoS(rec, ahora);
    await guardar(rec, { estado: 'incumplido' }, base);
    await evento(rec, 'RecordatorioIncumplido', { intentos: rec.intentos.length, ultimo_error });
    log.error('RecordatorioIncumplido', { ...base, intentos: rec.intentos.length, ultimo_error, retraso_s: segundos, resultado: 'incumplido' });
    // Sin alarma propia: se publica como RetrasoEnvio para que AL-01 avise (OQ-H8-2).
    metricas.publicar('RetrasoEnvio', segundos);
    return { resultado: 'incumplido' };
  }
}
