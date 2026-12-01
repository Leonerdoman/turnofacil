import { normalizar } from './normalizar.mjs';
import { CLAVE_VISTA } from './comando.mjs';
import { leerDia } from './fecha-hora.mjs';

const LARGO_TEXTO = 4096;

// Intérprete del comando Vista (api-contract § 3.1.3). Función pura (ADR-008).
// `hoy` es la fecha de calendario en Colombia; sin día → mañana (leerDia suma un día de calendario).
export function interpretarVista(texto, hoy) {
  const resto = normalizar(texto.slice(0, LARGO_TEXTO).replace(CLAVE_VISTA, ''));
  if (!resto) return { ok: true, fecha: leerDia('manana', hoy).fecha, por_defecto: true };
  const dia = leerDia(resto, hoy);
  return dia ? { ok: true, fecha: dia.fecha, por_defecto: false } : { ok: false };
}
