import { esTelefono } from '../comun/telefono.mjs';
import { ahoraColombia } from '../comun/hora.mjs';

const MAX_TEXTO = 4096;
const lista = (v) => (Array.isArray(v) ? v : []);

// Texto del mensaje (api-contract § 2.2): solo `text` y la reacción 👍; el resto llega como null.
function textoDe(m) {
  if (m.type === 'text' && typeof m.text?.body === 'string') return [...m.text.body].slice(0, MAX_TEXTO).join('');
  if (m.type === 'reaction' && m.reaction?.emoji === '👍') return '👍';
  return null;
}

// Cuerpo de Meta → MensajeEntrante (§ 6.2). Solo se llama con la firma ya verificada.
// recibido_en es la hora del Receptor, no el timestamp de Meta (OQ-H5-5).
export function leerCuerpoMeta(cuerpo, ahora = new Date()) {
  if (!cuerpo || typeof cuerpo !== 'object' || !Array.isArray(cuerpo.entry)) return { ok: false, motivo: 'cuerpo_invalido' };
  const mensajes = [];
  let estados_descartados = 0;
  let invalidos = 0;
  for (const entrada of cuerpo.entry) {
    for (const cambio of lista(entrada?.changes)) {
      const valor = cambio?.value ?? {};
      estados_descartados += lista(valor.statuses).length;
      for (const m of lista(valor.messages)) {
        const telefono = `+${m?.from}`;
        if (typeof m?.id !== 'string' || !m.id || !esTelefono(telefono)) {
          invalidos++;
          continue;
        }
        mensajes.push({
          version: 1,
          mensaje_id: m.id,
          telefono_remitente: telefono,
          recibido_en: ahoraColombia(ahora),
          texto: textoDe(m),
          responde_a: m.context?.id ?? m.reaction?.message_id ?? null,
        });
      }
    }
  }
  return { ok: true, mensajes, estados_descartados, invalidos };
}
