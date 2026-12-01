import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registrarCita } from '../src/dominio/cita.mjs';

const datos = { nombre_clienta: 'Laura', telefono: '+573001234567', servicio: 'tinte', inicio: '2026-11-25T15:00:00-05:00' };
const ahora = new Date('2026-11-25T19:59:00Z'); // 14:59 en Colombia

test('una cita con datos completos y futura nace en guardada', () => {
  const r = registrarCita({ datos, salon_id: 'S1', ahora });
  assert.equal(r.ok, true);
  assert.match(r.cita.cita_id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.deepEqual({ ...r.cita, cita_id: 'x' }, {
    cita_id: 'x', salon_id: 'S1', ...datos, estado: 'guardada', ultima_respuesta_valida: null,
    registrada_en: '2026-11-25T14:59:00.000-05:00', clienta_dada_de_baja_al_registrar: false, datos_borrados: false,
  });
});

test('Inv-CIT-03: inicio no futuro → fecha_pasada', () => {
  assert.deepEqual(registrarCita({ datos, salon_id: 'S1', ahora: new Date('2026-11-25T20:01:00Z') }), { ok: false, motivo: 'fecha_pasada', inicio: datos.inicio });
  assert.equal(registrarCita({ datos, salon_id: 'S1', ahora: new Date('2026-11-25T20:00:00Z') }).motivo, 'fecha_pasada');
});

test('defensa en el dominio: datos incompletos o teléfono sin normalizar', () => {
  assert.equal(registrarCita({ datos: { ...datos, servicio: '' }, salon_id: 'S1', ahora }).motivo, 'dato_faltante');
  assert.equal(registrarCita({ datos: { ...datos, telefono: '3001234567' }, salon_id: 'S1', ahora }).motivo, 'telefono_invalido');
  assert.equal(registrarCita({ datos, salon_id: '', ahora }).ok, false);
});

test('H3: el rechazo por fecha pasada trae el inicio rechazado', () => {
  const r = registrarCita({ datos: { ...datos, inicio: '2020-01-10T15:00:00-05:00' }, salon_id: 'S1', ahora });
  assert.deepEqual(r, { ok: false, motivo: 'fecha_pasada', inicio: '2020-01-10T15:00:00-05:00' });
});

test('cancelarPorDuena: desde cada estado cancelable pasa a cancelada_duena', async () => {
  const { cancelarPorDuena } = await import('../src/dominio/cita.mjs');
  const antes = new Date('2026-11-25T19:00:00Z');
  for (const estado of ['guardada', 'confirmada', 'cancelada_clienta']) {
    const r = cancelarPorDuena({ cita: { ...datos, estado, version: 1, ultima_respuesta_valida: 'si' }, ahora: antes });
    assert.equal(r.ok, true, estado);
    assert.equal(r.estado_anterior, estado);
    assert.equal(r.cita.estado, 'cancelada_duena');
    assert.equal(r.cita.cancelada_en, '2026-11-25T14:00:00.000-05:00');
    assert.equal(r.cita.ultima_respuesta_valida, 'si');
  }
});

test('cancelarPorDuena: estados finales o inicio ya llegado → no_cancelable', async () => {
  const { cancelarPorDuena } = await import('../src/dominio/cita.mjs');
  const antes = new Date('2026-11-25T19:00:00Z');
  for (const estado of ['cancelada_duena', 'sin_confirmar', 'confirmada_cerrada', 'cancelada_clienta_cerrada']) {
    assert.deepEqual(cancelarPorDuena({ cita: { ...datos, estado }, ahora: antes }), { ok: false, motivo: 'no_cancelable' }, estado);
  }
  const cita = { ...datos, estado: 'guardada' };
  assert.equal(cancelarPorDuena({ cita, ahora: new Date('2026-11-25T20:00:00Z') }).motivo, 'no_cancelable');
  assert.equal(cancelarPorDuena({ cita, ahora: new Date('2026-11-25T20:01:00Z') }).motivo, 'no_cancelable');
});
