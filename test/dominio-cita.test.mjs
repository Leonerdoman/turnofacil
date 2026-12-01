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

// H9 · respuestas de la clienta y cierre
import { aplicarRespuesta, cerrar, motivoSinConfirmar, FINALES } from '../src/dominio/cita.mjs';

const INICIO9 = '2026-12-05T15:00:00-05:00';
const ANTES = '2026-12-04T18:05:00-05:00';
const cita9 = (estado) => ({ cita_id: 'C', inicio: INICIO9, estado, ultima_respuesta_valida: null });

test('H9 · aplicarRespuesta: tabla estado × clasificación', () => {
  const esperado = {
    guardada: { confirma: ['confirmada', 'CitaConfirmada'], cancela: ['cancelada_clienta', 'CitaCanceladaPorLaClienta'] },
    confirmada: { confirma: 'sin_cambio', cancela: ['cancelada_clienta', 'CitaCanceladaPorLaClienta'] },
    cancelada_clienta: { confirma: ['confirmada', 'CitaReconfirmada'], cancela: 'sin_cambio' },
  };
  for (const estado of ['guardada', 'confirmada', 'cancelada_clienta', ...FINALES]) {
    for (const clasificacion of ['confirma', 'cancela', 'no_entendida', 'baja']) {
      const r = aplicarRespuesta({ cita: cita9(estado), clasificacion, recibida_en: ANTES });
      const e = esperado[estado]?.[clasificacion];
      if (FINALES.includes(estado)) assert.deepEqual(r, { aplicada: false, motivo: 'estado_final' });
      else if (!e) assert.deepEqual(r, { aplicada: false, motivo: clasificacion });
      else if (typeof e === 'string') assert.deepEqual(r, { aplicada: false, motivo: e });
      else {
        assert.equal(r.aplicada, true);
        assert.equal(r.cita.estado, e[0]);
        assert.equal(r.evento, e[1]);
        assert.equal(r.estado_anterior, estado);
        assert.deepEqual(r.cita.ultima_respuesta_valida, { clasificacion, recibida_en: ANTES });
      }
    }
  }
});

test('H9 · aplicarRespuesta: desde la hora de inicio no se aplica', () => {
  assert.deepEqual(aplicarRespuesta({ cita: cita9('guardada'), clasificacion: 'confirma', recibida_en: INICIO9 }), { aplicada: false, motivo: 'despues_del_inicio' });
});

test('H9 · cerrar: los 7 estados y antes del inicio', () => {
  const ahora = new Date(INICIO9);
  assert.equal(cerrar({ cita: cita9('guardada'), ahora }).estado_final, 'sin_confirmar');
  assert.equal(cerrar({ cita: cita9('confirmada'), ahora }).estado_final, 'confirmada_cerrada');
  assert.equal(cerrar({ cita: cita9('cancelada_clienta'), ahora }).cita.estado, 'cancelada_clienta_cerrada');
  for (const e of FINALES) assert.deepEqual(cerrar({ cita: cita9(e), ahora }), { ok: false, motivo: 'ya_final' });
  assert.deepEqual(cerrar({ cita: cita9('guardada'), ahora: new Date(Date.parse(INICIO9) - 1000) }), { ok: false, motivo: 'antes_del_inicio' });
});

test('H9 · motivoSinConfirmar', () => {
  assert.equal(motivoSinConfirmar({ recordatorios: [] }), 'sin_respuesta');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'enviado' }] }), 'sin_respuesta');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'no_entregable' }, { estado: 'incumplido' }] }), 'no_entregable');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'omitido_por_baja' }], clienta_dada_de_baja_al_registrar: true }), 'baja');
});

test('H10 · motivoSinConfirmar con la baja completa (OQ-H10-6)', () => {
  assert.equal(motivoSinConfirmar({ recordatorios: [], clienta_dada_de_baja_al_registrar: true }), 'baja');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'omitido_por_baja' }, { estado: 'omitido_por_baja' }] }), 'baja');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'enviado' }, { estado: 'omitido_por_baja' }] }), 'sin_respuesta');
  assert.equal(motivoSinConfirmar({ recordatorios: [{ estado: 'no_entregable' }, { estado: 'no_entregable' }] }), 'no_entregable');
});
