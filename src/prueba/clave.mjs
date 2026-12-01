import { createHash, timingSafeEqual } from 'node:crypto';

const MINIMO_BYTES = 32;

// Fuente de la clave (OQ-H1-3), en orden: variable CLAVE_CANAL_EMULADO; secreto de Secrets Manager cuyo ARN
// llega en CLAVE_PRUEBA_SECRETO (lo crea la infraestructura y lo envía la plataforma); ítem CONFIG / CANAL_EMULADO.
// Si hay secreto y no se puede leer o es corto, falla cerrada (deshabilitado), nunca abierta.
// Modos:
// - estricto: clave configurada de 32 bytes o más; se exige X-Clave-Prueba y se compara en tiempo constante.
// - abierto: sin clave configurada, fuera de producción; se atiende sin exigir el encabezado (riesgo aceptado,
//   ver .build/decisiones.md).
// - deshabilitado: ENTORNO=produccion o clave configurada más corta (falla cerrada); las rutas no existen (§ 10.6).
export async function cargarConfigCanalEmulado({ env = {}, repo, leerSecreto }) {
  let clave = env.CLAVE_CANAL_EMULADO || undefined;
  let claveSeudonimo = env.CLAVE_SEUDONIMO;
  let errorSecreto = false;
  const conSecreto = !clave && Boolean(env.CLAVE_PRUEBA_SECRETO);
  if (conSecreto) {
    try {
      clave = (await leerSecreto(env.CLAVE_PRUEBA_SECRETO))?.trim() || undefined;
    } catch {
      errorSecreto = true;
    }
  }
  if (!clave || !claveSeudonimo) {
    const r = await repo.leerConfigCanalEmulado();
    if (r.ok && r.valor) {
      // Con secreto declarado, la clave sale solo de ahí: un secreto ilegible no se reemplaza por otra fuente.
      if (!conSecreto) clave ||= r.valor.clave || undefined;
      claveSeudonimo ||= r.valor.clave_seudonimo;
    }
  }
  // Un secreto declarado pero vacío o ilegible cuenta como clave configurada y rota.
  const configurada = typeof clave === 'string' || conSecreto;
  const valida = typeof clave === 'string' && Buffer.byteLength(clave) >= MINIMO_BYTES;
  let modo = valida ? 'estricto' : configurada ? 'deshabilitado' : 'abierto';
  if (env.ENTORNO === 'produccion') modo = 'deshabilitado';
  return {
    modo,
    errorSecreto,
    clave: valida ? clave : null,
    claveSeudonimo: claveSeudonimo || undefined,
  };
}

const sha256 = (v) => createHash('sha256').update(v).digest();

// Compara en tiempo constante los SHA-256 (mismo largo siempre). API Gateway 2.0 entrega encabezados en minúsculas.
export function verificarClave(evento, clave) {
  const recibida = evento?.headers?.['x-clave-prueba'];
  if (typeof recibida !== 'string' || recibida === '' || !clave) return false;
  return timingSafeEqual(sha256(recibida), sha256(clave));
}
