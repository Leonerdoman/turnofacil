import { PLANTILLA_AVISO, tipoDeAviso, variablesDelAviso, decidirAvisoTrasError } from '../dominio/aviso.mjs';
import { isoColombia } from '../dominio/recordatorio.mjs';

const sinMetricas = { publicar() {} };

// Aviso a la dueña (RF-09, FI-5): se envía en la misma transición que cancela o reconfirma (ADR-009).
// El destino sale siempre del salón de la cita, nunca del mensaje (Inv-AVI-02, security § 4.2).
// El nombre y el servicio viajan solo como variables de la plantilla: no van al aviso guardado,
// a la referencia, a los registros ni a los eventos (ADR-007). Nunca lanza.
export function crearAvisarDuena({ repo, canal, log, metricas = sinMetricas, reloj = () => new Date() }) {
  function falloGuardado(base, error) {
    log.error('fallo_guardado', { ...base, operacion: 'aviso', error_tipo: error?.codigo ?? 'conflicto' });
    metricas.publicar('FallosGuardado', 1);
  }

  async function evento(aviso, tipo, clave, datos) {
    const e = await repo.agregarEvento({
      tipo, version: 1, salon_id: aviso.salon_id, cita_id: aviso.cita_id, causado_por: aviso.respuesta_id,
      clave_idempotencia: clave, datos: { tipo: aviso.tipo, secuencia: aviso.secuencia, respuesta_id: aviso.respuesta_id, ...datos },
    });
    if (!e.ok) log.error('fallo_guardado', { correlacion_id: aviso.respuesta_id, cita_id: aviso.cita_id, operacion: `evento_${tipo}`, error_tipo: e.error.codigo });
  }

  async function guardar(aviso, cambios, base) {
    const w = await repo.actualizarAviso({ ...aviso, ...cambios }, { version_esperada: aviso.version });
    if (!w.ok || w.valor !== 'ok') {
      falloGuardado(base, w.ok ? null : w.error);
      return false;
    }
    return true;
  }

  // Un intento de envío y su resultado guardado (pasos 4 a 6 del plan).
  async function enviar(aviso, cita, base) {
    const salon = await repo.buscarSalonPorId(cita.salon_id);
    if (!salon.ok) {
      falloGuardado(base, salon.error);
      return { resultado: 'error_almacen' };
    }
    if (!salon.valor?.numero_duena) {
      log.warn('aviso_sin_destino', { ...base, resultado: 'sin_destino' });
      await guardar(aviso, { estado: 'no_entregado' }, base);
      return { resultado: 'sin_destino' };
    }
    const envio = await canal.enviarPlantilla({
      destino: salon.valor.numero_duena,
      plantilla: PLANTILLA_AVISO,
      variables: variablesDelAviso({ cita, tipo: aviso.tipo }),
      referencia: { salon_id: cita.salon_id, cita_id: cita.cita_id, tipo_mensaje: 'aviso_a_duena' },
    });
    const momento = reloj();
    const en = isoColombia(momento.getTime());
    if (envio.ok) {
      const intentos = [...aviso.intentos, { en, resultado: 'aceptado', via: base.via }];
      await guardar(aviso, { estado: 'enviado', intentos, enviado_en: en, mensaje_salida_id: envio.valor.mensaje_id }, base);
      await evento(aviso, 'AvisoDeCancelacionEnviado', `AvisoDeCancelacionEnviado:${aviso.cita_id}:${aviso.secuencia}`, { mensaje_id: envio.valor.mensaje_id });
      log.info('AvisoDeCancelacionEnviado', { ...base, intentos: intentos.length, resultado: 'enviado' });
      return { resultado: 'enviado' };
    }

    // ErrorCanal: se guarda el tipo y el código del proveedor, nunca el detalle (ADR-007).
    const error = envio.error ?? {};
    const error_tipo = error.tipo === 'permanente' ? 'permanente' : 'transitorio';
    const codigo_proveedor = error.codigo_proveedor ?? null;
    const intentos = [...aviso.intentos, { en, resultado: 'error', error_tipo, codigo_proveedor, via: base.via }];
    const d = decidirAvisoTrasError({ aviso: { ...aviso, intentos }, error: { tipo: error_tipo }, ahora: momento });
    log.warn('aviso_reintento', { ...base, intento: intentos.length, error_tipo, codigo_proveedor, resultado: d.estado });
    if (d.estado === 'reintentar') {
      if (await guardar(aviso, { estado: 'reintentar', intentos, proximo_intento_en: d.proximo_intento_en }, base)) {
        const g = await repo.guardarAgendaAviso({ cita_id: aviso.cita_id, respuesta_id: aviso.respuesta_id, proximo_intento_en: d.proximo_intento_en });
        if (!g.ok) falloGuardado(base, g.error);
      }
      return { resultado: 'reintentar' };
    }
    await guardar(aviso, { estado: 'no_entregado', intentos }, base);
    await evento(aviso, 'MensajeNoEntregado', `MensajeNoEntregado:${aviso.cita_id}:aviso_a_duena:${aviso.secuencia}`,
      { tipo_mensaje: 'aviso_a_duena', origen: 'rechazo_envio', codigo_proveedor });
    log.error('MensajeNoEntregado', { ...base, tipo_mensaje: 'aviso_a_duena', origen: 'rechazo_envio', codigo_proveedor, resultado: 'no_entregado' });
    metricas.publicar('MensajesNoEntregados', 1);
    return { resultado: 'no_entregado' };
  }

  const baseDe = (aviso, via) => ({
    correlacion_id: aviso.respuesta_id, salon_id: aviso.salon_id, cita_id: aviso.cita_id, tipo: aviso.tipo, secuencia: aviso.secuencia, via,
  });

  async function avisar({ cita, evento: tipoEvento, respuesta_id }) {
    const tipo = tipoDeAviso(tipoEvento);
    if (!tipo) return { resultado: 'sin_aviso' };
    try {
      const base = { correlacion_id: respuesta_id, salon_id: cita.salon_id, cita_id: cita.cita_id, tipo, via: 'procesador' };
      const previos = await repo.listarAvisosDeCita(cita.cita_id);
      if (!previos.ok) {
        falloGuardado(base, previos.error);
        return { resultado: 'error_almacen' };
      }
      const nuevo = {
        cita_id: cita.cita_id, salon_id: cita.salon_id, respuesta_id, tipo,
        secuencia: previos.valor.filter((a) => a.respuesta_id !== respuesta_id).length + 1,
        estado: 'pendiente', intentos: [], creado_en: isoColombia(reloj().getTime()),
      };
      const c = await repo.crearAviso(nuevo);
      if (!c.ok) {
        falloGuardado(base, c.error);
        return { resultado: 'error_almacen' };
      }
      // Un mensaje repetido de la cola no vuelve a enviar (ADR-009).
      if (!c.valor.creado && c.valor.aviso.estado !== 'pendiente') return { resultado: 'repetido' };
      const aviso = c.valor.aviso;
      return await enviar(aviso, cita, baseDe(aviso, 'procesador'));
    } catch (e) {
      log.error('error_interno', { correlacion_id: respuesta_id, cita_id: cita?.cita_id, operacion: 'aviso', error_tipo: e?.name ?? 'Error' });
      return { resultado: 'error_interno' };
    }
  }

  // Reintento desde el vigilante (FI-4): se reenvía aunque la cita haya cambiado después (OQ-H11-5).
  async function reintentarAviso({ cita_id, respuesta_id }) {
    try {
      const leido = await repo.leerAviso(cita_id, respuesta_id);
      if (!leido.ok) return { resultado: 'error_almacen' };
      const aviso = leido.valor;
      if (!aviso || aviso.estado !== 'reintentar') return { resultado: 'innecesario' };
      const base = baseDe(aviso, 'vigilante');
      const cita = await repo.buscarCitaPorId(cita_id);
      if (!cita.ok) return { resultado: 'error_almacen' };
      if (!cita.valor) {
        log.warn('aviso_sin_destino', { ...base, resultado: 'sin_cita' });
        await guardar(aviso, { estado: 'no_entregado' }, base);
        return { resultado: 'sin_destino' };
      }
      return await enviar(aviso, cita.valor.cita, base);
    } catch (e) {
      log.error('error_interno', { correlacion_id: respuesta_id, cita_id, operacion: 'aviso', error_tipo: e?.name ?? 'Error' });
      return { resultado: 'error_interno' };
    }
  }

  return { avisar, reintentarAviso };
}
