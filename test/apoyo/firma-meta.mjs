import { createHmac, randomBytes } from 'node:crypto';
import { crearHandler } from '../../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../../src/canal/almacen-emulado-memoria.mjs';
import { crearCanalEmulado } from '../../src/canal/canal-emulado.mjs';
import { CLAVE } from './eventos-api.mjs';

// Secretos solo de prueba, generados en cada corrida (nunca escritos en el código).
export const SECRETO_APP = randomBytes(32).toString('hex');
export const TOKEN = randomBytes(16).toString('hex');
const ARN_APP = 'arn:prueba:secreto-app-meta';
const ARN_TOKEN = 'arn:prueba:token-verificacion';

export const firmar = (cuerpo, secreto = SECRETO_APP) =>
  `sha256=${createHmac('sha256', secreto).update(cuerpo).digest('hex')}`;

let n = 0;
// Cuerpo con la forma de api-contract § 2.2. `from` sin el +, como lo manda Meta.
export function cuerpoMeta({ from = '573000000001', texto, id = `wamid.H5${++n}`, tipo = 'text', statuses } = {}) {
  const mensaje = tipo === 'text' ? { id, from, timestamp: '1764356400', type: 'text', text: { body: texto } } : { id, from, type: tipo };
  const value = { metadata: { phone_number_id: '1' }, ...(statuses ? { statuses } : { messages: [mensaje] }) };
  return JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value }] }] });
}

export function armarWebhook({ secretos = { [ARN_APP]: SECRETO_APP, [ARN_TOKEN]: TOKEN }, env = {}, canal } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const lecturas = [];
  const sembrado = repo.altaSalonSiNoExiste({ numero_duena: '+573000000001', nombre_salon: 'Salón H5', envio_activo: true });
  const interno = crearHandler({
    repo, almacen, salida: (l) => lineas.push(l),
    canal: canal ?? (env.ENTORNO === 'produccion' ? crearCanalEmulado({ almacen }) : undefined),
    env: { CLAVE_CANAL_EMULADO: CLAVE, SECRETO_SECRETO_APP_META: ARN_APP, SECRETO_TOKEN_VERIFICACION: ARN_TOKEN, ...env },
    leerSecreto: async (arn) => { lecturas.push(arn); return secretos[arn]; },
  });
  const handler = async (evento) => { await sembrado; return interno(evento); };
  const procesados = () => [...tabla.items.values()].filter((i) => i.pk.startsWith('MSG#'));
  return { tabla, repo, almacen, lineas, lecturas, handler, procesados };
}

export function postWebhook(cuerpo, { firma, base64 = false, ip = '203.0.113.7' } = {}) {
  const headers = { 'content-type': 'application/json', 'x-amzn-trace-id': 'Root=1-h5' };
  if (firma !== undefined) headers['x-hub-signature-256'] = firma;
  return {
    version: '2.0', rawPath: '/webhook/meta', headers,
    body: base64 ? Buffer.from(cuerpo).toString('base64') : cuerpo, isBase64Encoded: base64,
    requestContext: { requestId: 'req-h5', http: { method: 'POST', path: '/webhook/meta', sourceIp: ip } },
  };
}

export function getWebhook(query) {
  return {
    version: '2.0', rawPath: '/webhook/meta', headers: {}, queryStringParameters: query,
    requestContext: { requestId: 'req-h5', http: { method: 'GET', path: '/webhook/meta', sourceIp: '203.0.113.7' } },
  };
}
