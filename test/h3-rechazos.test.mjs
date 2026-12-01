import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearHandler } from '../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { diaTexto } from '../src/interprete/fecha-hora.mjs';
import { CLAVE, postMensaje, getEnviados, getSalon, cuerpo } from './apoyo/eventos-api.mjs';

const DUENA = '+573000000001';
const ENV = { CLAVE_CANAL_EMULADO: CLAVE, METRICAS_ESPACIO: 'TurnoFacil/Prueba' };
const R02_SERVICIO = 'No pude guardar la cita: falta el servicio. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm';
const R03 = 'No pude guardar la cita: el teléfono debe tener 10 dígitos y empezar por 3. Ejemplo: 3001234567';

function armarH3({ reloj } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const handler = crearHandler({ repo, almacen, env: ENV, salida: (l) => lineas.push(l), reloj });
  return { handler, repo, lineas };
}

async function escribir(handler, texto) {
  const r = await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto }));
  assert.equal(r.statusCode, 202);
}
const salonId = async (handler) => cuerpo(await handler(getSalon())).salon_id;
const enviados = async (handler) => cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes;
const citas = async (repo, id) => (await repo.listarCitas(id)).valor;

async function unRechazo(texto, opciones) {
  const ctx = armarH3(opciones);
  const id = await salonId(ctx.handler);
  await escribir(ctx.handler, texto);
  const ms = await enviados(ctx.handler);
  assert.equal(ms.length, 1);
  assert.equal((await citas(ctx.repo, id)).length, 0);
  return { ...ctx, id, m: ms[0], objetos: ctx.lineas.map((l) => JSON.parse(l)) };
}

test('AC-1: falta el servicio → R-02 exacto y no se guarda nada', async () => {
  const { m, objetos, id } = await unRechazo('Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm');
  assert.equal(m.codigo, 'R-02');
  assert.equal(m.texto, R02_SERVICIO);
  const rechazo = objetos.find((l) => l.evento === 'RegistroRechazado');
  assert.equal(rechazo.motivo, 'dato_faltante');
  assert.equal(rechazo.dato_faltante, 'servicio');
  assert.equal(rechazo.salon_id, id);
  assert.equal(rechazo.resultado, 'rechazado:dato_faltante');
  const emf = objetos.filter((l) => 'RegistrosRechazados' in l);
  assert.equal(emf.length, 1);
  assert.equal(emf[0].RegistrosRechazados, 1);
  assert.deepEqual(emf[0]._aws.CloudWatchMetrics, [{ Namespace: 'TurnoFacil/Prueba', Dimensions: [[]], Metrics: [{ Name: 'RegistrosRechazados', Unit: 'Count' }] }]);
  assert.equal(objetos.some((l) => 'FallosGuardado' in l || l.nivel === 'ERROR'), false);
});

test('AC-2: teléfono 12345 → R-03 exacto', async () => {
  const { m } = await unRechazo('Cita: Laura Gómez, 12345, tinte, 15/03/2105, 3:00 pm');
  assert.equal(m.codigo, 'R-03');
  assert.equal(m.texto, R03);
});

test('AC-3: día y hora que ya pasaron → R-04 con el día y la hora', async () => {
  const { m, objetos } = await unRechazo('Cita: Laura Gómez, 3000000101, tinte, 10/01/2020, 3:00 pm');
  assert.equal(m.codigo, 'R-04');
  assert.equal(m.texto, 'No pude guardar la cita: vie 10/01 a las 3:00 p. m. ya pasó. Revisa el día y la hora.');
  assert.equal(objetos.find((l) => l.evento === 'RegistroRechazado').motivo, 'fecha_pasada');
});

test('AC-4: cita repetida → R-05, una sola cita y un solo CitaRegistrada', async () => {
  const { handler, repo } = armarH3();
  const id = await salonId(handler);
  const texto = 'Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 4:00 pm';
  await escribir(handler, texto);
  await escribir(handler, texto);
  const ms = await enviados(handler);
  assert.deepEqual(ms.map((m) => m.codigo).sort(), ['R-01', 'R-05']);
  const r05 = ms.find((m) => m.codigo === 'R-05');
  assert.equal(r05.texto, `Esa cita ya estaba guardada para ${diaTexto('2105-03-16')} a las 4:00 p. m. No hice cambios.`);
  assert.equal((await citas(repo, id)).length, 1);
  assert.equal((await repo.listarEventos(id)).valor.filter((e) => e.tipo === 'CitaRegistrada').length, 1);
});

test('VT (solo automatizado): una hora de hoy que ya pasó → R-04; una que no ha pasado → R-01', async () => {
  const reloj = () => new Date('2026-12-01T16:00:00-05:00');
  const { handler, repo } = armarH3({ reloj });
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Laura, 3001234567, tinte, hoy, 3:00 pm');
  await escribir(handler, 'Cita: Laura, 3001234567, tinte, hoy, 4:30 pm');
  const ms = await enviados(handler);
  const r04 = ms.find((m) => m.codigo === 'R-04');
  assert.equal(r04.texto, 'No pude guardar la cita: mar 01/12 a las 3:00 p. m. ya pasó. Revisa el día y la hora.');
  assert.ok(ms.some((m) => m.codigo === 'R-01'));
  assert.equal((await citas(repo, id)).length, 1);
});

test('VT: orden de las validaciones', async () => {
  assert.equal((await unRechazo('Cita: Laura, 12345, 15/03/2105, 3:00 pm')).m.texto, R02_SERVICIO);
  assert.equal((await unRechazo('Cita: Laura, 12345, tinte, 10/01/2020, 3:00 pm')).m.codigo, 'R-03');

  const { handler, repo } = armarH3();
  const id = await salonId(handler);
  const pasada = 'Cita: Laura, 3001234567, tinte, 10/01/2020, 3:00 pm';
  await escribir(handler, pasada);
  await escribir(handler, pasada);
  assert.deepEqual((await enviados(handler)).map((m) => m.codigo), ['R-04', 'R-04']);
  assert.equal((await citas(repo, id)).length, 0);
});

test('VT: día u hora no entendidos → R-02 con ese dato', async () => {
  assert.equal((await unRechazo('Cita: Laura Gómez, 3000000101, tinte, 31/02/2105, 3:00 pm')).m.texto,
    'No pude guardar la cita: falta el día. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm');
  assert.equal((await unRechazo('Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 25:00')).m.texto,
    'No pude guardar la cita: falta la hora. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm');
});

test('idempotencia: el mismo mensaje de AC-1 procesado dos veces da una sola respuesta R-02', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true });
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const mensaje = { mensaje_id: 'emu.h3-idem', telefono_remitente: DUENA, recibido_en: new Date().toISOString(), texto: 'Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm' };
  const a = await procesador.procesar(mensaje);
  const b = await procesador.procesar(mensaje);
  assert.equal(a.valor.resultado, 'rechazado:dato_faltante');
  assert.equal(b.valor.resultado, 'ya_procesado');
  const lista = (await almacen.listarEnvios({ destino: DUENA, limite: 20 })).valor;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].codigo, 'R-02');
});
