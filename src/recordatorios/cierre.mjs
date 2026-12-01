import { cerrar, motivoSinConfirmar } from '../dominio/cita.mjs';
import { nombreCierre } from './programador.mjs';

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const INTENTOS = 2;
const sinMetricas = { publicar() {} };

// Carga del cierre (api-contract § 4.3): exactamente version y cita_id; sin tipo, para no confundirla con un recordatorio.
export const esCargaCierre = (c) => !!c && typeof c === 'object' && Object.keys(c).length === 2
  && c.version === 1 && typeof c.cita_id === 'string' && ULID.test(c.cita_id);

// Cierre de la cita a la hora de inicio (RF-10): siempre relee la cita; el estado queda fijo.
export function crearCierre({ repo, log, metricas = sinMetricas, reloj = () => new Date() }) {
  async function evento(cita, tipo, datos, clave) {
    const e = await repo.agregarEvento({
      tipo, version: 1, salon_id: cita.salon_id, cita_id: cita.cita_id, causado_por: nombreCierre(cita.cita_id),
      clave_idempotencia: clave, datos,
    });
    if (!e.ok) log.error('fallo_guardado', { correlacion_id: nombreCierre(cita.cita_id), operacion: `evento_${tipo}`, error_tipo: e.error.codigo });
  }

  return async function cerrarCita(carga, { via = 'cierre' } = {}) {
    if (!esCargaCierre(carga)) {
      log.warn('carga_invalida', { resultado: 'carga_invalida' });
      return { resultado: 'carga_invalida' };
    }
    const { cita_id } = carga;
    const base = { correlacion_id: nombreCierre(cita_id), cita_id, via };
    for (let intento = 1; intento <= INTENTOS; intento++) {
      const leida = await repo.buscarCitaPorId(cita_id);
      if (!leida.ok) {
        log.error('fallo_almacen', { ...base, error_tipo: leida.error.codigo, resultado: 'error' });
        return { resultado: 'error_almacen' };
      }
      if (!leida.valor) {
        log.info('cierre_sin_cita', { ...base, resultado: 'sin_cita' });
        return { resultado: 'sin_cita' };
      }
      const { cita, telefono_seudonimo } = leida.valor;
      const c = cerrar({ cita, ahora: reloj() });
      if (!c.ok) {
        // Una tarea adelantada no cierra antes de hora; una cita ya final no cambia.
        if (c.motivo === 'ya_final') log.info('cierre_innecesario', { ...base, salon_id: cita.salon_id, estado: cita.estado, resultado: 'ya_final' });
        return { resultado: c.motivo };
      }
      const w = await repo.actualizarCita(c.cita, { version_esperada: cita.version, telefono_seudonimo });
      if (!w.ok) {
        log.error('fallo_guardado', { ...base, operacion: 'cierre', error_tipo: w.error.codigo });
        metricas.publicar('FallosGuardado', 1);
        return { resultado: 'error_almacen' };
      }
      if (w.valor === 'conflicto') {
        log.warn('cierre_conflicto', { ...base, intento });
        continue;
      }
      const { estado_final } = c;
      await evento(cita, 'CitaCerrada', { estado_final, via }, `CitaCerrada:${cita_id}`);
      log.info('CitaCerrada', { ...base, salon_id: cita.salon_id, estado_final, resultado: estado_final });
      if (estado_final === 'sin_confirmar') {
        const recs = await repo.listarRecordatoriosDeCita(cita_id);
        const motivo = motivoSinConfirmar({ recordatorios: recs.ok ? recs.valor : [], clienta_dada_de_baja_al_registrar: cita.clienta_dada_de_baja_al_registrar });
        await evento(cita, 'CitaQuedoSinConfirmar', { motivo }, `CitaQuedoSinConfirmar:${cita_id}`);
        log.info('CitaQuedoSinConfirmar', { ...base, salon_id: cita.salon_id, motivo });
      }
      return { resultado: estado_final };
    }
    log.error('fallo_guardado', { ...base, operacion: 'cierre', error_tipo: 'conflicto' });
    metricas.publicar('FallosGuardado', 1);
    return { resultado: 'conflicto' };
  };
}
