import { isoColombia } from '../dominio/recordatorio.mjs';

const TOPE = 20; // por ejecución, para no pasar de 10 s (OQ-H8-9)
const TOPE_CIERRES = 20; // además de los recordatorios (OQ-H9-4)
const TOPE_AVISOS = 10; // avisos a la dueña por reintentar (OQ-H11-3)
const VENCIDO_S = 120;
const sinMetricas = { publicar() {} };

// Vigilante (RFC § 2.1.4 capa 2): cada minuto envía lo vencido por el mismo emisor y cuenta lo que sigue vencido.
export function crearVigilante({ repo, emitir, cerrar = null, reintentarAviso = null, log, metricas = sinMetricas, reloj = () => new Date() }) {
  return async function ejecutarVigilante() {
    const ahora = reloj();
    metricas.publicar('Latido', 1);
    const lista = await repo.listarRecordatoriosVencidos({ ahora, margen_s: 60 });
    if (!lista.ok) {
      log.error('fallo_almacen', { operacion: 'listar_vencidos', error_tipo: lista.error.codigo, resultado: 'error' });
      return { encontrados: 0, tomados: 0, siguen_vencidos: null };
    }
    let tomados = 0;
    for (const rec of lista.valor.slice(0, TOPE)) {
      // Un envío cortado a mitad vuelve a reintentar antes de tomarlo (OQ-H8-8).
      if (rec.estado === 'enviando') {
        const w = await repo.actualizarRecordatorio({ ...rec, estado: 'reintentar', proximo_intento_en: isoColombia(ahora.getTime()) }, { version_esperada: rec.version });
        if (!w.ok || w.valor !== 'ok') continue;
      }
      const r = await emitir({ version: 1, cita_id: rec.cita_id, tipo: rec.tipo }, { via: 'vigilante' });
      if (r.resultado !== 'perdida') tomados++;
    }
    const despues = await repo.listarRecordatoriosVencidos({ ahora, margen_s: VENCIDO_S });
    const siguen_vencidos = despues.ok
      ? despues.valor.filter((r) => Date.parse(r.hora_programada) <= ahora.getTime() - VENCIDO_S * 1000).length
      : null;
    if (siguen_vencidos !== null) metricas.publicar('RecordatoriosVencidos', siguen_vencidos);
    const resumen = { encontrados: lista.valor.length, tomados, siguen_vencidos };
    // Respaldo del cierre (H9): citas con inicio vencido que siguen sin estado final.
    if (cerrar) {
      resumen.cierres_tomados = 0;
      const cierres = await repo.listarCierresVencidos({ ahora, margen_s: 60 });
      if (!cierres.ok) log.error('fallo_almacen', { operacion: 'listar_cierres', error_tipo: cierres.error.codigo, resultado: 'error' });
      for (const { cita_id } of cierres.ok ? cierres.valor.slice(0, TOPE_CIERRES) : []) {
        const r = await cerrar({ version: 1, cita_id }, { via: 'vigilante' });
        if (!['ya_final', 'antes_del_inicio', 'sin_cita'].includes(r.resultado)) resumen.cierres_tomados++;
      }
    }
    // Reintentos de avisos a la dueña (H11, FI-4).
    if (reintentarAviso) {
      resumen.avisos_tomados = 0;
      const avisos = await repo.listarAvisosPorReintentar({ ahora });
      if (!avisos.ok) log.error('fallo_almacen', { operacion: 'listar_avisos', error_tipo: avisos.error.codigo, resultado: 'error' });
      for (const { cita_id, respuesta_id } of avisos.ok ? avisos.valor.slice(0, TOPE_AVISOS) : []) {
        const r = await reintentarAviso({ cita_id, respuesta_id });
        if (r.resultado !== 'innecesario') resumen.avisos_tomados++;
      }
    }
    log.info('latido_vigilante', resumen);
    return resumen;
  };
}
