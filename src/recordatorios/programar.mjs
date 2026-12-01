import { horasDeRecordatorio, PENDIENTES, isoColombia } from '../dominio/recordatorio.mjs';
import { nombreTarea, nombreCierre } from './programador.mjs';

// Al registrar: 0 a 2 recordatorios y sus tareas. Si la tarea falla, el vigilante lo envía (RFC § 2.1.4 capa 2).
// Al cancelar: los pendientes pasan a omitido y se intenta borrar sus tareas; el emisor vuelve a verificar igual.
export function crearProgramacion({ repo, programador, log, metricas }) {
  async function programarRecordatorios({ cita, telefono_seudonimo, ahora, correlacion_id }) {
    const base = { correlacion_id, salon_id: cita.salon_id, cita_id: cita.cita_id };
    // Clienta dada de baja al registrar: sin recordatorios ni tareas, pero sí cierre (RB-07, H10).
    const horas = cita.clienta_dada_de_baja_al_registrar ? [] : horasDeRecordatorio({ inicio: cita.inicio, ahora });
    // La referencia se guarda siempre: el cierre llega a la cita por su id aunque no haya recordatorios (H9).
    const ref = await repo.guardarReferenciaCita({ cita_id: cita.cita_id, salon_id: cita.salon_id, inicio: cita.inicio, telefono_seudonimo });
    await programarCierre({ cita, ref, base });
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

  // Cierre a la hora de inicio (api-contract § 4.3). Si la tarea falla, el vigilante cierra por la agenda.
  async function programarCierre({ cita, ref, base }) {
    const agenda = ref.ok ? await repo.guardarAgendaCierre({ cita_id: cita.cita_id, inicio: cita.inicio }) : ref;
    if (!agenda.ok) {
      log.error('fallo_guardado', { ...base, operacion: 'agenda_cierre', error_tipo: agenda.error.codigo });
      metricas.publicar('FallosGuardado', 1);
    }
    const nombre = nombreCierre(cita.cita_id);
    const t = await programador.programar({ nombre, hora_programada: cita.inicio, carga: { version: 1, cita_id: cita.cita_id } });
    if (!t.ok) log.warn('programacion_fallida', { ...base, correlacion_id: nombre, error_tipo: t.error.codigo });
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
    // Si la tarea de cierre corre igual, no hace nada con una cita cancelada por la dueña.
    const cierre = nombreCierre(cita.cita_id);
    const b = await programador.borrar(cierre);
    if (!b.ok) log.warn('borrado_tarea_fallido', { ...base, correlacion_id: cierre, error_tipo: b.error.codigo });
  }

  return { programarRecordatorios, omitirPendientes };
}
