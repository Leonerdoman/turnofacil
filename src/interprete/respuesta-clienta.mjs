// Respuestas de la clienta (api-contract § 3.3, ADR-008): reglas deterministas sobre listas configurables.
// Orden de evaluación: baja → cancela → confirma → no_entendida. Solo clasifica: no lee almacén ni canal.
export const PALABRAS = {
  baja: ['no mas', 'stop'],
  cancela: ['cancelo', 'cancelar', 'no puedo'],
  confirma: ['si', 'confirmo', 'listo', 'ok', '👍'],
};

const TONO_PIEL = /[\u{1F3FB}-\u{1F3FF}]/gu; // 👍 con tono de piel es el mismo 👍 (OQ-H9-6)
const EMOJIS_AL_FINAL = /[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+$/u;

// Minúsculas, sin tildes ni diéresis, sin puntuación y con espacios reducidos. Los emojis se conservan (Inv-RES-03).
export function normalizarRespuesta(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(TONO_PIEL, '')
    .replace(/[[\p{P}\p{S}]--[\p{Extended_Pictographic}]]/gv, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function clasificarRespuesta(texto) {
  if (texto === null || texto === undefined) return { clasificacion: 'no_entendida', tipo_contenido: 'otro' };
  const t = normalizarRespuesta(texto);
  const sinEmojis = t.replace(EMOJIS_AL_FINAL, '');
  const clasificacion =
    PALABRAS.baja.some((p) => t === p || sinEmojis === p) ? 'baja'
      : PALABRAS.cancela.some((p) => t.startsWith(p)) ? 'cancela'
        : PALABRAS.confirma.some((p) => t === p || t.startsWith(`${p} `)) ? 'confirma'
          : 'no_entendida';
  return { clasificacion, tipo_contenido: 'texto' };
}
