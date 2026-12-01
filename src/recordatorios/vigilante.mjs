import { isoColombia } from '../dominio/recordatorio.mjs';

const TOPE = 20; // por ejecución, para no pasar de 10 s (OQ-H8-9)
const VENCIDO_S = 120;
const sinMetricas = { publicar() {} };

// Vigilante (RFC § 2.1.4 capa 2): cada minuto envía lo vencido por el mismo emisor y cuenta lo que sigue vencido.
export function crearVigilante({ repo, emitir, log, metricas = sinMetricas, reloj = () => new Date() }) {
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
    log.info('latido_vigilante', resumen);
    return resumen;
  };
}
