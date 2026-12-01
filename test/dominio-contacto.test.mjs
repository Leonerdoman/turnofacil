import test from 'node:test';
import assert from 'node:assert/strict';
import { darDeBaja, estaDadaDeBaja } from '../src/dominio/contacto.mjs';

const AHORA = '2026-12-01T10:00:00.000-05:00';

test('H10 darDeBaja: una activa pasa a dada_de_baja con la hora', () => {
  const r = darDeBaja({ contacto: { telefono_seudonimo: 's1', condicion: 'activa', creado_en: 'x' }, telefono_seudonimo: 's1', ahora: AHORA });
  assert.equal(r.cambio, true);
  assert.deepEqual(r.contacto, { telefono_seudonimo: 's1', condicion: 'dada_de_baja', creado_en: 'x', dada_de_baja_en: AHORA });
});

test('H10 darDeBaja: una ya dada de baja no cambia ni su fecha (Inv-CON-02)', () => {
  const r = darDeBaja({ contacto: { telefono_seudonimo: 's1', condicion: 'dada_de_baja', dada_de_baja_en: 'antes' }, telefono_seudonimo: 's1', ahora: AHORA });
  assert.deepEqual(r, { cambio: false, motivo: 'ya_dada_de_baja' });
});

test('H10 darDeBaja: sin contacto lo crea ya dado de baja (OQ-H10-3)', () => {
  const r = darDeBaja({ contacto: null, telefono_seudonimo: 's2', ahora: AHORA });
  assert.deepEqual(r, { cambio: true, contacto: { telefono_seudonimo: 's2', condicion: 'dada_de_baja', dada_de_baja_en: AHORA, creado_en: AHORA } });
});

test('H10 estaDadaDeBaja: activa, dada de baja y sin contacto', () => {
  assert.equal(estaDadaDeBaja({ condicion: 'activa' }), false);
  assert.equal(estaDadaDeBaja({ condicion: 'dada_de_baja' }), true);
  assert.equal(estaDadaDeBaja(null), false);
});
