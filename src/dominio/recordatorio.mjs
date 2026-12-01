// Recordatorio (domain-model § 3.4). Funciones puras: sin almacén, canal ni red.
export const TIPOS = ['dia_antes', 'dos_horas_antes'];
export const PLANTILLA_DE_TIPO = { dia_antes: 'recordatorio_dia_antes_v1', dos_horas_antes: 'recordatorio_dos_horas_v1' };
export const LIMITE_RETRASO_S = 300;
export const PENDIENTES = ['programado', 'reintentar'];
const CANCELADAS = ['cancelada_duena', 'cancelada_clienta', 'cancelada_clienta_cerrada'];
const DESFASE_MS = 5 * 60 * 60 * 1000;
const DOS_HORAS_MS = 2 * 60 * 60 * 1000;

// Fecha a texto ISO en -05:00 sin milisegundos (America/Bogota no cambia de hora).
export function isoColombia(ms) {
  return new Date(ms - DESFASE_MS).toISOString().slice(0, 19) + '-05:00';
}

export const horaDelSegundo = (inicio) => Date.parse(inicio) - DOS_HORAS_MS;

// Recordatorio 1: 18:00 del día de calendario anterior; recordatorio 2: inicio − 2 h.
// El que ya pasó al registrar no se crea (Inv-REC-02, AC-4).
export function horasDeRecordatorio({ inicio, ahora }) {
  const dia = isoColombia(Date.parse(inicio)).slice(0, 10);
  const [a, m, d] = dia.split('-').map(Number);
  const anterior = new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
  const horas = [
    { tipo: 'dia_antes', hora_programada: `${anterior}T18:00:00-05:00` },
    { tipo: 'dos_horas_antes', hora_programada: isoColombia(horaDelSegundo(inicio)) },
  ];
  return horas.filter((h) => Date.parse(h.hora_programada) > ahora.getTime());
}

// Verificación justo antes de enviar (RFC § 2.1.4, RF-05). Confirmada no impide enviar (RB-06, OQ-H8-6).
export function decidirEnvio({ cita, salon, contacto }) {
  if (!cita || cita.datos_borrados || !cita.telefono || CANCELADAS.includes(cita.estado)) return { omitir: 'cita_cancelada' };
  if (contacto?.condicion === 'dada_de_baja') return { omitir: 'clienta_dada_de_baja' };
  if (salon?.envio_activo === false) return { omitir: 'envio_apagado' };
  return 'enviar';
}

export const retrasoS = (recordatorio, ahora) => Math.max(0, Math.round((ahora.getTime() - Date.parse(recordatorio.hora_programada)) / 1000));

// Tras un error del canal (ADR-004, ajustado por OQ-H8-1: los reintentos los hace el vigilante cada minuto).
export function decidirTrasError({ recordatorio, error, ahora, inicio }) {
  if (error?.tipo === 'permanente') return { estado: 'no_entregable' };
  if (retrasoS(recordatorio, ahora) < LIMITE_RETRASO_S) return { estado: 'reintentar', proximo_intento_en: isoColombia(ahora.getTime()) };
  if (recordatorio.tipo === 'dos_horas_antes') return { estado: 'incumplido' };
  const proximo = ahora.getTime() + LIMITE_RETRASO_S * 1000;
  if (ahora.getTime() >= horaDelSegundo(inicio)) return { estado: 'incumplido' };
  return { estado: 'reintentar', proximo_intento_en: isoColombia(proximo) };
}
