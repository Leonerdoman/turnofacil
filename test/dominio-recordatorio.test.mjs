import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horasDeRecordatorio, decidirEnvio, decidirTrasError } from '../src/dominio/recordatorio.mjs';

const d = (t) => new Date(t);
const horas = (inicio, ahora) => Object.fromEntries(horasDeRecordatorio({ inicio, ahora: d(ahora) }).map((h) => [h.tipo, h.hora_programada]));

test('cita a las 15:00: 18:00 del día anterior y 13:00', () => {
  assert.deepEqual(horas('2026-12-05T15:00:00-05:00', '2026-12-01T08:00:00-05:00'), {
    dia_antes: '2026-12-04T18:00:00-05:00', dos_horas_antes: '2026-12-05T13:00:00-05:00',
  });
});

test('cita a las 00:30: el 2 cae a las 22:30 del día anterior', () => {
  assert.deepEqual(horas('2026-12-05T00:30:00-05:00', '2026-12-01T08:00:00-05:00'), {
    dia_antes: '2026-12-04T18:00:00-05:00', dos_horas_antes: '2026-12-04T22:30:00-05:00',
  });
});

test('cambio de año y 29 de febrero', () => {
  assert.equal(horas('2027-01-01T09:00:00-05:00', '2026-12-01T08:00:00-05:00').dia_antes, '2026-12-31T18:00:00-05:00');
  assert.equal(horas('2028-03-01T09:00:00-05:00', '2026-12-01T08:00:00-05:00').dia_antes, '2028-02-29T18:00:00-05:00');
});

test('AC-4: si un momento ya pasó, solo queda el que falta; igual a la hora se omite', () => {
  assert.deepEqual(Object.keys(horas('2026-12-02T19:00:00-05:00', '2026-12-01T18:30:00-05:00')), ['dos_horas_antes']);
  assert.deepEqual(Object.keys(horas('2026-12-02T15:00:00-05:00', '2026-12-01T18:00:00-05:00')), ['dos_horas_antes']);
  assert.deepEqual(horas('2026-12-01T15:00:00-05:00', '2026-12-01T14:30:00-05:00'), {});
});

test('decidirEnvio por estado de la cita, contacto y salón', () => {
  const cita = (estado) => ({ estado, telefono: '+573000000150', datos_borrados: false });
  for (const e of ['guardada', 'confirmada']) assert.equal(decidirEnvio({ cita: cita(e), salon: {}, contacto: {} }), 'enviar');
  for (const e of ['cancelada_duena', 'cancelada_clienta', 'cancelada_clienta_cerrada']) {
    assert.deepEqual(decidirEnvio({ cita: cita(e), salon: {} }), { omitir: 'cita_cancelada' });
  }
  assert.deepEqual(decidirEnvio({ cita: null }), { omitir: 'cita_cancelada' });
  assert.deepEqual(decidirEnvio({ cita: { ...cita('guardada'), datos_borrados: true } }), { omitir: 'cita_cancelada' });
  assert.deepEqual(decidirEnvio({ cita: cita('guardada'), contacto: { condicion: 'dada_de_baja' } }), { omitir: 'clienta_dada_de_baja' });
  assert.deepEqual(decidirEnvio({ cita: cita('guardada'), salon: { envio_activo: false } }), { omitir: 'envio_apagado' });
});

test('decidirTrasError: permanente, transitorio antes y después de 300 s', () => {
  const inicio = '2026-12-05T15:00:00-05:00';
  const r1 = { tipo: 'dia_antes', hora_programada: '2026-12-04T18:00:00-05:00' };
  const r2 = { tipo: 'dos_horas_antes', hora_programada: '2026-12-05T13:00:00-05:00' };
  const t = { tipo: 'transitorio' };
  assert.deepEqual(decidirTrasError({ recordatorio: r1, error: { tipo: 'permanente' }, ahora: d('2026-12-04T18:00:00-05:00'), inicio }), { estado: 'no_entregable' });
  assert.equal(decidirTrasError({ recordatorio: r2, error: t, ahora: d('2026-12-05T13:04:59-05:00'), inicio }).estado, 'reintentar');
  assert.deepEqual(decidirTrasError({ recordatorio: r2, error: t, ahora: d('2026-12-05T13:05:00-05:00'), inicio }), { estado: 'incumplido' });
  assert.deepEqual(decidirTrasError({ recordatorio: r1, error: t, ahora: d('2026-12-04T18:05:00-05:00'), inicio }),
    { estado: 'reintentar', proximo_intento_en: '2026-12-04T18:10:00-05:00' });
  assert.deepEqual(decidirTrasError({ recordatorio: r1, error: t, ahora: d('2026-12-05T13:00:00-05:00'), inicio }), { estado: 'incumplido' });
});
