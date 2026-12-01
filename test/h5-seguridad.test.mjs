import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armar, postMensaje } from './apoyo/eventos-api.mjs';
import { armarWebhook, cuerpoMeta, firmar, postWebhook, getWebhook, SECRETO_APP, TOKEN } from './apoyo/firma-meta.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearLog } from '../src/comun/log.mjs';

const DUENA = '+573000000001';
const PERSONALES = ['Laura', 'Ana', 'tinte', '3000000110', '573000000110', '573000000901', '3000000120', 'Cancelar:'];

test('sin datos personales en los registros de AC-1, AC-2 y AC-3; seudónimo cuando no es la dueña', async () => {
  const { handler, lineas } = armar();
  await handler(postMensaje({ remitente: 'desconocido', telefono: '+573000000901', texto: 'Cita: Laura Gómez, 3001234567, tinte, 15/03/2105, 3:00 pm' }));
  await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto: 'Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm' }));
  await handler(postMensaje({ remitente: 'clienta', telefono: '+573000000110', texto: 'Cancelar: Ana Ruiz, 16/03/2105, 3:00 pm' }));
  const w = armarWebhook();
  const c = cuerpoMeta({ texto: 'Cita: Laura Gómez, 3000000120, tinte, 18/03/2105, 3:00 pm' });
  await w.handler(postWebhook(c));
  await w.handler(postWebhook(c, { firma: firmar(c, 'otro') }));
  await w.handler(postWebhook(c, { firma: firmar(c) }));
  const todo = [...lineas, ...w.lineas].join('\n');
  for (const dato of PERSONALES) assert.ok(!todo.includes(dato), dato);
  const noDuena = lineas.map((l) => JSON.parse(l)).filter((l) => l.evento === 'remitente_clasificado' && l.remitente !== 'duena');
  assert.equal(noDuena.length, 2);
  assert.ok(noDuena.every((l) => l.telefono_seudonimo));
});

test('firma_invalida lleva ip, motivo y trace_id; nunca el cuerpo, el encabezado ni el secreto', async () => {
  const w = armarWebhook();
  const c = cuerpoMeta({ texto: 'Vista' });
  const firma = firmar(c, 'otro');
  await w.handler(postWebhook(c, { firma }));
  const l = w.lineas.find((x) => JSON.parse(x).evento === 'firma_invalida');
  const o = JSON.parse(l);
  assert.equal(o.ip, '203.0.113.7');
  assert.equal(o.trace_id, 'Root=1-h5');
  for (const dato of ['Vista', firma.slice(7), SECRETO_APP, 'entry']) assert.ok(!l.includes(dato), dato);
});

test('errores sin detalle interno: 401, 400, 403 y 500 no repiten encabezado, secreto ni pilas', async () => {
  const w = armarWebhook();
  const sinSecreto = armarWebhook({ secretos: {} });
  const c = cuerpoMeta({ texto: 'Vista' });
  const malo = firmar(c, 'otro');
  const cuerpos = [
    (await w.handler(postWebhook(c, { firma: malo }))).body,
    (await w.handler(postWebhook('{}', { firma: firmar('{}') }))).body,
    (await w.handler(getWebhook({ 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '1' }))).body,
    (await sinSecreto.handler(postWebhook(c, { firma: firmar(c) }))).body,
  ];
  for (const b of cuerpos) {
    for (const dato of [malo.slice(7), SECRETO_APP, TOKEN, '.mjs', 'at ', 'Vista']) assert.ok(!b.includes(dato), `${dato} en ${b}`);
  }
});

test('dueña de otro salón ve solo su salón; un desconocido que escribe el número de la dueña no recibe nada', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'A', envio_activo: true });
  await repo.altaSalonSiNoExiste({ numero_duena: '+573000000002', nombre_salon: 'B', envio_activo: true });
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'p', salida: () => {} }) });
  let n = 0;
  const escribir = (tel, texto) => procesador.procesar({ version: 1, mensaje_id: `emu.S${++n}`, telefono_remitente: tel, recibido_en: new Date().toISOString(), texto, responde_a: null });
  await escribir(DUENA, 'Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm');
  await escribir('+573000000002', 'Vista 16/03/2105');
  const [b] = (await almacen.listarEnvios({ destino: '+573000000002' })).valor;
  assert.equal(b.codigo, 'R-11');
  assert.ok(!b.texto.includes('Ana'));
  const r = await escribir('+573000000901', 'Vista +573000000001');
  assert.equal(r.valor.resultado, 'sin_efecto');
  assert.deepEqual((await almacen.listarEnvios({ destino: '+573000000901' })).valor, []);
  assert.equal((await almacen.listarEnvios({ destino: DUENA })).valor.length, 1);
});

test('firma y token se comparan con timingSafeEqual, nunca con === entre valores', () => {
  const fuente = readFileSync(new URL('../src/webhook/firma.mjs', import.meta.url), 'utf8');
  assert.equal((fuente.match(/timingSafeEqual\(/g) ?? []).length, 2);
  assert.ok(!/(recibida|esperada|recibido|esperado)\s*===/.test(fuente));
});

test('entrada larga: un texto firmado de 10.000 caracteres entra truncado a 4.096', async () => {
  const w = armarWebhook();
  const vistos = [];
  const c = cuerpoMeta({ texto: 'x'.repeat(10000), from: '573000000903' });
  const r = await w.handler(postWebhook(c, { firma: firmar(c) }));
  assert.equal(r.statusCode, 200);
  // El Procesador recibió el mensaje (registrado una vez) y no respondió a nadie.
  assert.equal(w.procesados().length, 1);
  const { leerCuerpoMeta } = await import('../src/webhook/meta.mjs');
  vistos.push(...leerCuerpoMeta(JSON.parse(c)).mensajes);
  assert.equal(vistos[0].texto.length, 4096);
});
