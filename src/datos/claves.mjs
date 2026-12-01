// Diseño de claves de la tabla única (pk, sk). Un solo lugar para todas las historias.
export const claves = {
  salon: (salonId) => ({ pk: `SALON#${salonId}`, sk: 'SALON' }),
  duena: (numero) => ({ pk: `DUENA#${numero}`, sk: 'SALON' }),
  mensaje: (mensajeId) => ({ pk: `MSG#${mensajeId}`, sk: 'MSG' }),
  auditoria: (salonId, ts, eventoId) => ({ pk: `AUDITORIA#${salonId}`, sk: `${ts}#${eventoId}` }),
  cita: (salonId, inicio, seudonimo) => ({ pk: `SALON#${salonId}`, sk: `CITA#${inicio}#${seudonimo}` }),
  aclaracion: (salonId) => ({ pk: `SALON#${salonId}`, sk: 'ACLARACION' }),
  contacto: (seudonimo) => ({ pk: `CONTACTO#${seudonimo}`, sk: 'CONTACTO' }),
  // H10: historial del contacto (eventos sin cita ni salón, como ClientaDadaDeBaja).
  eventoContacto: (seudonimo, ts, eventoId) => ({ pk: `CONTACTO#${seudonimo}`, sk: `EVT#${ts}#${eventoId}` }),
  // H8: llegar a la cita solo con su id, sus recordatorios y la agenda del vigilante (OQ-H8-3).
  citaRef: (citaId) => ({ pk: `CITAID#${citaId}`, sk: 'CITA' }),
  recordatorio: (citaId, tipo) => ({ pk: `CITAID#${citaId}`, sk: `REC#${tipo}` }),
  agenda: (hora, citaId, tipo) => ({ pk: `RECAGENDA#${hora.slice(0, 10)}`, sk: `${hora}#${citaId}#${tipo}` }),
  // H9: cita asociada a una respuesta, respuestas guardadas y agenda de cierres (OQ-H9-2). Sin teléfono: solo seudónimo.
  mensajeSalida: (mensajeSalidaId) => ({ pk: `MSGSAL#${mensajeSalidaId}`, sk: 'REC' }),
  enviado: (seudonimo, enviadoEn, citaId, tipo) => ({ pk: `ENVIADOS#${seudonimo}`, sk: `${enviadoEn}#${citaId}#${tipo}` }),
  respuesta: (pk, recibidaEn, mensajeId) => ({ pk, sk: `RESP#${recibidaEn}#${mensajeId}` }),
  agendaCierre: (inicio, citaId) => ({ pk: `CIERREAGENDA#${inicio.slice(0, 10)}`, sk: `${inicio}#${citaId}` }),
  // H11: aviso a la dueña (uno por respuesta aplicada) y agenda de reintentos del vigilante.
  aviso: (citaId, respuestaId) => ({ pk: `CITAID#${citaId}`, sk: `AVISO#${respuestaId}` }),
  agendaAviso: (hora, citaId, respuestaId) => ({ pk: `AVISOAGENDA#${hora.slice(0, 10)}`, sk: `${hora}#${citaId}#${respuestaId}` }),
  auditoriaPk: (salonId) => `AUDITORIA#${salonId}`,
  configCanalEmulado: () => ({ pk: 'CONFIG', sk: 'CANAL_EMULADO' }),
  envioEmulado: (destino, enviadoEn, mensajeId) => ({ pk: `EMU#${destino}`, sk: `${enviadoEn}#${mensajeId}` }),
  envioEmuladoPk: (destino) => `EMU#${destino}`,
};

// Quita los atributos de clave y de control antes de devolver un ítem.
export function sinClaves(item) {
  if (!item) return item;
  const { pk, sk, vence_en, ...resto } = item;
  return resto;
}
