import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerAclaracion } from '../src/interprete/aclaracion.mjs';
import { leerHora, textoHoraAmbigua } from '../src/interprete/fecha-hora.mjs';
import { interpretarRegistrar } from '../src/interprete/registrar.mjs';

const H8 = { h: 8, mm: 0 };

test('leerHora: tabla de § 3.1.1.1', () => {
  assert.deepEqual(leerHora('12'), { hh: 12, mm: 0 });
  assert.deepEqual(leerHora('12:30'), { hh: 12, mm: 30 });
  for (let h = 1; h <= 6; h++) assert.deepEqual(leerHora(String(h)), { hh: h + 12, mm: 0 });
  assert.deepEqual(leerHora('10'), { hh: 10, mm: 0 });
  assert.deepEqual(leerHora('11'), { hh: 11, mm: 0 });
  assert.deepEqual(leerHora('10:30'), { hh: 10, mm: 30 });
  for (const h of ['7', '8', '9']) assert.deepEqual(leerHora(h), { ambigua: Number(h), mm: 0 });
  assert.deepEqual(leerHora('8:30'), { ambigua: 8, mm: 30 });
  assert.deepEqual(leerHora('8h'), { ambigua: 8, mm: 0 });
  assert.deepEqual(leerHora('0'), { hh: 0, mm: 0 });
  for (let h = 13; h <= 23; h++) assert.deepEqual(leerHora(String(h)), { hh: h, mm: 0 });
  assert.deepEqual(leerHora('7 am'), { hh: 7, mm: 0 });
  assert.deepEqual(leerHora('9 pm'), { hh: 21, mm: 0 });
  assert.deepEqual(leerHora('19:00'), { hh: 19, mm: 0 });
});

test('textoHoraAmbigua: 8 y 8:30', () => {
  assert.equal(textoHoraAmbigua({ h: 8, mm: 0 }), '8');
  assert.equal(textoHoraAmbigua({ h: 8, mm: 30 }), '8:30');
});

test('interpretarRegistrar: la hora ambigua conserva minutos y datos; el orden de validaciones se respeta', () => {
  const hoy = '2026-12-01';
  assert.deepEqual(interpretarRegistrar('Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 8', hoy), {
    ok: false, motivo: 'hora_ambigua', hora: { h: 8, mm: 0 },
    datos: { nombre_clienta: 'Laura Gómez', telefono: '+573000000101', servicio: 'tinte', fecha: '2105-03-15' },
  });
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 3000000101, tinte, 15/03/2105, 8:30', hoy).hora, { h: 8, mm: 30 });
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 3000000101, tinte, 15/03/2105, 8h', hoy).hora, { h: 8, mm: 0 });
  assert.equal(interpretarRegistrar('Cita: Laura, 3000000101, 15/03/2105, 8', hoy).dato_faltante, 'servicio');
  assert.equal(interpretarRegistrar('Cita: Laura, 12345, tinte, 15/03/2105, 8', hoy).motivo, 'telefono_invalido');
  for (const [h, inicio] of [['3', '15:00'], ['10:30', '10:30'], ['12', '12:00'], ['19:00', '19:00'], ['8 pm', '20:00']]) {
    const r = interpretarRegistrar(`Cita: Laura, 3000000101, tinte, 15/03/2105, ${h}`, hoy);
    assert.equal(r.ok, true, h);
    assert.equal(r.datos.inicio, `2105-03-15T${inicio}:00-05:00`);
  }
});

test('leerAclaracion: formas de mañana y de noche, con mayúsculas, tildes y puntos', () => {
  for (const t of ['mañana', 'MAÑANA', 'manana', 'De la Mañana', 'de la manana', 'am', 'AM', 'a. m.', 'A. M.', 'a m', ' Mañana. ']) {
    assert.deepEqual(leerAclaracion(t, H8), { hh: 8, mm: 0, respuesta: 'manana' }, t);
  }
  for (const t of ['noche', 'Noche', '¡Noche!', 'de la noche', 'De la Noche', 'tarde', 'de la tarde', 'pm', 'p. m.', 'P.M.', 'p m']) {
    assert.deepEqual(leerAclaracion(t, H8), { hh: 20, mm: 0, respuesta: 'noche' }, t);
  }
  assert.deepEqual(leerAclaracion('pm', { h: 8, mm: 30 }), { hh: 20, mm: 30, respuesta: 'noche' });
});

test('leerAclaracion: hora completa y lo que no es respuesta', () => {
  assert.deepEqual(leerAclaracion('8 pm', H8), { hh: 20, mm: 0, respuesta: 'hora_completa' });
  assert.deepEqual(leerAclaracion('20:30', H8), { hh: 20, mm: 30, respuesta: 'hora_completa' });
  assert.deepEqual(leerAclaracion('21:00', { h: 9, mm: 0 }), { hh: 21, mm: 0, respuesta: 'hora_completa' });
  for (const t of ['9', 'hola', 'mañana a las 8', 'mañana no puedo', 'noche porfa', '', '<script>', '🙂🙂']) {
    assert.equal(leerAclaracion(t, H8), null, t);
  }
  assert.equal(leerAclaracion(undefined, H8), null);
});
