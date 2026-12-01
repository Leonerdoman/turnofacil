// Palabra clave del comando como palabra completa al inicio (api-contract § 3.1).
// En H2 solo existe Registrar; Cancelar y Vista llegan en sus historias.
export const CLAVE_REGISTRAR = /^\s*(?:cita|registrar|agendar)(?=$|[\s:-])\s*[:-]?/i;

export function detectarComando(texto) {
  if (typeof texto !== 'string') return null;
  return CLAVE_REGISTRAR.test(texto) ? 'registrar' : null;
}
