import { normalizar } from './normalizar.mjs';
import { CLAVE_CANCELAR } from './comando.mjs';
import { leerDia, leerHora, armarInicio } from './fecha-hora.mjs';
import { normalizarTelefono } from '../comun/telefono.mjs';

// Intérprete del comando Cancelar (api-contract § 3.1.2, ADR-008): función pura, sin red ni almacén.
// Cada dato se reconoce por su forma, como en Registrar; el único texto es la clienta.
const FORMA_TELEFONO = /^[\d+\-.() ]+$/;
const CONTROL = /\p{Cc}/u;
const LARGO_CLIENTA = 80;
const LARGO_TEXTO = 4096; // security-design § 6.2
const MIN_DIGITOS_TELEFONO = 3;

export function interpretarCancelar(texto, hoy) {
  const trozos = texto.slice(0, LARGO_TEXTO).replace(CLAVE_CANCELAR, '').split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  const visto = { dia: [], hora: [], telefono: [], texto: [] };
  for (const trozo of trozos) {
    const n = normalizar(trozo);
    const dia = leerDia(n, hoy);
    if (dia) { visto.dia.push(dia.fecha); continue; }
    const hora = leerHora(n);
    if (hora) { visto.hora.push(hora); continue; }
    if (FORMA_TELEFONO.test(trozo) && (trozo.match(/\d/g) ?? []).length >= MIN_DIGITOS_TELEFONO) { visto.telefono.push(trozo); continue; }
    visto.texto.push(trozo);
  }

  const [clienta] = visto.texto;
  const valido = visto.texto.length === 1 && visto.dia.length === 1 && visto.hora.length === 1 && visto.telefono.length <= 1
    && [...clienta].length <= LARGO_CLIENTA && !CONTROL.test(clienta);
  if (!valido) return { ok: false, motivo: 'no_entendido' };

  let telefono = null;
  if (visto.telefono.length) {
    telefono = normalizarTelefono(visto.telefono[0]);
    if (!telefono) return { ok: false, motivo: 'telefono_invalido' };
  }
  const hora = visto.hora[0];
  // El contrato define la aclaración solo para Registrar: aquí no se supone la hora (OQ-H6-2).
  if (hora.ambigua !== undefined) return { ok: false, motivo: 'hora_ambigua' };
  return { ok: true, datos: { nombre_clienta: clienta, inicio: armarInicio(visto.dia[0], hora), telefono } };
}
