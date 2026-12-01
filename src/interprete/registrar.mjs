import { normalizar } from './normalizar.mjs';
import { CLAVE_REGISTRAR } from './comando.mjs';
import { leerDia, leerHora, armarInicio } from './fecha-hora.mjs';
import { normalizarTelefono } from '../comun/telefono.mjs';

// Intérprete del comando Registrar (api-contract § 3.1.1, ADR-008): función pura, sin red ni almacén.
// Cada dato se reconoce por su forma; el primer texto es la clienta y el segundo el servicio.
const FORMA_TELEFONO = /^[\d+\-.() ]+$/;
const CONTROL = /\p{Cc}/u;
const LARGO = { clienta: 80, servicio: 60 };
const LARGO_TEXTO = 4096; // security-design § 6.2: también protege la entrada del webhook (H5)
const MIN_DIGITOS_TELEFONO = 3; // OQ-H3-2: "1234" es un teléfono inválido, no uno faltante

const textoValido = (t, max) => [...t].length >= 1 && [...t].length <= max && !CONTROL.test(t);

export function interpretarRegistrar(texto, hoy) {
  const trozos = texto.slice(0, LARGO_TEXTO).replace(CLAVE_REGISTRAR, '').split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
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

  const [clienta, servicio] = visto.texto;
  // Un texto de más suele ser un día o una hora que no se entendió (plan-H3, S-BE-1).
  const sobrante = visto.texto.length > 2
    && (visto.dia.length === 0 ? 'dia' : visto.hora.length === 0 ? 'hora' : 'servicio');
  const faltante = [
    ['clienta', clienta !== undefined && textoValido(clienta, LARGO.clienta)],
    ['telefono', visto.telefono.length === 1],
    ['servicio', servicio !== undefined && textoValido(servicio, LARGO.servicio) && !sobrante],
    ['dia', visto.dia.length === 1],
    ['hora', visto.hora.length === 1],
  ].find(([, bien]) => !bien);
  if (faltante) {
    const dato = faltante[0] === 'servicio' && sobrante ? sobrante : faltante[0];
    return { ok: false, motivo: 'dato_faltante', dato_faltante: dato };
  }

  const telefono = normalizarTelefono(visto.telefono[0]);
  if (!telefono) return { ok: false, motivo: 'telefono_invalido' };
  const hora = visto.hora[0];
  // Conserva los datos ya validados para completar el registro tras la aclaración (§ 3.1.1.1).
  if (hora.ambigua !== undefined) {
    return {
      ok: false, motivo: 'hora_ambigua', hora: { h: hora.ambigua, mm: hora.mm },
      datos: { nombre_clienta: clienta, telefono, servicio, fecha: visto.dia[0] },
    };
  }

  return { ok: true, datos: { nombre_clienta: clienta, telefono, servicio, inicio: armarInicio(visto.dia[0], hora) } };
}
