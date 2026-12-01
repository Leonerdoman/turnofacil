import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerDia, leerHora, armarInicio, diaTexto, horaTexto, hoyColombia } from '../src/interprete/fecha-hora.mjs';

const HOY = '2026-11-25'; // miércoles

test('leerDia: formatos numéricos del contrato', () => {
  assert.deepEqual(leerDia('28/11', HOY), { fecha: '2026-11-28' });
  assert.deepEqual(leerDia('5/1/2027', HOY), { fecha: '2027-01-05' });
  assert.deepEqual(leerDia('15/03/2105', HOY), { fecha: '2105-03-15' });
  assert.deepEqual(leerDia('28-11', HOY), { fecha: '2026-11-28' });
  assert.deepEqual(leerDia('28-11-2026', HOY), { fecha: '2026-11-28' });
  assert.equal(leerDia('31/02', HOY), null);
  assert.equal(leerDia('29/02/2101', HOY), null);
  assert.equal(leerDia('laura', HOY), null);
});

test('leerDia: palabras y días de la semana', () => {
  assert.deepEqual(leerDia('hoy', HOY), { fecha: '2026-11-25' });
  assert.deepEqual(leerDia('manana', HOY), { fecha: '2026-11-26' });
  assert.deepEqual(leerDia('pasado manana', HOY), { fecha: '2026-11-27' });
  assert.deepEqual(leerDia('viernes', HOY), { fecha: '2026-11-27' });
  assert.deepEqual(leerDia('miercoles', HOY), { fecha: '2026-12-02' });
  assert.deepEqual(leerDia('sabado', HOY), { fecha: '2026-11-28' });
});

test('leerDia: dd/mm sin año usa el año siguiente solo dentro de 60 días', () => {
  assert.deepEqual(leerDia('05/01', '2026-12-20'), { fecha: '2027-01-05' });
  assert.deepEqual(leerDia('05/03', '2026-12-20'), { fecha: '2026-03-05' });
  assert.deepEqual(leerDia('20/12', '2026-12-20'), { fecha: '2026-12-20' });
});

test('leerHora: con a. m. / p. m. y 24 horas', () => {
  for (const [t, h] of [['3:00 pm', [15, 0]], ['3pm', [15, 0]], ['3 p. m.', [15, 0]], ['3:30pm', [15, 30]],
    ['11:00 am', [11, 0]], ['15:00', [15, 0]], ['15h', [15, 0]], ['15:30', [15, 30]], ['12 am', [0, 0]], ['12:00 pm', [12, 0]], ['7 pm', [19, 0]]]) {
    assert.deepEqual(leerHora(t), { hh: h[0], mm: h[1] }, t);
  }
});

test('leerHora: sin a. m. ni p. m. (regla de la hora)', () => {
  assert.deepEqual(leerHora('12'), { hh: 12, mm: 0 });
  assert.deepEqual(leerHora('12:30'), { hh: 12, mm: 30 });
  for (const h of [1, 2, 3, 4, 5, 6]) assert.deepEqual(leerHora(String(h)), { hh: h + 12, mm: 0 });
  assert.deepEqual(leerHora('10'), { hh: 10, mm: 0 });
  assert.deepEqual(leerHora('10:30'), { hh: 10, mm: 30 });
  assert.deepEqual(leerHora('11'), { hh: 11, mm: 0 });
  assert.deepEqual(leerHora('0:30'), { hh: 0, mm: 30 });
  for (const h of ['7', '8', '9', '8:30']) assert.deepEqual(leerHora(h), { ambigua: Number(h.split(':')[0]), mm: Number(h.split(':')[1] ?? 0) }, h);
  assert.equal(leerHora('25:00'), null);
  assert.equal(leerHora('3:75'), null);
  assert.equal(leerHora('13 pm'), null);
  assert.equal(leerHora('tinte'), null);
});

test('armarInicio, diaTexto y horaTexto', () => {
  const i = armarInicio('2105-03-15', { hh: 15, mm: 0 });
  assert.equal(i, '2105-03-15T15:00:00-05:00');
  assert.equal(diaTexto(i), 'dom 15/03');
  assert.equal(diaTexto('2026-11-28T10:00:00-05:00'), 'sáb 28/11');
  assert.equal(diaTexto('2026-11-25T10:00:00-05:00'), 'mié 25/11');
  assert.equal(horaTexto(i), '3:00 p. m.');
  assert.equal(horaTexto('2026-11-25T11:00:00-05:00'), '11:00 a. m.');
  assert.equal(horaTexto('2026-11-25T12:00:00-05:00'), '12:00 m.');
  assert.equal(horaTexto('2026-11-25T12:30:00-05:00'), '12:30 p. m.');
  assert.equal(horaTexto('2026-11-25T00:30:00-05:00'), '12:30 a. m.');
  assert.equal(hoyColombia(new Date('2026-11-26T03:00:00Z')), '2026-11-25');
});
