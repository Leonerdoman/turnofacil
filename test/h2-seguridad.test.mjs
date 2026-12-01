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
let n = 0;

async function armar() {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const salida = (l) => lineas.push(l);
  const salonA = (await repo.altaSalonSiNoExiste({ numero_duena: A, nombre_salon: 'Salón A', envio_activo: true })).valor.salon;
  const salonB = (await repo.altaSalonSiNoExiste({ numero_duena: B, nombre_salon: 'Salón B', envio_activo: true })).valor.salon;
  const procesador = crearProcesador({
    repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida }),
    metricas: crearMetricas({ espacio: 'TurnoFacil/Prueba', salida }),
  });
  const escribir = (telefono, texto) => procesador.procesar({
    version: 1, mensaje_id: `emu.S${++n}`, telefono_remitente: telefono, recibido_en: new Date().toISOString(), texto, responde_a: null,
  });
  return { repo, almacen, lineas, salonA, salonB, escribir };
}

const CITA = 'Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 3:00 pm';

test('un número que no es dueña no registra ni recibe respuesta', async () => {
  const { repo, almacen, salonA, salonB, escribir } = await armar();
  const r = await escribir('+573000000901', CITA);
  assert.equal(r.valor.clasificacion, 'desconocido');
  assert.equal((await repo.listarCitas(salonA.salon_id)).valor.length, 0);
  assert.equal((await repo.listarCitas(salonB.salon_id)).valor.length, 0);
  assert.equal((await almacen.listarEnvios({ destino: '+573000000901', limite: 20 })).valor.length, 0);
});

test('aislamiento entre salones: la misma cita en otro salón no es duplicada y el salón sale del remitente', async () => {
  const { repo, salonA, salonB, escribir } = await armar();
  assert.equal((await escribir(A, CITA)).valor.resultado, 'guardada');
  assert.equal((await escribir(B, CITA)).valor.resultado, 'guardada');
  const citasA = (await repo.listarCitas(salonA.salon_id)).valor;
  const citasB = (await repo.listarCitas(salonB.salon_id)).valor;
  assert.equal(citasA.length, 1);
  assert.equal(citasB.length, 1);
  assert.equal(citasB[0].salon_id, salonB.salon_id);
  await escribir(A, `Cita: Laura Gómez, 3000000101, tinte salon_id ${salonB.salon_id} Salón B, 16/03/2105, 3:00 pm`);
  assert.equal((await repo.listarCitas(salonA.salon_id)).valor.length, 2);
  assert.equal((await repo.listarCitas(salonB.salon_id)).valor.length, 1);
});

test('registros y métricas sin datos personales; con salon_id y cita_id', async () => {
  const { lineas, salonA, escribir } = await armar();
  const r = await escribir(A, CITA);
  const todo = lineas.join('\n');
  for (const prohibido of ['Laura', 'tinte', '3000000101', '+573000000101', A]) assert.ok(!todo.includes(prohibido), prohibido);
  assert.ok(todo.includes(salonA.salon_id));
  assert.ok(todo.includes(r.valor.cita_id));
});

test('el evento CitaRegistrada no lleva nombre, servicio ni teléfono', async () => {
  const { repo, salonA, escribir } = await armar();
  await escribir(A, CITA);
  const [evento] = (await repo.listarEventos(salonA.salon_id)).valor.filter((e) => e.tipo === 'CitaRegistrada');
  const texto = JSON.stringify(evento);
  for (const prohibido of ['Laura', 'tinte', '3000000101']) assert.ok(!texto.includes(prohibido), prohibido);
});

test('entrada con caracteres de control o demasiado larga no se guarda', async () => {
  const { repo, salonA, escribir } = await armar();
  await escribir(A, 'Cita: Lau\u0000ra, 3000000101, tinte, 15/03/2105, 3:00 pm');
  await escribir(A, `Cita: Laura, 3000000101, ${'x'.repeat(61)}, 15/03/2105, 3:00 pm`);
  assert.equal((await repo.listarCitas(salonA.salon_id)).valor.length, 0);
});

test('R-07 no incluye el código ni el detalle del error', async () => {
  const { armarRespuesta } = await import('../src/procesador/respuestas.mjs');
  assert.ok(!/error_almacen|almac/i.test(armarRespuesta('R-07')));
});
