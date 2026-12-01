import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizar } from '../src/interprete/normalizar.mjs';
import { detectarComando } from '../src/interprete/comando.mjs';
import { interpretarRegistrar } from '../src/interprete/registrar.mjs';
import { normalizarTelefono } from '../src/comun/telefono.mjs';

const HOY = '2026-11-25';

test('normalizar: minúsculas, sin tildes y espacios reducidos', () => {
  assert.equal(normalizar('  Mañana   MIÉRCOLES  '), 'manana miercoles');
});

test('detectarComando: palabra clave completa al inicio', () => {
  for (const t of ['Cita: x', 'cita - x', 'CITA x', 'Registrar: x', 'agendar x', 'Cita:\nx', 'cita']) assert.equal(detectarComando(t), 'registrar', t);
  for (const t of ['Hola, quiero una cita', 'Cancelar: x', 'citación', null]) assert.equal(detectarComando(t), null, String(t));
  for (const t of ['Vista', 'vista 28/11', 'citas 28/11', 'Agenda']) assert.equal(detectarComando(t), 'vista', t);
});

test('normalizarTelefono: tres formas válidas a +573…', () => {
  for (const t of ['3001234567', '+573001234567', '573001234567', '+57 300 123 4567', '(300) 123-4567', '300.123.4567']) assert.equal(normalizarTelefono(t), '+573001234567', t);
  for (const t of ['12345', '2001234567', '30012345678', '+583001234567']) assert.equal(normalizarTelefono(t), null, t);
});

test('AC-1: forma con comas', () => {
  const r = interpretarRegistrar('Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 3:00 pm', HOY);
  assert.deepEqual(r, { ok: true, datos: { nombre_clienta: 'Laura Gómez', telefono: '+573000000101', servicio: 'tinte', inicio: '2105-03-15T15:00:00-05:00' } });
});

test('AC-2: CITA - con teléfono +57 espaciado y 24 horas', () => {
  const r = interpretarRegistrar('CITA - Ana Ruiz, +57 300 000 0102, corte, 20/06/2105, 15:30', HOY);
  assert.deepEqual(r.datos, { nombre_clienta: 'Ana Ruiz', telefono: '+573000000102', servicio: 'corte', inicio: '2105-06-20T15:30:00-05:00' });
});

test('AC-3: un dato por renglón', () => {
  const r = interpretarRegistrar('Cita:\nMaría Pérez\n3000000103\nmanicure\n21/06/2105\n11:00 am', HOY);
  assert.deepEqual(r.datos, { nombre_clienta: 'María Pérez', telefono: '+573000000103', servicio: 'manicure', inicio: '2105-06-21T11:00:00-05:00' });
});

test('los datos se reconocen por su forma, no por su posición', () => {
  const r = interpretarRegistrar('agendar 28/11, 3pm, Laura, 3001234567, tinte', HOY);
  assert.equal(r.datos.inicio, '2026-11-28T15:00:00-05:00');
  assert.equal(r.datos.nombre_clienta, 'Laura');
});

test('motivos de rechazo', () => {
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 3001234567, 28/11, 3pm', HOY), { ok: false, motivo: 'dato_faltante', dato_faltante: 'servicio' });
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 3001234567, tinte, 3pm', HOY), { ok: false, motivo: 'dato_faltante', dato_faltante: 'dia' });
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 12345, tinte, 28/11, 3pm', HOY), { ok: false, motivo: 'telefono_invalido' });
  assert.deepEqual(interpretarRegistrar('Cita: Laura, 3001234567, tinte, 28/11, 8', HOY), {
    ok: false, motivo: 'hora_ambigua', hora: { h: 8, mm: 0 },
    datos: { nombre_clienta: 'Laura', telefono: '+573001234567', servicio: 'tinte', fecha: '2026-11-28' },
  });
  assert.equal(interpretarRegistrar('Cita: Laura, 3001234567, tinte, 31/02, 3pm', HOY).motivo, 'dato_faltante');
});

test('controles de entrada: largo y caracteres de control', () => {
  assert.equal(interpretarRegistrar('Cita: La\u0000ura, 3001234567, tinte, 28/11, 3pm', HOY).dato_faltante, 'clienta');
  assert.equal(interpretarRegistrar(`Cita: Laura, 3001234567, ${'x'.repeat(61)}, 28/11, 3pm`, HOY).dato_faltante, 'servicio');
  assert.equal(interpretarRegistrar(`Cita: ${'y'.repeat(81)}, 3001234567, tinte, 28/11, 3pm`, HOY).dato_faltante, 'clienta');
  assert.equal(interpretarRegistrar(`Cita: ${'y'.repeat(80)}, 3001234567, ${'x'.repeat(60)}, 28/11, 3pm`, HOY).ok, true);
});

test('el intérprete no devuelve ningún identificador de salón', () => {
  const r = interpretarRegistrar('Cita: Laura, 3001234567, tinte, 28/11, 3pm, salon_id=B', HOY);
  assert.equal(r.ok, false);
  const ok = interpretarRegistrar('Cita: Laura, 3001234567, tinte, 28/11, 3pm', HOY);
  assert.deepEqual(Object.keys(ok.datos).sort(), ['inicio', 'nombre_clienta', 'servicio', 'telefono']);
});

// H3 · S-BE-1 / S-TEST-2: atribución del dato faltante y forma del teléfono.
const r = (t) => interpretarRegistrar(t, HOY);
const falta = (dato) => ({ ok: false, motivo: 'dato_faltante', dato_faltante: dato });

test('H3: falta cada uno de los cinco datos', () => {
  assert.deepEqual(r('Cita: 3001234567, 28/11, 3pm'), falta('clienta'));
  assert.deepEqual(r('Cita: Laura, tinte, 28/11, 3pm'), falta('telefono'));
  assert.deepEqual(r('Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm'), falta('servicio'));
  assert.deepEqual(r('Cita: Laura, 3001234567, tinte, 3pm'), falta('dia'));
  assert.deepEqual(r('Cita: Laura, 3001234567, tinte, 28/11'), falta('hora'));
});

test('H3: un texto de más se atribuye al día o a la hora que no se entendió', () => {
  assert.deepEqual(r('Cita: Laura Gómez, 3000000101, tinte, 31/02/2105, 3:00 pm'), falta('dia'));
  assert.deepEqual(r('Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 25:00'), falta('hora'));
  assert.deepEqual(r('Cita: Laura, 3001234567, tinte, 28/11, 3pm, algo más'), falta('servicio'));
});

test('H3: dos días, dos horas o dos teléfonos → falta ese dato', () => {
  assert.deepEqual(r('Cita: Laura, 3001234567, tinte, 28/11, 29/11, 3pm'), falta('dia'));
  assert.deepEqual(r('Cita: Laura, 3001234567, tinte, 28/11, 3pm, 4pm'), falta('hora'));
  assert.deepEqual(r('Cita: Laura, 3001234567, 3001234568, tinte, 28/11, 3pm'), falta('telefono'));
});

test('H3: teléfonos inválidos y válidos', () => {
  for (const t of ['12345', '1234', '2001234567', '30012345678']) {
    assert.deepEqual(r(`Cita: Laura, ${t}, tinte, 28/11, 3pm`), { ok: false, motivo: 'telefono_invalido' }, t);
  }
  assert.equal(r('Cita: Laura, 300 123 4567, tinte, 28/11, 3pm').datos.telefono, '+573001234567');
});

test('H3: el intérprete trabaja solo sobre los primeros 4.096 caracteres', () => {
  const base = 'Cita: Laura, 3001234567, tinte, 28/11, 3pm';
  assert.equal(r(base + ', ' + 'x'.repeat(5000)).ok, false);
  const largo = base.padEnd(4096, ' ') + ', otro texto';
  assert.equal(r(largo).ok, true);
});
