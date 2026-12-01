import { error } from '../comun/http.mjs';
import { verificarFirma, verificarToken, tieneFormaDeFirma } from '../webhook/firma.mjs';
import { leerCuerpoMeta } from '../webhook/meta.mjs';

// Errores con detalle fijo: nunca repiten el encabezado, el cuerpo ni el secreto (security-design § 6.2).
const FIRMA_INVALIDA = () => error(401, 'firma_invalida', 'firma ausente o incorrecta');
const vacio = () => ({ statusCode: 200, headers: { 'content-type': 'text/plain' }, body: '' });

// POST /webhook/meta (api-contract § 2.2). Orden: firma → JSON → encolar. Nada se lee antes de la firma.
export async function recibirWebhook(evento, { secretos, cola, log, reloj = () => new Date() }) {
  const ip = evento.requestContext?.http?.sourceIp;
  const trace_id = evento.headers?.['x-amzn-trace-id'];
  const firma = evento.headers?.['x-hub-signature-256'];
  if (!tieneFormaDeFirma(firma)) {
    log.warn('firma_invalida', { ip, trace_id, motivo: firma ? 'mal_formada' : 'ausente' });
    return { respuesta: FIRMA_INVALIDA(), resultado: 'firma_invalida' };
  }
  // Falla cerrada (OQ-H5-1): sin secreto no se acepta nada; el 500 hace que Meta reintente.
  const secreto = await secretos.leer('secreto-app-meta');
  if (!secreto.ok) {
    log.error('firma_no_verificable', { trace_id, resultado: 'secreto_no_disponible' });
    return { respuesta: error(500, 'firma_no_verificable', 'no se pudo verificar la firma; se puede repetir'), resultado: 'firma_no_verificable' };
  }
  const crudo = Buffer.from(evento.body ?? '', evento.isBase64Encoded ? 'base64' : 'utf8');
  if (!verificarFirma(crudo, firma, secreto.valor)) {
    log.warn('firma_invalida', { ip, trace_id, motivo: 'no_coincide' });
    return { respuesta: FIRMA_INVALIDA(), resultado: 'firma_invalida' };
  }

  let leido = { ok: false };
  try {
    leido = leerCuerpoMeta(JSON.parse(crudo.toString('utf8')), reloj());
  } catch {
    // JSON inválido: se trata igual que un cuerpo sin entry.
  }
  if (!leido.ok) {
    log.warn('cuerpo_invalido', { trace_id, resultado: 'cuerpo_invalido' });
    return { respuesta: error(400, 'cuerpo_invalido', 'el cuerpo no es JSON o no tiene entry'), resultado: 'cuerpo_invalido' };
  }
  if (leido.estados_descartados) log.info('estados_descartados', { trace_id, cantidad: leido.estados_descartados });
  if (leido.invalidos) log.warn('mensajes_invalidos', { trace_id, cantidad: leido.invalidos });

  for (const mensaje of leido.mensajes) {
    const r = await cola.encolar(mensaje);
    if (!r.ok) {
      return {
        respuesta: error(500, 'cola_no_disponible', 'la cola no aceptó el mensaje; se puede repetir'),
        resultado: 'cola_no_disponible', correlacion_id: mensaje.mensaje_id,
      };
    }
    log.info('mensaje_encolado', { correlacion_id: mensaje.mensaje_id, resultado: 'encolado' });
  }
  return { respuesta: vacio(), resultado: 'ok', correlacion_id: leido.mensajes[0]?.mensaje_id };
}

// GET /webhook/meta (api-contract § 2.1): 200 text/plain con hub.challenge; 403 en cualquier otro caso.
export async function verificarSuscripcion(evento, { secretos, log }) {
  const q = evento.queryStringParameters ?? {};
  const ip = evento.requestContext?.http?.sourceIp;
  let aceptada = false;
  if (q['hub.mode'] === 'subscribe') {
    const token = await secretos.leer('token-verificacion');
    aceptada = token.ok && verificarToken(q['hub.verify_token'], token.valor);
  }
  if (!aceptada) {
    log.warn('verificacion_suscripcion', { resultado: 'rechazada', ip });
    return { respuesta: error(403, 'verificacion_rechazada', 'verificación de suscripción rechazada'), resultado: 'verificacion_rechazada' };
  }
  log.info('verificacion_suscripcion', { resultado: 'aceptada', ip });
  return { respuesta: { statusCode: 200, headers: { 'content-type': 'text/plain' }, body: String(q['hub.challenge'] ?? '') }, resultado: 'ok' };
}
