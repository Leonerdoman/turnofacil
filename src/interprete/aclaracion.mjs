import { leerHora } from './fecha-hora.mjs';

// Respuesta a R-13 (api-contract § 3.1.1.1, ADR-008): comparación por texto completo, sin "contiene".
const LARGO_TEXTO = 4096;
const MANANA = new Set(['manana', 'de la manana', 'am', 'a m']);
const NOCHE = new Set(['noche', 'de la noche', 'tarde', 'de la tarde', 'pm', 'p m']);

function limpiar(texto) {
  return texto.slice(0, LARGO_TEXTO).toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[.,!¡?¿]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// {hh, mm, respuesta: 'manana'|'noche'|'hora_completa'} | null
export function leerAclaracion(texto, { h, mm }) {
  if (typeof texto !== 'string') return null;
  const t = limpiar(texto);
  if (MANANA.has(t)) return { hh: h, mm, respuesta: 'manana' };
  if (NOCHE.has(t)) return { hh: h + 12, mm, respuesta: 'noche' };
  const hora = leerHora(texto.slice(0, LARGO_TEXTO).toLowerCase());
  if (hora && hora.ambigua === undefined) return { hh: hora.hh, mm: hora.mm, respuesta: 'hora_completa' };
  return null;
}
