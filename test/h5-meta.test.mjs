import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerCuerpoMeta } from '../src/webhook/meta.mjs';

const AHORA = new Date('2105-03-10T20:00:00Z');
const cuerpo = (mensajes, statuses) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1' }, messages: mensajes, statuses } }] }],
});

test('el ejemplo de api-contract § 2.2 da un MensajeEntrante (§ 6.2) y cuenta el estado descartado', () => {
  const r = leerCuerpoMeta(cuerpo([{
    id: 'wamid.A', from: '573001234567', timestamp: '1764356400', type: 'text',
    text: { body: 'Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm' }, context: { id: 'wamid.REC' },
  }], [{ id: 'wamid.REC', status: 'failed' }]), AHORA);
  assert.equal(r.ok, true);
  assert.deepEqual(r.mensajes, [{
    version: 1, mensaje_id: 'wamid.A', telefono_remitente: '+573001234567', recibido_en: '2105-03-10T15:00:00.000-05:00',
    texto: 'Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm', responde_a: 'wamid.REC',
  }]);
  assert.equal(r.estados_descartados, 1);
  assert.equal(r.invalidos, 0);
});

test('audio → texto null; reacción 👍 → "👍"; otra reacción → null; texto largo truncado a 4.096', () => {
  const r = leerCuerpoMeta(cuerpo([
    { id: 'w1', from: '573001234567', type: 'audio', audio: { id: 'x' } },
    { id: 'w2', from: '573001234567', type: 'reaction', reaction: { message_id: 'wamid.REC', emoji: '👍' } },
    { id: 'w3', from: '573001234567', type: 'reaction', reaction: { message_id: 'wamid.REC', emoji: '❤️' } },
    { id: 'w4', from: '573001234567', type: 'text', text: { body: 'a'.repeat(5000) } },
  ]), AHORA);
  assert.deepEqual(r.mensajes.map((m) => m.texto?.length ?? null), [null, 2, null, 4096]);
  assert.equal(r.mensajes[1].texto, '👍');
  assert.equal(r.mensajes[1].responde_a, 'wamid.REC');
  assert.equal(r.mensajes[0].responde_a, null);
});

test('sin id o con un from que no es móvil colombiano → inválido, no se arma', () => {
  const r = leerCuerpoMeta(cuerpo([
    { from: '573001234567', type: 'text', text: { body: 'x' } },
    { id: 'w5', from: '14155550100', type: 'text', text: { body: 'x' } },
    { id: 'w6', type: 'text', text: { body: 'x' } },
  ]), AHORA);
  assert.equal(r.mensajes.length, 0);
  assert.equal(r.invalidos, 3);
});

test('sin entry como lista → cuerpo_invalido', () => {
  for (const c of [{}, { entry: 'x' }, null, [], 'texto']) {
    assert.deepEqual(leerCuerpoMeta(c, AHORA), { ok: false, motivo: 'cuerpo_invalido' });
  }
  assert.equal(leerCuerpoMeta({ entry: [{}] }, AHORA).ok, true);
});
