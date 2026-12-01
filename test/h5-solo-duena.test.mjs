import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armar, postMensaje } from './apoyo/eventos-api.mjs';

const DUENA = '+573000000001';
const CLIENTA = '+573000000110';
const lineasDe = (lineas, evento) => lineas.map((l) => JSON.parse(l)).filter((l) => l.evento === evento);

async function preparar() {
  const a = armar();
  a.enviar = (remitente, telefono, texto) => a.handler(postMensaje({ remitente, telefono, texto }));
  a.enviados = async (destino) => (await a.almacen.listarEnvios({ destino, limite: 100 })).valor;
  return a;
}

test('AC-1 · un número desconocido que escribe una orden no recibe respuesta y no se guarda nada', async () => {
  const { enviar, enviados, lineas } = await preparar();
  const tel = '+573000000901';
  assert.equal((await enviar('desconocido', tel, 'Cita: Laura Gómez, 3001234567, tinte, 15/03/2105, 3:00 pm')).statusCode, 202);
  assert.equal((await enviar('desconocido', tel, 'Vista')).statusCode, 202);
  assert.deepEqual(await enviados(tel), []);
  await enviar('duena', DUENA, 'Vista 15/03/2105');
  assert.equal((await enviados(DUENA))[0].codigo, 'R-11');
  const clasificados = lineasDe(lineas, 'remitente_clasificado').filter((l) => l.remitente === 'desconocido');
  assert.equal(clasificados.length, 2);
  assert.ok(clasificados.every((l) => /^[0-9a-f]{64}$/.test(l.telefono_seudonimo)));
  assert.deepEqual(lineasDe(lineas, 'comando_de_no_duena').map((l) => l.tipo_comando), ['registrar', 'vista']);
  assert.equal(lineasDe(lineas, 'RespuestaNoEntendida').length, 0);
});

test('AC-2 · una clienta que escribe una orden no recibe respuesta y su cita sigue guardada', async () => {
  const { enviar, enviados, lineas } = await preparar();
  const cita = 'Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm';
  await enviar('duena', DUENA, cita);
  assert.equal((await enviados(DUENA))[0].codigo, 'R-01');
  const antes = (await enviados(CLIENTA)).length;
  assert.equal((await enviar('clienta', CLIENTA, 'Cancelar: Ana Ruiz, 16/03/2105, 3:00 pm')).statusCode, 202);
  assert.equal((await enviados(CLIENTA)).length, antes);
  await enviar('duena', DUENA, cita);
  const r05 = (await enviados(DUENA))[0];
  assert.equal(r05.codigo, 'R-05');
  assert.match(r05.texto, /^Esa cita ya estaba guardada para .+ a las 3:00 p\. m\. No hice cambios\.$/);
  assert.equal(lineasDe(lineas, 'remitente_clasificado').filter((l) => l.remitente === 'clienta').length, 1);
  assert.equal(lineasDe(lineas, 'RespuestaNoEntendida').length, 1);
  assert.deepEqual(lineasDe(lineas, 'comando_de_no_duena').map((l) => l.tipo_comando), ['cancelar']);
});

test('una clienta que pide la vista o intenta registrar no recibe nada y no cambia citas', async () => {
  const { enviar, enviados, repo, lineas } = await preparar();
  await enviar('duena', DUENA, 'Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm');
  const salon = (await repo.buscarSalonPorNumero(DUENA)).valor;
  await enviar('clienta', CLIENTA, 'Vista 16/03/2105');
  await enviar('clienta', CLIENTA, 'Cita: Otra, 3000000111, tinte, 17/03/2105, 3:00 pm');
  assert.deepEqual(await enviados(CLIENTA), []);
  const citas = (await repo.listarCitas(salon.salon_id)).valor;
  assert.deepEqual(citas.map((c) => [c.inicio.slice(0, 10), c.estado]), [['2105-03-16', 'guardada']]);
  const comandos = lineasDe(lineas, 'comando_de_no_duena');
  assert.deepEqual(comandos.map((l) => [l.remitente, l.tipo_comando]), [['clienta', 'vista'], ['clienta', 'registrar']]);
});

test('un desconocido que escribe "hola" o manda un audio no recibe nada', async () => {
  const { enviar, enviados, lineas } = await preparar();
  await enviar('desconocido', '+573000000902', 'hola');
  await enviar('desconocido', '+573000000902', null);
  assert.deepEqual(await enviados('+573000000902'), []);
  assert.equal(lineasDe(lineas, 'comando_de_no_duena').length, 0);
});

test('un mensaje repetido de una clienta se clasifica una sola vez', async () => {
  const { repo, lineas, handler } = await preparar();
  await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto: 'Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm' }));
  const { crearProcesador } = await import('../src/procesador/procesador.mjs');
  const { crearLog } = await import('../src/comun/log.mjs');
  const enviados = [];
  const procesador = crearProcesador({ repo, canal: { enviarTexto: async (e) => { enviados.push(e); return { ok: false }; } }, log: crearLog({ componente: 'procesador', salida: (l) => lineas.push(l) }) });
  const mensaje = { version: 1, mensaje_id: 'wamid.REP', telefono_remitente: CLIENTA, recibido_en: new Date().toISOString(), texto: 'Vista', responde_a: null };
  assert.equal((await procesador.procesar(mensaje)).valor.clasificacion, 'clienta');
  assert.equal((await procesador.procesar(mensaje)).valor.resultado, 'ya_procesado');
  assert.equal(lineas.map((l) => JSON.parse(l)).filter((l) => l.correlacion_id === 'wamid.REP' && l.evento === 'remitente_clasificado').length, 1);
  assert.equal(lineasDe(lineas, 'mensaje_repetido').length, 1);
  assert.equal(enviados.length, 0);
});
