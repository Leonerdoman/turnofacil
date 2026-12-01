import { horasDeRecordatorio, PENDIENTES, isoColombia } from '../dominio/recordatorio.mjs';
import { nombreTarea } from './programador.mjs';

// Al registrar: 0 a 2 recordatorios y sus tareas. Si la tarea falla, el vigilante lo envía (RFC § 2.1.4 capa 2).
// Al cancelar: los pendientes pasan a omitido y se intenta borrar sus tareas; el emisor vuelve a verificar igual.
export function crearProgramacion({ repo, programador, log, metricas }) {
  async function programarRecordatorios({ cita, telefono_seudonimo, ahora, correlacion_id }) {
    const base = { correlacion_id, salon_id: cita.salon_id, cita_id: cita.cita_id };
    const horas = horasDeRecordatorio({ inicio: cita.inicio, ahora });
    if (horas.length === 0) return [];
    const ref = await repo.guardarReferenciaCita({ cita_id: cita.cita_id, salon_id: cita.salon_id, inicio: cita.inicio, telefono_seudonimo });
    const programados = [];
    for (const { tipo, hora_programada } of horas) {
      const g = ref.ok ? await repo.guardarRecordatorio({ cita_id: cita.cita_id, salon_id: cita.salon_id, tipo, hora_programada, inicio: cita.inicio }) : ref;
      if (!g.ok) {
        log.error('fallo_guardado', { ...base, operacion: 'recordatorio', tipo, error_tipo: g.error.codigo });
        metricas.publicar('FallosGuardado', 1);
        continue;
      }
      programados.push(tipo);
      const nombre = nombreTarea(cita.cita_id, tipo);
      const t = await programador.programar({ nombre, hora_programada, carga: { version: 1, cita_id: cita.cita_id, tipo } });
      if (!t.ok) log.warn('programacion_fallida', { ...base, correlacion_id: nombre, tipo, error_tipo: t.error.codigo });
    }
    return programados;
  }

  async function omitirPendientes({ cita, correlacion_id, ahora }) {
    const base = { salon_id: cita.salon_id, cita_id: cita.cita_id };
    const lista = await repo.listarRecordatoriosDeCita(cita.cita_id);
    if (!lista.ok) {
      log.error('fallo_guardado', { ...base, correlacion_id, operacion: 'omitir_recordatorios', error_tipo: lista.error.codigo });
      return;
    }
    for (const rec of lista.valor.filter((r) => PENDIENTES.includes(r.estado))) {
      const nombre = nombreTarea(rec.cita_id, rec.tipo);
      const w = await repo.actualizarRecordatorio({ ...rec, estado: 'omitido', omitido_en: isoColombia(ahora.getTime()) }, { version_esperada: rec.version });
      if (w.ok && w.valor === 'ok') {
        await repo.agregarEvento({
          tipo: 'RecordatorioOmitido', version: 1, salon_id: cita.salon_id, cita_id: cita.cita_id, causado_por: correlacion_id,
          clave_idempotencia: `RecordatorioOmitido:${cita.cita_id}:${rec.tipo}`, datos: { tipo: rec.tipo, motivo: 'cita_cancelada' },
        });
        log.info('RecordatorioOmitido', { ...base, correlacion_id: nombre, tipo: rec.tipo, motivo: 'cita_cancelada' });
      } else log.warn('omitir_fallido', { ...base, correlacion_id: nombre, tipo: rec.tipo });
      const b = await programador.borrar(nombre);
      if (!b.ok) log.warn('borrado_tarea_fallido', { ...base, correlacion_id: nombre, error_tipo: b.error.codigo });
    }
  }

  return { programarRecordatorios, omitirPendientes };
}
