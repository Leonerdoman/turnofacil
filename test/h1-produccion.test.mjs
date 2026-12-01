import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evento, postMensaje, getEnviados, getSalon, cuerpo, CLAVE } from './apoyo/eventos-api.mjs';
import { elegirCanal } from '../src/canal/elegir-canal.mjs';
import { crearHandler } from '../src/arranque.mjs';
import { cargarConfigCanalEmulado } from '../src/prueba/clave.mjs';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';

// VT-PROD (S-TEST-3): solo se ve en el ambiente real, que se simula con ENTORNO=produccion.
// Corre en la compuerta de pruebas antes de desplegar; no hay comprobación tras el despliegue.

const PROD_CON_CLAVE = { ENTORNO: 'produccion', CLAVE_CANAL_EMULADO: CLAVE };
const PROD_SIN_CLAVE = { ENTORNO: 'produccion' };
const HOLA = { remitente: 'duena', telefono: '+573000000001', texto: 'Hola' };

// En producción el canal emulado no arranca; el sistema real usaría otro adaptador.
// Un canal falso que falla si se usa representa ese adaptador real.
function canalReal() {
  const usos = [];
  return {
    usos,
    async enviarTexto(...a) { usos.push(a); throw new Error('no debía enviarse nada'); },
    async enviarPlantilla(...a) { usos.push(a); throw new Error('no debía enviarse nada'); },
  };
}

function armarProduccion(env) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const canal = canalReal();
  const handler = crearHandler({ repo, almacen, env, canal, salida: () => {} });
  return { tabla, repo, almacen, canal, handler };
}

const rutasDePrueba = () => [
  postMensaje(HOLA),
  getEnviados({ telefono: '+573000000001' }),
  getSalon(),
];

const esperar = () => new Promise((r) => setTimeout(r, 20));

test('VT-PROD-1: en producción con clave válida, POST mensajes da 404 y no se encola ni guarda nada', async () => {
  const { tabla, canal, handler } = armarProduccion(PROD_CON_CLAVE);
  const r = await handler(postMensaje(HOLA));
  assert.equal(r.statusCode, 404);
  assert.equal(cuerpo(r).error.codigo, 'ruta_no_encontrada');
  assert.notEqual(cuerpo(r).error.codigo, 'clave_invalida');
  await esperar();
  assert.equal(tabla.items.size, 0);
  assert.equal(canal.usos.length, 0);
});

test('VT-PROD-2: en producción las rutas GET dan 404 y la siembra no corre', async () => {
  const { tabla, handler } = armarProduccion(PROD_CON_CLAVE);
  for (const e of [getEnviados({ telefono: '+573000000001' }), getSalon()]) {
    const r = await handler(e);
    assert.equal(r.statusCode, 404, e.rawPath);
    assert.equal(cuerpo(r).error.codigo, 'ruta_no_encontrada');
  }
  const items = [...tabla.items.values()];
  assert.equal(items.length, 0, 'sin salón de prueba ni evento alta_salon');
});

test('VT-PROD-3: en producción sin clave configurada las tres rutas dan 404 (no hay modo abierto)', async () => {
  const { tabla, handler } = armarProduccion(PROD_SIN_CLAVE);
  for (const e of [...rutasDePrueba(), ...rutasDePrueba().map((x) => ({ ...x, headers: { 'content-type': 'application/json' } }))]) {
    const r = await handler(e);
    assert.equal(r.statusCode, 404, e.rawPath);
  }
  await esperar();
  assert.equal(tabla.items.size, 0);
  assert.equal((await cargarConfigCanalEmulado({ env: PROD_SIN_CLAVE, repo: crearRepositorioMemoria() })).modo, 'deshabilitado');
});

test('VT-PROD-4: cada ruta de prueba responde igual que una ruta desconocida', async () => {
  for (const env of [PROD_CON_CLAVE, PROD_SIN_CLAVE]) {
    const { handler } = armarProduccion(env);
    const desconocida = await handler(evento({ ruta: '/ruta-que-no-existe' }));
    assert.equal(desconocida.statusCode, 404);
    for (const e of rutasDePrueba()) {
      const r = await handler(e);
      assert.equal(r.statusCode, desconocida.statusCode, e.rawPath);
      assert.deepEqual(r.headers, desconocida.headers, e.rawPath);
      assert.equal(r.body, desconocida.body, e.rawPath);
    }
  }
});

test('VT-PROD-5: el canal emulado explícito no arranca en producción', () => {
  const almacen = crearAlmacenEmuladoMemoria();
  const env = { ENTORNO: 'produccion', CANAL_WHATSAPP: 'emulado' };
  assert.throws(() => elegirCanal({ env, almacen }), /producci/);
  assert.throws(() => crearHandler({ repo: crearRepositorioMemoria(), almacen, env: { ...env, CLAVE_CANAL_EMULADO: CLAVE }, salida: () => {} }), /producci/);
});

test('VT-PROD-6: con CANAL_WHATSAPP sin definir tampoco arranca en producción', () => {
  const almacen = crearAlmacenEmuladoMemoria();
  for (const env of [PROD_SIN_CLAVE, PROD_CON_CLAVE, { ENTORNO: 'produccion', CANAL_WHATSAPP: '' }]) {
    assert.throws(() => elegirCanal({ env, almacen }), /producci/);
    assert.throws(() => crearHandler({ repo: crearRepositorioMemoria(), almacen, env, salida: () => {} }), /producci/);
  }
});

test('VT-PROD-7 contraste: fuera de producción, mismos datos, arranca y salon-de-prueba da 200', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const env = { CLAVE_CANAL_EMULADO: CLAVE };
  assert.doesNotThrow(() => elegirCanal({ env, almacen }));
  const handler = crearHandler({ repo, almacen, env, salida: () => {} });
  assert.equal((await handler(getSalon())).statusCode, 200);
});
