import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectarComando } from '../src/interprete/comando.mjs';
import { interpretarCancelar } from '../src/interprete/cancelar.mjs';

const HOY = '2026-12-01';

test('detectarComando reconoce Cancelar y sus sinónimos como palabra completa', () => {
  for (const t of ['cancelar: x', 'Cancela x', 'ANULAR: x', 'cancelar - x']) assert.equal(detectarComando(t), 'cancelar', t);
  for (const t of ['cancelación', 'cancelo', 'quiero cancelar']) assert.equal(detectarComando(t), null, t);
});

test('formato básico, sin tildes y con teléfono en cualquier posición', () => {
  assert.deepEqual(interpretarCancelar('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm', HOY),
    { ok: true, datos: { nombre_clienta: 'Marta Díaz', inicio: '2105-03-20T14:00:00-05:00', telefono: null } });
  assert.equal(interpretarCancelar('cancelar: marta diaz, 20/03/2105, 2pm', HOY).datos.inicio, '2105-03-20T14:00:00-05:00');
  assert.deepEqual(interpretarCancelar('Cancelar: Sofía Pérez, 3000000132, 22/03/2105, 5:00 pm', HOY).datos,
    { nombre_clienta: 'Sofía Pérez', inicio: '2105-03-22T17:00:00-05:00', telefono: '+573000000132' });
  assert.equal(interpretarCancelar('Cancelar: 22/03/2105, Sofía Pérez, 5:00 pm, 3000000132', HOY).datos.telefono, '+573000000132');
  assert.equal(interpretarCancelar('Anular - Marta Díaz, 20/03/2105, 2:00 pm', HOY).ok, true);
  assert.equal(interpretarCancelar('Cancelar:\nMarta Díaz\n20/03/2105\n2:00 pm', HOY).ok, true);
});

test('dd/mm sin año usa la regla de Registrar', () => {
  assert.equal(interpretarCancelar('Cancelar: Ana, 15/12, 3:00 pm', HOY).datos.inicio, '2026-12-15T15:00:00-05:00');
  assert.equal(interpretarCancelar('Cancelar: Ana, 10/01, 3:00 pm', HOY).datos.inicio, '2027-01-10T15:00:00-05:00');
});

test('rechazos: datos faltantes o de más, teléfono inválido, hora ambigua, nombre largo', () => {
  const motivo = (t) => interpretarCancelar(t, HOY).motivo;
  assert.equal(motivo('Cancelar: Marta Díaz, 20/03/2105'), 'no_entendido');
  assert.equal(motivo('Cancelar: 20/03/2105, 2:00 pm'), 'no_entendido');
  assert.equal(motivo('Cancelar: Marta Díaz, uñas, 20/03/2105, 2:00 pm'), 'no_entendido');
  assert.equal(motivo('Cancelar: Marta, 3000000130, 3000000131, 20/03/2105, 2:00 pm'), 'no_entendido');
  assert.equal(motivo(`Cancelar: ${'a'.repeat(81)}, 20/03/2105, 2:00 pm`), 'no_entendido');
  assert.equal(motivo('Cancelar: Sofía Pérez, 12345, 22/03/2105, 5:00 pm'), 'telefono_invalido');
  assert.equal(motivo('Cancelar: Marta Díaz, 20/03/2105, 8'), 'hora_ambigua');
  assert.equal(motivo(`Cancelar:${'x'.repeat(10000)}`), 'no_entendido');
});

test('el intérprete no depende de datos ni del canal (ADR-008)', () => {
  const fuente = readFileSync(new URL('../src/interprete/cancelar.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(fuente, /datos\/|canal\//);
});
