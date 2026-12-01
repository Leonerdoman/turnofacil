// Palabra clave del comando como palabra completa al inicio (api-contract § 3.1).
export const CLAVE_REGISTRAR = /^\s*(?:cita|registrar|agendar)(?=$|[\s:-])\s*[:-]?/i;
// "Cancelo" no es comando de la dueña: es una palabra de la clienta (domain-model).
export const CLAVE_CANCELAR = /^\s*(?:cancelar|cancela|anular)(?=$|[\s:-])\s*[:-]?/i;
export const CLAVE_VISTA = /^\s*(?:vista|citas|agenda)(?=$|[\s:-])\s*[:-]?/i;

export function detectarComando(texto) {
  if (typeof texto !== 'string') return null;
  if (CLAVE_CANCELAR.test(texto)) return 'cancelar';
  if (CLAVE_REGISTRAR.test(texto)) return 'registrar';
  if (CLAVE_VISTA.test(texto)) return 'vista';
  return null;
}
