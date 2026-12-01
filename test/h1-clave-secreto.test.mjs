import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postMensaje, getEnviados, getSalon, cuerpo, CLAVE } from './apoyo/eventos-api.mjs';
import { crearHandler } from '../src/arranque.mjs';
import { cargarConfigCanalEmulado } from '../src/prueba/clave.mjs';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';

// Corrección de la compuerta de aceptación (2026-12-01): la infraestructura entrega la clave de prueba
// en Secrets Manager (variable CLAVE_PRUEBA_SECRETO con el ARN). La plataforma la manda en X-Clave-Prueba.
const ARN = 'arn:aws:secretsmanager:us-east-1:000000000000:secret:opos-base-dev-secreto-clave-prueba';
const DUENA = '+573000000001';
const HOLA = { remitente: 'duena', telefono: DUENA, texto: 'Hola' };

function armarConSecreto({ leerSecreto = async () => CLAVE, env = { CLAVE_PRUEBA_SECRETO: ARN } } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const handler = crearHandler({ repo, almacen, env, leerSecreto, salida: (l) => lineas.push(l) });
  return { tabla, repo, handler, lineas };
}

test('con CLAVE_PRUEBA_SECRETO el modo es estricto con la clave leída del secreto', async () => {
  const pedidos = [];
  const cfg = await cargarConfigCanalEmulado({
    env: { CLAVE_PRUEBA_SECRETO: ARN },
    repo: crearRepositorioMemoria(),
    leerSecreto: async (arn) => { pedidos.push(arn); return CLAVE; },
  });
  assert.equal(cfg.modo, 'estricto');
  assert.equal(cfg.clave, CLAVE);
  assert.deepEqual(pedidos, [ARN]);
});

test('AC-4 desplegado: con la clave en el secreto, sin X-Clave-Prueba las tres rutas dan 401 y no se encola', async () => {
  const { handler, tabla } = armarConSecreto();
  const sin = { clave: null };
  for (const e of [getSalon(sin), postMensaje(HOLA, sin), getEnviados({ telefono: DUENA }, sin)]) {
    const r = await handler(e);
    assert.equal(r.statusCode, 401, e.rawPath);
    assert.equal(cuerpo(r).error.codigo, 'clave_invalida');
  }
  assert.equal([...tabla.items.values()].filter((i) => i.pk !== 'CONFIG').length, 0);
});

test('con la clave del secreto en X-Clave-Prueba las rutas se atienden', async () => {
  const { handler } = armarConSecreto();
  assert.equal((await handler(getSalon())).statusCode, 200);
  assert.equal((await handler(postMensaje(HOLA))).statusCode, 202);
  const m = cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes;
  assert.equal(m[0].codigo, 'R-06');
});

test('el secreto se lee una sola vez por instancia cuando ya está en modo estricto', async () => {
  let lecturas = 0;
  const { handler } = armarConSecreto({ leerSecreto: async () => { lecturas++; return CLAVE; } });
  await handler(getSalon());
  await handler(getSalon());
  assert.equal(lecturas, 1);
});

test('si el secreto no se puede leer o está vacío, falla cerrado: nunca modo abierto', async () => {
  for (const leerSecreto of [async () => { throw new Error('sin permiso'); }, async () => '', async () => 'corta']) {
    const { handler, lineas } = armarConSecreto({ leerSecreto });
    const r = await handler(getSalon({ clave: null }));
    assert.notEqual(r.statusCode, 200);
    assert.equal((await handler(postMensaje(HOLA, { clave: null }))).statusCode !== 202, true);
    assert.ok(lineas.every((l) => !l.includes(CLAVE)));
  }
});

test('la clave del secreto nunca se registra', async () => {
  const { handler, lineas } = armarConSecreto();
  await handler(getSalon());
  await handler(getSalon({ clave: 'incorrecta' }));
  assert.ok(lineas.length > 0);
  assert.ok(lineas.every((l) => !l.includes(CLAVE)));
});

test('AC-2: la respuesta R-06 aparece al filtrar con desde = encolado_en del POST', async () => {
  const { handler, tabla } = armarConSecreto();
  // En DynamoDB cada escritura tarda milisegundos; se simula para que el orden de las horas se note.
  const put = tabla.put.bind(tabla);
  tabla.put = async (...a) => { await new Promise((r) => setTimeout(r, 5)); return put(...a); };
  const post = cuerpo(await handler(postMensaje(HOLA)));
  const m = cuerpo(await handler(getEnviados({ telefono: DUENA, desde: post.encolado_en }))).mensajes;
  assert.equal(m.length, 1);
  assert.equal(m[0].codigo, 'R-06');
  assert.ok(m[0].enviado_en >= post.encolado_en);
});
