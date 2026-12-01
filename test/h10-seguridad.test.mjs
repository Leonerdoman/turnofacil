import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH10, cliente, citaPara, DUENA, T } from './apoyo/h10.mjs';

test('S-TEST-3 · "stop 3000000171" no da de baja a nadie y "stop" de A no toca a B', async () => {
  const a = armarH10();
  const A = cliente(75);
  const B = cliente(71);
  await a.registrar(citaPara(75));
  a.en(T('10:01:00'));
  await a.registrar(citaPara(71, { nombre: 'Ana Ruiz' }));
  await a.escribe(A, 'stop 3000000171');
  assert.equal((await a.contacto(A)).condicion, 'activa');
  assert.equal((await a.contacto(B)).condicion, 'activa');
  await a.escribe(A, 'stop');
  assert.equal((await a.contacto(A)).condicion, 'dada_de_baja');
  assert.equal((await a.contacto(B)).condicion, 'activa');
  assert.equal((await a.enviados(B)).length, 0);
  assert.deepEqual((await a.enviados(A)).map((m) => m.codigo), ['R-20']);
});

test('S-TEST-3 · un número desconocido que escribe "stop" no guarda ni recibe nada', async () => {
  const a = armarH10();
  const X = cliente(76);
  await a.handler((await import('./apoyo/eventos-api.mjs')).postMensaje({ remitente: 'desconocido', telefono: X, texto: 'stop' }));
  assert.equal(await a.contacto(X), null);
  assert.equal((await a.enviados(X)).length, 0);
  assert.equal((await a.eventosContacto(X)).length, 0);
  assert.equal(a.registros('ClientaDadaDeBaja').length, 0);
});

test('S-TEST-3 · la dueña que escribe "stop" va por su camino (R-06) y no se da de baja', async () => {
  const a = armarH10();
  await a.escribir('stop');
  assert.equal((await a.enviados(DUENA))[0].codigo, 'R-06');
  assert.equal(await a.contacto(DUENA), null);
  assert.equal(a.registros('ClientaDadaDeBaja').length, 0);
});

test('S-TEST-3 · R-20 va solo al remitente: la dueña no recibe nada por la baja', async () => {
  const a = armarH10();
  const tel = cliente(77);
  await a.registrar(citaPara(77));
  const antes = (await a.enviados(DUENA)).length;
  await a.escribe(tel, 'No más!!');
  assert.equal((await a.enviados(DUENA)).length, antes);
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
});

test('S-TEST-3 · ningún texto de la clienta la vuelve a activa (Inv-CON-03)', async () => {
  const a = armarH10();
  const tel = cliente(78);
  await a.registrar(citaPara(78));
  await a.escribe(tel, 'stop');
  for (const t of ['sí', 'activar', 'quiero recordatorios', 'Cita: Laura Gómez, 3000000178, tinte, 06/12/2026, 3:00 pm', 'cancelar']) await a.escribe(tel, t);
  assert.equal((await a.contacto(tel)).condicion, 'dada_de_baja');
});

test('S-TEST-3 · sin datos personales en registros, eventos ni ítems nuevos', async () => {
  const a = armarH10();
  const tel = cliente(79);
  await a.registrar(citaPara(79));
  const desde = a.lineas.length;
  const itemsAntes = new Set(a.tabla.items.keys());
  await a.escribe(tel, 'No más!!');
  const nuevos = [...a.tabla.items.entries()].filter(([k]) => !itemsAntes.has(k) && !k.startsWith('EMU#')).map(([, v]) => JSON.stringify(v));
  const lineas = a.lineas.slice(desde);
  const eventos = (await a.eventosContacto(tel)).map((e) => JSON.stringify(e));
  const prohibidos = ['3000000179', 'Laura', 'Gómez', 'tinte', 'No más'];
  for (const texto of [...lineas, ...nuevos, ...eventos]) {
    for (const p of prohibidos) assert.equal(texto.includes(p), false, `${p} en ${texto}`);
  }
  const baja = lineas.map((l) => JSON.parse(l)).find((l) => l.evento === 'ClientaDadaDeBaja');
  assert.ok(baja.correlacion_id && baja.telefono_seudonimo);
  assert.ok(lineas.map((l) => JSON.parse(l)).some((l) => l.clasificacion === 'baja'));
});
