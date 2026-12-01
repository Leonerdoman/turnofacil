import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const FORMA = /^sha256=[0-9a-f]{64}$/i;

// X-Hub-Signature-256 (api-contract § 2.2): HMAC-SHA256 del cuerpo crudo, comparado en tiempo constante.
// Una forma incorrecta o un secreto vacío dan false sin calcular nada.
export function verificarFirma(cuerpoCrudo, encabezado, secreto) {
  if (typeof encabezado !== 'string' || !FORMA.test(encabezado) || !secreto) return false;
  const recibida = Buffer.from(encabezado.slice(7), 'hex');
  const esperada = createHmac('sha256', secreto).update(cuerpoCrudo).digest();
  return timingSafeEqual(recibida, esperada);
}

export function tieneFormaDeFirma(encabezado) {
  return typeof encabezado === 'string' && FORMA.test(encabezado);
}

const sha256 = (v) => createHash('sha256').update(v).digest();

// hub.verify_token (api-contract § 2.1): mismos SHA-256 que verificarClave, para igualar el largo.
export function verificarToken(recibido, esperado) {
  if (typeof recibido !== 'string' || !esperado) return false;
  return timingSafeEqual(sha256(recibido), sha256(esperado));
}
