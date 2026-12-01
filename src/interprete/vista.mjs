import { normalizar } from './normalizar.mjs';
import { CLAVE_VISTA } from './comando.mjs';
import { leerDia } from './fecha-hora.mjs';

const DIA_MS = 24 * 60 * 60 * 1000;
const LARGO_TEXTO = 4096;

// Intérprete del comando Vista (api-contract § 3.1.3): sin día → mañana. Función pura (ADR-008).
export function interpretarVista(texto, hoy) {
  const resto = normalizar(texto.slice(0, LARGO_TEXTO).replace(CLAVE_VISTA, ''));
  if (!resto) return { ok: true, fecha: new Date(Date.parse(`${hoy}T00:00:00Z`) + DIA_MS).toISOString().slice(0, 10) };
  const dia = leerDia(resto, hoy);
  return dia ? { ok: true, fecha: dia.fecha } : { ok: false };
}
