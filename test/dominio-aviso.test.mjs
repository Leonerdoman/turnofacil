import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tipoDeAviso, variablesDelAviso, decidirAvisoTrasError } from '../src/dominio/aviso.mjs';
import { renderizarPlantilla } from '../src/canal/plantillas.mjs';

const cita = (inicio = '2026-12-05T15:00:00-05:00') => ({ nombre_clienta: 'Laura Gómez', servicio: 'tinte', inicio });
const aviso = (n, creado_en = '2026-12-04T18:30:00-05:00') => ({ creado_en, intentos: Array.from({ length: n }, () => ({ resultado: 'error' })) });

test('tipoDeAviso: solo la cancelación de la clienta y la reconfirmación avisan (RB-11, Inv-AVI-01)', () => {
  assert.equal(tipoDeAviso('CitaCanceladaPorLaClienta'), 'cancelacion');
  assert.equal(tipoDeAviso('CitaReconfirmada'), 'reconfirmacion');
  for (const e of ['CitaConfirmada', 'CitaCanceladaPorLaDuena', 'CitaCerrada', undefined]) assert.equal(tipoDeAviso(e), null);
});

test('variablesDelAviso: orden de api-contract § 3.4 y texto sin punto doble', () => {
  const v = variablesDelAviso({ cita: cita(), tipo: 'cancelacion' });
  assert.deepEqual(v, ['Laura Gómez', 'canceló', 'tinte', 'sáb 05/12', '3:00 p. m.']);
  assert.equal(renderizarPlantilla('aviso_a_duena_v1', v), 'Aviso TurnoFácil: Laura Gómez canceló su cita de tinte del sáb 05/12 a las 3:00 p. m.');
  assert.equal(variablesDelAviso({ cita: cita(), tipo: 'reconfirmacion' })[1], 'volvió a confirmar');
  assert.equal(variablesDelAviso({ cita: cita('2026-12-05T12:00:00-05:00'), tipo: 'cancelacion' })[4], '12:00 m.');
  assert.equal(variablesDelAviso({ cita: cita('2026-12-05T09:30:00-05:00'), tipo: 'cancelacion' })[4], '9:30 a. m.');
  assert.equal(variablesDelAviso({ cita: cita('2026-12-05T20:00:00-05:00'), tipo: 'cancelacion' })[4], '8:00 p. m.');
});

test('decidirAvisoTrasError: permanente no se reintenta', () => {
  assert.deepEqual(decidirAvisoTrasError({ aviso: aviso(1), error: { tipo: 'permanente' }, ahora: new Date('2026-12-04T18:30:00-05:00') }), { estado: 'no_entregado' });
});

test('decidirAvisoTrasError: transitorio a los 10 s, a los 30 s y después no entregado (ADR-004)', () => {
  const ahora = new Date('2026-12-04T18:30:00-05:00');
  assert.deepEqual(decidirAvisoTrasError({ aviso: aviso(1), error: { tipo: 'transitorio' }, ahora }), { estado: 'reintentar', proximo_intento_en: '2026-12-04T18:30:10-05:00' });
  assert.deepEqual(decidirAvisoTrasError({ aviso: aviso(2), error: { tipo: 'transitorio' }, ahora }), { estado: 'reintentar', proximo_intento_en: '2026-12-04T18:30:30-05:00' });
  assert.deepEqual(decidirAvisoTrasError({ aviso: aviso(3), error: { tipo: 'transitorio' }, ahora }), { estado: 'no_entregado' });
});

test('decidirAvisoTrasError: transitorio con 300 s vencidos no se reintenta', () => {
  const ahora = new Date('2026-12-04T18:35:00-05:00');
  assert.deepEqual(decidirAvisoTrasError({ aviso: aviso(1), error: { tipo: 'transitorio' }, ahora }), { estado: 'no_entregado' });
  assert.equal(decidirAvisoTrasError({ aviso: aviso(1), error: { tipo: 'transitorio' }, ahora: new Date('2026-12-04T18:34:59-05:00') }).estado, 'reintentar');
});
