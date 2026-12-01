import { ahoraColombia } from '../comun/hora.mjs';

// Lectura de día y hora del comando Registrar (api-contract § 3.1.1 y § 3.1.1.1).
// Funciones puras sobre texto ya normalizado (ADR-008). Fechas en America/Bogota, -05:00 fijo.
const DIA_MS = 24 * 60 * 60 * 1000;
const SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const ABREVIADO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dos = (n) => String(n).padStart(2, '0');

export const hoyColombia = (fecha = new Date()) => ahoraColombia(fecha).slice(0, 10);

const aUtc = (fecha) => Date.parse(`${fecha}T00:00:00Z`);
const deUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
const sumarDias = (fecha, n) => deUtc(aUtc(fecha) + n * DIA_MS);

function fechaValida(a, m, d) {
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${String(a).padStart(4, '0')}-${dos(m)}-${dos(d)}`;
}

export function leerDia(texto, hoy) {
  const t = texto.trim();
  if (t === 'hoy') return { fecha: hoy };
  if (t === 'manana') return { fecha: sumarDias(hoy, 1) };
  if (t === 'pasado manana') return { fecha: sumarDias(hoy, 2) };
  const dia = SEMANA.indexOf(t);
  if (dia >= 0) {
    const actual = new Date(aUtc(hoy)).getUTCDay();
    return { fecha: sumarDias(hoy, ((dia - actual + 6) % 7) + 1) };
  }
  const m = /^(\d{1,2})([/-])(\d{1,2})(?:\2(\d{4}))?$/.exec(t);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[3]);
  if (m[4]) {
    const f = fechaValida(Number(m[4]), mes, d);
    return f ? { fecha: f } : null;
  }
  const anio = Number(hoy.slice(0, 4));
  const f = fechaValida(anio, mes, d);
  if (f && f >= hoy) return { fecha: f };
  const siguiente = fechaValida(anio + 1, mes, d);
  if (siguiente && aUtc(siguiente) - aUtc(hoy) <= 60 * DIA_MS) return { fecha: siguiente };
  return f ? { fecha: f } : null;
}

// {hh, mm} | {ambigua: h, mm} cuando puede ser de mañana o de noche (7, 8, 9) | null
export function leerHora(texto) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(?:h|([ap])\.?\s?m\.?)?$/.exec(texto.trim());
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = m[2] === undefined ? 0 : Number(m[2]);
  if (mm > 59) return null;
  if (m[3]) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (m[3] === 'p' ? 12 : 0);
    return { hh, mm };
  }
  if (hh > 23) return null;
  if (hh >= 7 && hh <= 9) return { ambigua: hh, mm };
  if (hh >= 1 && hh <= 6) hh += 12;
  return { hh, mm };
}

// Valor de {hora} en R-13: '8' u '8:30' (solo dígitos y ':').
export const textoHoraAmbigua = ({ h, mm }) => (mm ? `${h}:${dos(mm)}` : String(h));

export const armarInicio = (fecha, { hh, mm }) => `${fecha}T${dos(hh)}:${dos(mm)}:00-05:00`;

export function diaTexto(inicio) {
  const fecha = inicio.slice(0, 10);
  return `${ABREVIADO[new Date(aUtc(fecha)).getUTCDay()]} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

export function horaTexto(inicio) {
  const hh = Number(inicio.slice(11, 13));
  const mm = inicio.slice(14, 16);
  if (hh === 12 && mm === '00') return '12:00 m.';
  return `${hh % 12 === 0 ? 12 : hh % 12}:${mm} ${hh < 12 ? 'a. m.' : 'p. m.'}`;
}
