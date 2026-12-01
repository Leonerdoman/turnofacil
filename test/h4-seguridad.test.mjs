import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { crearMetricas } from '../src/comun/metricas.mjs';

const A = '+573000000001';
const B = '+573000000002';
const CLIENTA = '+573000000101';
const DESCONOCIDO = '+573009999999';
const LAURA = 'Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 8';
const R13_8 = '¿A las 8 de la mañana o de la noche? Responde mañana o noche y guardo la cita.';
let n = 0;

async function armar({ ahora } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const salida = (l) => lineas.push(l);
  const reloj = ahora ? () => new Date(ahora.ms) : undefined;
  const salonA = (await repo.altaSalonSiNoExiste({ numero_duena: A, nombre_salon: 'Salón A', envio_activo: true })).valor.salon;
  const salonB = (await repo.altaSalonSiNoExiste({ numero_duena: B, nombre_salon: 'Salón B', envio_activo: true })).valor.salon;
  const procesador = crearProcesador({
    repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida }), reloj,
    metricas: crearMetricas({ espacio: 'TurnoFacil/Prueba', salida }),
  });
  const escribir = (telefono, texto) => procesador.procesar({
    version: 1, mensaje_id: `emu.H4S${++n}`, telefono_remitente: telefono, recibido_en: new Date().toISOString(), texto, responde_a: null,
  });
  const enviados = (destino) => [...tabla.items.values()].filter((i) => i.pk === `EMU#${destino}`);
  const aclaracion = (salon) => tabla.items.get(`SALON#${salon.salon_id}\u0000ACLARACION`);
  const citas = async (salon) => (await repo.listarCitas(salon.salon_id)).valor;
  return { tabla, lineas, salonA, salonB, escribir, enviados, aclaracion, citas };
}

test('registros y métricas de la aclaración sin datos personales; con salon_id, hora_ambigua y respuesta', async () => {
  const { lineas, salonA, escribir } = await armar();
  await escribir(A, LAURA);
  await escribir(A, 'noche');
  const todo = lineas.join('\n');
  for (const dato of ['Laura', 'tinte', '3000000101', '+573000000101']) assert.ok(!todo.includes(dato), dato);
  const objetos = lineas.map((l) => JSON.parse(l));
  const pedida = objetos.find((l) => l.evento === 'AclaracionPedida');
  assert.equal(pedida.salon_id, salonA.salon_id);
  assert.equal(pedida.hora_ambigua, 8);
  assert.equal(objetos.find((l) => l.evento === 'AclaracionResuelta').respuesta, 'noche');
});

test('aislada por salón: la dueña B responde "noche" y no se usa la aclaración de A', async () => {
  const { salonA, salonB, escribir, enviados, citas } = await armar();
  await escribir(A, LAURA);
  const r = await escribir(B, 'noche');
  assert.equal(r.valor.resultado, 'no_entendido');
  assert.equal(enviados(B).at(-1).codigo, 'R-06');
  assert.equal((await citas(salonA)).length, 0);
  assert.equal((await citas(salonB)).length, 0);
});

test('solo la dueña la resuelve: clienta y desconocido no reciben respuesta ni guardan cita', async () => {
  const { salonA, escribir, enviados, citas } = await armar();
  await escribir(A, LAURA);
  for (const t of [CLIENTA, DESCONOCIDO]) {
    assert.equal((await escribir(t, 'noche')).valor.resultado, 'sin_efecto');
    assert.equal(enviados(t).length, 0);
  }
  assert.equal((await citas(salonA)).length, 0);
  await escribir(A, 'noche');
  assert.equal(enviados(A).at(-1).codigo, 'R-01');
  assert.equal((await citas(salonA)).length, 1);
});

for (const [caso, preparar] of [
  ['resolver', async ({ escribir }) => escribir(A, 'noche')],
  ['comando nuevo', async ({ escribir }) => escribir(A, 'Vista 15/03/2105')],
  ['vencer', async ({ escribir, ahora }) => { ahora.ms += 31 * 60 * 1000; await escribir(A, 'hola'); }],
]) {
  test(`vaciada al cerrarse · ${caso}: el ítem no guarda datos personales`, async () => {
    const ahora = { ms: Date.parse('2026-12-01T10:00:00-05:00') };
    const ctx = await armar({ ahora });
    await ctx.escribir(A, LAURA);
    assert.equal(ctx.aclaracion(ctx.salonA).nombre_clienta, 'Laura Gómez');
    await preparar({ ...ctx, ahora });
    const item = ctx.aclaracion(ctx.salonA);
    assert.equal(item.estado, 'cerrada');
    for (const k of ['nombre_clienta', 'telefono', 'servicio', 'fecha']) assert.equal(k in item, false, k);
  });
}

test('sin eco del texto: <script> o emojis durante la aclaración → exactamente R-13', async () => {
  const { escribir, enviados } = await armar();
  await escribir(A, LAURA);
  for (const t of ['<script>alert(1)</script>', '🙂🙂🙂']) {
    await escribir(A, t);
    assert.equal(enviados(A).at(-1).texto, R13_8);
  }
});

test('entrada larga: 4.096 caracteres durante la aclaración → R-13 en menos de 100 ms', async () => {
  const { escribir, enviados } = await armar();
  await escribir(A, LAURA);
  const t0 = performance.now();
  const r = await escribir(A, 'n'.repeat(4096));
  assert.ok(performance.now() - t0 < 100);
  assert.equal(r.valor.resultado, 'pendiente_aclaracion');
  assert.equal(enviados(A).at(-1).texto, R13_8);
});
