// Palabra clave del comando como palabra completa al inicio (api-contract § 3.1).
// Cancelar llega en su historia.
export const CLAVE_REGISTRAR = /^\s*(?:cita|registrar|agendar)(?=$|[\s:-])\s*[:-]?/i;
export const CLAVE_VISTA = /^\s*(?:vista|citas|agenda)(?=$|[\s:-])\s*[:-]?/i;

export function detectarComando(texto) {
  if (typeof texto !== 'string') return null;
  if (CLAVE_REGISTRAR.test(texto)) return 'registrar';
  if (CLAVE_VISTA.test(texto)) return 'vista';
  return null;
}
