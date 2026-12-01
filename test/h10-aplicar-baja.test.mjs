import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearAplicarBaja } from '../src/respuestas/aplicar-baja.mjs';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';

function armar({ envioFalla = false } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const lineas = [];
  const log = Object.fromEntries(['info', 'warn', 'error'].map((n) => [n, (evento, datos) => lineas.push({ nivel: n, evento, ...datos })]));
  const metricas = [];
  const enviados = [];
  const canal = {
    async enviarTexto(m) {
      if (envioFalla) return { ok: false, error: { tipo: 'transitorio' } };
      enviados.push(m);
      return { ok: true, valor: { mensaje_id: 'emu.x', aceptado_en: 'T' } };
    },
  };
  const aplicarBaja = crearAplicarBaja({ repo, canal, log, metricas: { publicar: (n, v) => metricas.push([n, v]) }, reloj: () => new Date('2026-12-01T15:00:00Z') });
  return { tabla, repo, lineas, metricas, enviados, aplicarBaja };
}
const mensaje = { mensaje_id: 'emu.1', telefono_remitente: '+573000000180', texto: 'stop' };

test('aplicarBaja: con el almacén caído no envía R-20, publica FallosGuardado y pide reintento', async () => {
  const a = armar();
  a.tabla.fallar = true;
  const r = await a.aplicarBaja({ mensaje, telefono_seudonimo: 's1' });
  assert.equal(r.ok, false);
  assert.equal(a.enviados.length, 0);
  assert.deepEqual(a.metricas, [['FallosGuardado', 1]]);
  assert.equal(a.lineas.find((l) => l.evento === 'fallo_almacen').nivel, 'error');
});

test('aplicarBaja: si falla el envío de R-20 la baja queda hecha y no se reintenta', async () => {
  const a = armar({ envioFalla: true });
  const r = await a.aplicarBaja({ mensaje, telefono_seudonimo: 's1' });
  assert.deepEqual(r, { ok: true, valor: { resultado: 'dada_de_baja', r20_enviado: false } });
  assert.equal((await a.repo.buscarContactoClienta('s1')).valor.condicion, 'dada_de_baja');
  assert.equal(a.lineas.find((l) => l.evento === 'fallo_envio_r20').nivel, 'error');
});

test('aplicarBaja: R-20 va al remitente con tipo mensaje_baja y sin salón', async () => {
  const a = armar();
  await a.aplicarBaja({ mensaje, telefono_seudonimo: 's1' });
  const [m] = a.enviados;
  assert.equal(m.destino, '+573000000180');
  assert.equal(m.codigo, 'R-20');
  assert.deepEqual(m.referencia, { salon_id: null, cita_id: null, tipo_mensaje: 'mensaje_baja' });
});
