import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarVista, CONFIRMADAS, SIN_CONFIRMAR } from '../src/dominio/vista.mjs';

const cita = (estado, hora) => ({ cita_id: `${estado}-${hora}`, estado, inicio: `2105-03-27T${hora}:00-05:00` });

test('RB-10: cada estado va a su lista y cancelada_duena a ninguna', () => {
  const esperado = {
    confirmada: 'confirmadas', confirmada_cerrada: 'confirmadas',
    guardada: 'sin_confirmar', sin_confirmar: 'sin_confirmar', cancelada_clienta: 'sin_confirmar', cancelada_clienta_cerrada: 'sin_confirmar',
    cancelada_duena: null,
  };
  for (const [estado, lista] of Object.entries(esperado)) {
    const v = armarVista([cita(estado, '10:00')]);
    assert.equal(v.confirmadas.length, lista === 'confirmadas' ? 1 : 0, estado);
    assert.equal(v.sin_confirmar.length, lista === 'sin_confirmar' ? 1 : 0, estado);
  }
  assert.deepEqual(CONFIRMADAS, ['confirmada', 'confirmada_cerrada']);
  assert.deepEqual(SIN_CONFIRMAR, ['guardada', 'sin_confirmar', 'cancelada_clienta', 'cancelada_clienta_cerrada']);
});

test('ordena por hora de inicio y tolera la lista vacía', () => {
  const v = armarVista([cita('confirmada', '09:00'), cita('guardada', '16:00'), cita('confirmada_cerrada', '08:00'), cita('sin_confirmar', '10:00')]);
  assert.deepEqual(v.confirmadas.map((c) => c.inicio.slice(11, 16)), ['08:00', '09:00']);
  assert.deepEqual(v.sin_confirmar.map((c) => c.inicio.slice(11, 16)), ['10:00', '16:00']);
  assert.deepEqual(armarVista([]), { confirmadas: [], sin_confirmar: [] });
});
