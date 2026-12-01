import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretarVista } from '../src/interprete/vista.mjs';
import { leerDia } from '../src/interprete/fecha-hora.mjs';

// Intérprete de Vista (api-contract § 3.1.3) con un "hoy" fijo: función pura (ADR-008).
test('Vista sin día es mañana, marcada como por defecto', () => {
  assert.deepEqual(interpretarVista('Vista', '2026-12-01'), { ok: true, fecha: '2026-12-02', por_defecto: true });
  assert.deepEqual(interpretarVista('  agenda  ', '2026-12-01'), { ok: true, fecha: '2026-12-02', por_defecto: true });
});

test('mañana cruza el cambio de año y el 29 de febrero', () => {
  assert.equal(interpretarVista('Vista', '2026-12-31').fecha, '2027-01-01');
  assert.equal(interpretarVista('Vista', '2028-02-28').fecha, '2028-02-29');
  assert.equal(interpretarVista('Vista', '2027-02-28').fecha, '2027-03-01');
});

test('con día: formatos y separadores tolerados', () => {
  for (const texto of ['Vista 15/03/2105', 'Vista: 15/03/2105', 'Vista - 15/03/2105', 'citas 15/03/2105', 'AGENDA 15/03/2105', 'vista 15-03-2105']) {
    assert.deepEqual(interpretarVista(texto, '2026-12-01'), { ok: true, fecha: '2105-03-15', por_defecto: false }, texto);
  }
});

test('Vista 28/11 sin año usa la regla de Registrar', () => {
  assert.equal(interpretarVista('Vista 28/11', '2026-12-01').fecha, leerDia('28/11', '2026-12-01').fecha);
  assert.equal(interpretarVista('Vista 15/12', '2026-12-01').fecha, '2026-12-15');
});

test('un texto que no es un día → { ok: false }', () => {
  for (const texto of ['Vista el otro jueves', 'Vista el otro jueves por la tarde', 'Vista 32/13', 'Vista mañana por la tarde', 'Vista +573000000001', `Vista ${'x'.repeat(10000)}`]) {
    assert.deepEqual(interpretarVista(texto, '2026-12-01'), { ok: false }, texto.slice(0, 40));
  }
});
