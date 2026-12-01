import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarWebhook, cuerpoMeta, firmar, postWebhook, getWebhook, SECRETO_APP, TOKEN } from './apoyo/firma-meta.mjs';
import { postMensaje, cuerpo as leerJson } from './apoyo/eventos-api.mjs';

const DUENA = '+573000000001';
const CITA = 'Cita: Laura Gómez, 3000000120, tinte, 18/03/2105, 3:00 pm';
const linea = (lineas, evento) => lineas.map((l) => JSON.parse(l)).filter((l) => l.evento === evento);

async function sinEfecto(a) {
  const salon = (await a.repo.buscarSalonPorNumero(DUENA)).valor;
  if (salon) assert.deepEqual((await a.repo.listarCitas(salon.salon_id)).valor, []);
  assert.deepEqual((await a.almacen.listarEnvios({ destino: DUENA })).valor, []);
  assert.deepEqual((await a.almacen.listarEnvios({ destino: '+573000000120' })).valor, []);
  assert.equal(a.procesados().length, 0, 'el Procesador no se llamó');
}

test('AC-3 · sin firma → 401 firma_invalida, nada guardado ni enviado, sin leer el secreto', async () => {
  const a = armarWebhook();
  const r = await a.handler(postWebhook(cuerpoMeta({ texto: CITA })));
  assert.equal(r.statusCode, 401);
  assert.equal(r.headers['content-type'], 'application/json');
  assert.equal(leerJson(r).error.codigo, 'firma_invalida');
  await sinEfecto(a);
  assert.ok(!a.lecturas.includes('arn:prueba:secreto-app-meta'));
  const [w] = linea(a.lineas, 'firma_invalida');
  assert.equal(w.nivel, 'WARN');
  assert.equal(w.motivo, 'ausente');
  assert.equal(w.ip, '203.0.113.7');
});

test('AC-3 · firma falsa (otro secreto) → 401 y sin efecto', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ texto: CITA });
  const r = await a.handler(postWebhook(c, { firma: firmar(c, 'secreto-que-no-es') }));
  assert.equal(r.statusCode, 401);
  assert.equal(linea(a.lineas, 'firma_invalida')[0].motivo, 'no_coincide');
  await sinEfecto(a);
});

test('AC-3 · firma mal hecha (63 hex, no hex, sha1=, vacía) → 401 en todos y sin efecto', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ texto: CITA });
  const buena = firmar(c);
  for (const firma of [buena.slice(0, -1), `sha256=${'g'.repeat(64)}`, buena.replace('sha256=', 'sha1='), '']) {
    const r = await a.handler(postWebhook(c, { firma }));
    assert.equal(r.statusCode, 401, firma);
  }
  await sinEfecto(a);
});

test('AC-3 · cuerpo alterado después de firmar → 401 y sin efecto', async () => {
  const a = armarWebhook();
  const original = cuerpoMeta({ texto: CITA, id: 'wamid.ALT' });
  const alterado = original.replace('3:00 pm', '4:00 pm');
  const r = await a.handler(postWebhook(alterado, { firma: firmar(original) }));
  assert.equal(r.statusCode, 401);
  await sinEfecto(a);
});

test('firma válida entra: 200 vacío, una cita y R-01 a la dueña; mensaje_encolado con correlacion_id', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ texto: CITA, id: 'wamid.OK1' });
  const r = await a.handler(postWebhook(c, { firma: firmar(c) }));
  assert.equal(r.statusCode, 200);
  assert.equal(r.body, '');
  assert.deepEqual((await a.almacen.listarEnvios({ destino: DUENA })).valor.map((m) => m.codigo), ['R-01']);
  const salon = (await a.repo.buscarSalonPorNumero(DUENA)).valor;
  assert.equal((await a.repo.listarCitas(salon.salon_id)).valor.length, 1);
  assert.equal(linea(a.lineas, 'mensaje_encolado')[0].correlacion_id, 'wamid.OK1');
  const p = linea(a.lineas, 'peticion_webhook')[0];
  assert.equal(p.componente, 'receptor');
  assert.equal(p.estado_http, 200);
  assert.equal(p.correlacion_id, 'wamid.OK1');
});

test('cuerpo en base64 con firma de los bytes → 200', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ texto: CITA });
  assert.equal((await a.handler(postWebhook(c, { firma: firmar(c), base64: true }))).statusCode, 200);
});

test('reentrega de Meta: el mismo cuerpo dos veces → una cita y un solo R-01', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ texto: CITA, id: 'wamid.DUP' });
  await a.handler(postWebhook(c, { firma: firmar(c) }));
  assert.equal((await a.handler(postWebhook(c, { firma: firmar(c) }))).statusCode, 200);
  assert.equal((await a.almacen.listarEnvios({ destino: DUENA })).valor.length, 1);
  const salon = (await a.repo.buscarSalonPorNumero(DUENA)).valor;
  assert.equal((await a.repo.listarCitas(salon.salon_id)).valor.length, 1);
});

test('secreto sin cargar: con firma → 500 firma_no_verificable sin encolar; sin firma → 401', async () => {
  const a = armarWebhook({ secretos: {} });
  const c = cuerpoMeta({ texto: CITA });
  const r = await a.handler(postWebhook(c, { firma: firmar(c) }));
  assert.equal(r.statusCode, 500);
  assert.equal(leerJson(r).error.codigo, 'firma_no_verificable');
  assert.equal(linea(a.lineas, 'firma_no_verificable')[0].nivel, 'ERROR');
  await sinEfecto(a);
  assert.equal((await a.handler(postWebhook(c))).statusCode, 401);
});

test('cuerpo inválido con firma válida → 400 cuerpo_invalido', async () => {
  const a = armarWebhook();
  for (const c of ['no es json', '{}']) {
    const r = await a.handler(postWebhook(c, { firma: firmar(c) }));
    assert.equal(r.statusCode, 400);
    assert.equal(leerJson(r).error.codigo, 'cuerpo_invalido');
  }
  await sinEfecto(a);
});

test('solo estados de entrega → 200 y nada procesado', async () => {
  const a = armarWebhook();
  const c = cuerpoMeta({ statuses: [{ id: 'wamid.X', status: 'delivered' }] });
  assert.equal((await a.handler(postWebhook(c, { firma: firmar(c) }))).statusCode, 200);
  assert.equal(a.procesados().length, 0);
  assert.equal(linea(a.lineas, 'estados_descartados')[0].cantidad, 1);
});

test('GET suscripción: token correcto → 200 text/plain con el challenge; si no, 403', async () => {
  const a = armarWebhook();
  const ok = await a.handler(getWebhook({ 'hub.mode': 'subscribe', 'hub.verify_token': TOKEN, 'hub.challenge': '1158201444' }));
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['content-type'], 'text/plain');
  assert.equal(ok.body, '1158201444');
  for (const q of [
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'otro', 'hub.challenge': '1' },
    { 'hub.mode': 'unsubscribe', 'hub.verify_token': TOKEN, 'hub.challenge': '1' },
    {},
  ]) assert.equal((await a.handler(getWebhook(q))).statusCode, 403);
  const sinToken = armarWebhook({ secretos: { 'arn:prueba:secreto-app-meta': SECRETO_APP } });
  const r = await sinToken.handler(getWebhook({ 'hub.mode': 'subscribe', 'hub.verify_token': TOKEN, 'hub.challenge': '1' }));
  assert.equal(r.statusCode, 403);
  assert.equal(leerJson(r).error.codigo, 'verificacion_rechazada');
  assert.ok(linea(a.lineas, 'verificacion_suscripcion').some((l) => l.resultado === 'rechazada' && l.nivel === 'WARN'));
});

test('producción: el webhook existe (401 sin firma) y el canal emulado no (404)', async () => {
  const a = armarWebhook({ env: { ENTORNO: 'produccion' } });
  assert.equal((await a.handler(postWebhook(cuerpoMeta({ texto: CITA })))).statusCode, 401);
  const r = await a.handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto: CITA }));
  assert.equal(r.statusCode, 404);
});

test('el webhook no acepta X-Clave-Prueba en lugar de la firma', async () => {
  const a = armarWebhook();
  const e = postWebhook(cuerpoMeta({ texto: CITA }));
  e.headers['x-clave-prueba'] = 'cualquiera';
  assert.equal((await a.handler(e)).statusCode, 401);
  await sinEfecto(a);
});
