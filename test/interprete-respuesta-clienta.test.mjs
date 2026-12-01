import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificarRespuesta, PALABRAS } from '../src/interprete/respuesta-clienta.mjs';

const clase = (t) => clasificarRespuesta(t).clasificacion;

test('cada palabra de las listas, con mayúsculas, tildes y signos', () => {
  for (const [c, palabras] of Object.entries(PALABRAS)) {
    for (const p of palabras) {
      assert.equal(clase(p), c, p);
      assert.equal(clase(`¡${p.toUpperCase()}!!`), c, p);
    }
  }
  assert.equal(clase('Sí'), 'confirma');
  assert.equal(clase('No más'), 'baja');
});

test('variantes de confirmar', () => {
  for (const t of ['👍', '👍🏽', 'SI!!', 'Sí, gracias', 'Confirmo', 'Listo.', 'ok']) assert.equal(clase(t), 'confirma', t);
});

test('variantes de cancelar', () => {
  for (const t of ['no puedo', 'No puedo ir', 'CANCELO', 'cancelar porfa']) assert.equal(clase(t), 'cancela', t);
});

test('baja va antes que cancelar', () => {
  assert.equal(clase('no más!!'), 'baja');
  assert.equal(clase('STOP 🙏'), 'baja');
});

test('lo demás no se entiende', () => {
  for (const t of ['baja', 'para', 'sinceramente', 'okey', '', 'a qué hora era?', 'Cita: Laura']) assert.equal(clase(t), 'no_entendida', t);
  assert.deepEqual(clasificarRespuesta(null), { clasificacion: 'no_entendida', tipo_contenido: 'otro' });
  assert.deepEqual(clasificarRespuesta('hola'), { clasificacion: 'no_entendida', tipo_contenido: 'texto' });
});
