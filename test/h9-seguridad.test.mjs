import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH9, CITA, CLIENTA, DUENA, INICIO, T } from './apoyo/h9.mjs';
import { esCargaCierre } from '../src/recordatorios/cierre.mjs';

const OTRA = '+573000000160';

test('responde_a de otra clienta no toca su cita y queda WARN responde_a_ajeno', async () => {
  const a = armarH9();
  const citaA = await a.registrar(CITA);
  const msgA = await a.enviarRecordatorio(citaA.cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  await a.responder('no puedo', { responde_a: msgA, telefono: OTRA });
  assert.equal((await a.cita(citaA.cita_id)).estado, 'guardada');
  assert.equal(a.registros('responde_a_ajeno').length, 0); // OTRA no es clienta: ni siquiera se busca
  await a.registrar('Cita: Sofía Paz, 3000000160, corte, 06/12/2026, 3:00 pm');
  await a.responder('no puedo', { responde_a: msgA, telefono: OTRA });
  assert.equal((await a.cita(citaA.cita_id)).estado, 'guardada');
  assert.equal(a.registros('responde_a_ajeno').length, 1);
  assert.equal(a.registros('respuesta_clasificada').at(-1).via_asociacion, 'ninguna');
});

test('la dueña que escribe "sí" va por su camino (R-06) y no cambia ninguna cita', async () => {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  await a.enviarRecordatorio(cita_id);
  await a.escribir('sí');
  assert.equal((await a.enviados(DUENA))[0].codigo, 'R-06');
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
});

test('registros, eventos y respuestas guardadas sin datos personales ni texto; la clienta solo recibe recordatorios', async () => {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  await a.enviarRecordatorio(cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  for (const t of ['sí', 'a qué hora era', 'no puedo']) await a.responder(t);
  a.en(INICIO);
  await a.cerrar(cita_id);
  const tras = a.lineas.slice(a.lineas.findIndex((l) => l.includes('respuesta_clasificada')));
  const datos = JSON.stringify([tras, await a.eventos('CitaConfirmada'), await a.eventos('RespuestaNoEntendida'), await a.eventos('CitaCerrada'), await a.respuestas(cita_id)]);
  for (const prohibido of ['Laura', 'tinte', '3000000150', 'a qué hora era', 'no puedo']) assert.ok(!datos.includes(prohibido), prohibido);
  const r = (await a.respuestas(cita_id))[0];
  for (const campo of ['mensaje_id', 'cita_id', 'salon_id', 'clasificacion', 'telefono_seudonimo']) assert.ok(r[campo], campo);
  assert.ok((await a.enviados(CLIENTA)).every((m) => m.forma === 'plantilla'));
});

test('carga de cierre inválida no cierra nada', async () => {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  a.en(INICIO);
  assert.equal(esCargaCierre({ version: 1, cita_id: 'x' }), false);
  for (const carga of [{ version: 1, cita_id: 'x' }, { version: 2, cita_id }, { version: 1, cita_id, estado: 'sin_confirmar' }]) await a.handler(carga);
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  await a.cerrar(cita_id);
  assert.equal((await a.cita(cita_id)).estado, 'sin_confirmar');
});
