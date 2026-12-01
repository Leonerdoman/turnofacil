import { normalizar } from './normalizar.mjs';
import { CLAVE_REGISTRAR } from './comando.mjs';
import { leerDia, leerHora, armarInicio } from './fecha-hora.mjs';
import { normalizarTelefono } from '../comun/telefono.mjs';

// Intérprete del comando Registrar (api-contract § 3.1.1, ADR-008): función pura, sin red ni almacén.
// Cada dato se reconoce por su forma; el primer texto es la clienta y el segundo el servicio.
const FORMA_TELEFONO = /^[\d+\-.() ]+$/;
const CONTROL = /\p{Cc}/u;
const LARGO = { clienta: 80, servicio: 60 };

const textoValido = (t, max) => [...t].length >= 1 && [...t].length <= max && !CONTROL.test(t);

export function interpretarRegistrar(texto, hoy) {
  const trozos = texto.replace(CLAVE_REGISTRAR, '').split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  const visto = { dia: [], hora: [], telefono: [], texto: [] };
  for (const trozo of trozos) {
    const n = normalizar(trozo);
    const dia = leerDia(n, hoy);
    if (dia) { visto.dia.push(dia.fecha); continue; }
    const hora = leerHora(n);
    if (hora) { visto.hora.push(hora); continue; }
    if (FORMA_TELEFONO.test(trozo) && (trozo.match(/\d/g) ?? []).length >= 5) { visto.telefono.push(trozo); continue; }
    visto.texto.push(trozo);
  }

  const [clienta, servicio] = visto.texto;
  const faltante = [
    ['clienta', clienta !== undefined && textoValido(clienta, LARGO.clienta)],
    ['telefono', visto.telefono.length === 1],
    ['servicio', servicio !== undefined && textoValido(servicio, LARGO.servicio) && visto.texto.length === 2],
    ['dia', visto.dia.length === 1],
    ['hora', visto.hora.length === 1],
  ].find(([, bien]) => !bien);
  if (faltante) return { ok: false, motivo: 'dato_faltante', dato_faltante: faltante[0] };

  const telefono = normalizarTelefono(visto.telefono[0]);
  if (!telefono) return { ok: false, motivo: 'telefono_invalido' };
  const hora = visto.hora[0];
  if (hora.ambigua !== undefined) return { ok: false, motivo: 'hora_ambigua', hora: hora.ambigua };

  return { ok: true, datos: { nombre_clienta: clienta, telefono, servicio, inicio: armarInicio(visto.dia[0], hora) } };
}
