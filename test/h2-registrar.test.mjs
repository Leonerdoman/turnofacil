import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearHandler } from '../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { CLAVE, postMensaje, getEnviados, getSalon, cuerpo } from './apoyo/eventos-api.mjs';

const DUENA = '+573000000001';
const ENV = { CLAVE_CANAL_EMULADO: CLAVE, METRICAS_ESPACIO: 'TurnoFacil/Prueba' };

function armarH2({ reloj, repoCambios = {} } = {}) {
  const tabla = crearTablaMemoria();
  const base = crearRepositorioMemoria(tabla);
  const repo = { ...base, ...repoCambios };
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const handler = crearHandler({ repo, almacen, env: ENV, salida: (l) => lineas.push(l), reloj });
  return { handler, repo: base, lineas };
}

async function escribir(handler, texto) {
  const r = await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto }));
  assert.equal(r.statusCode, 202);
  return r;
}

async function salonId(handler) {
  return cuerpo(await handler(getSalon())).salon_id;
}

async function enviados(handler) {
  return cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes;
}

test('AC-1: la cita queda guardada y la dueña recibe R-01 en menos de 10 s', async () => {
  const { handler, repo, lineas } = armarH2();
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 3:00 pm');
  const [m] = await enviados(handler);
  assert.equal(m.codigo, 'R-01');
  assert.equal(m.texto, 'Listo ✅ Cita guardada: Laura Gómez · tinte · dom 15/03 · 3:00 p. m. Le enviaremos los recordatorios.');
  const [cita] = (await repo.listarCitas(id)).valor;
  assert.equal(cita.estado, 'guardada');
  assert.equal(cita.telefono, '+573000000101');
  assert.equal(cita.inicio, '2105-03-15T15:00:00-05:00');
  assert.equal(cita.nombre_clienta, 'Laura Gómez');
  assert.equal(m.cita_id, cita.cita_id);
  const eventos = (await repo.listarEventos(id)).valor.filter((e) => e.tipo === 'CitaRegistrada');
  assert.equal(eventos.length, 1);
  assert.deepEqual(eventos[0].datos, { inicio: cita.inicio, clienta_dada_de_baja: false, recordatorios_programados: ['dia_antes', 'dos_horas_antes'] });
  const latencia = lineas.map((l) => JSON.parse(l)).find((l) => 'LatenciaRespuestaDueña' in l);
  assert.ok(latencia.LatenciaRespuestaDueña < 10000);
});

test('AC-2: variaciones de escritura', async () => {
  const { handler, repo } = armarH2();
  const id = await salonId(handler);
  await escribir(handler, 'CITA - Ana Ruiz, +57 300 000 0102, corte, 20/06/2105, 15:30');
  const [m] = await enviados(handler);
  assert.equal(m.texto, 'Listo ✅ Cita guardada: Ana Ruiz · corte · sáb 20/06 · 3:30 p. m. Le enviaremos los recordatorios.');
  assert.equal((await repo.listarCitas(id)).valor[0].telefono, '+573000000102');
});

test('AC-3: un dato por renglón', async () => {
  const { handler } = armarH2();
  await escribir(handler, 'Cita:\nMaría Pérez\n3000000103\nmanicure\n21/06/2105\n11:00 am');
  const [m] = await enviados(handler);
  assert.equal(m.texto, 'Listo ✅ Cita guardada: María Pérez · manicure · dom 21/06 · 11:00 a. m. Le enviaremos los recordatorios.');
});

test('VT: las tres formas del teléfono se guardan como +573001234567', async () => {
  const { handler, repo } = armarH2();
  const id = await salonId(handler);
  for (const [t, h] of [['3001234567', '3pm'], ['+573001234567', '4pm'], ['573001234567', '5pm']]) {
    await escribir(handler, `Cita: Laura, ${t}, tinte, 15/03/2105, ${h}`);
  }
  const citas = (await repo.listarCitas(id)).valor;
  assert.equal(citas.length, 3);
  for (const c of citas) assert.equal(c.telefono, '+573001234567');
});

test('VT (solo automatizado): dd/mm sin año pasa al año siguiente dentro de 60 días', async () => {
  const reloj = () => new Date('2026-12-20T15:00:00Z');
  const { handler, repo } = armarH2({ reloj });
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Laura, 3001234567, tinte, 05/01, 3:00 pm');
  assert.equal((await repo.listarCitas(id)).valor[0].inicio, '2027-01-05T15:00:00-05:00');
  await escribir(handler, 'Cita: Laura, 3001234567, tinte, 05/03, 3:00 pm');
  assert.equal((await repo.listarCitas(id)).valor.length, 1);
  const ms = await enviados(handler);
  assert.deepEqual(ms.map((m) => m.codigo).sort(), ['R-01', 'R-04']);
});

test('VT (solo automatizado): error al guardar → R-07, registro ERROR y FallosGuardado', async () => {
  const { handler, repo, lineas } = armarH2({ repoCambios: { guardarCita: async () => ({ ok: false, error: { codigo: 'error_almacen' } }) } });
  const id = await salonId(handler);
  const r = await escribir(handler, 'Cita: Laura, 3001234567, tinte, 15/03/2105, 3pm');
  assert.equal(r.statusCode, 202);
  const [m] = await enviados(handler);
  assert.equal(m.codigo, 'R-07');
  assert.equal(m.texto, 'No pude guardar el cambio por un problema nuestro. Por favor repite el mensaje.');
  assert.equal((await repo.listarCitas(id)).valor.length, 0);
  const objetos = lineas.map((l) => JSON.parse(l));
  const errores = objetos.filter((l) => l.evento === 'fallo_guardado');
  assert.equal(errores.length, 1);
  assert.equal(errores[0].nivel, 'ERROR');
  assert.equal(errores[0].operacion, 'registrar');
  const emf = objetos.filter((l) => 'FallosGuardado' in l);
  assert.equal(emf.length, 1);
  assert.equal(emf[0].FallosGuardado, 1);
  assert.deepEqual(emf[0]._aws.CloudWatchMetrics, [{ Namespace: 'TurnoFacil/Prueba', Dimensions: [[]], Metrics: [{ Name: 'FallosGuardado', Unit: 'None' }] }]);
});

test('cita repetida: no se guarda otra y la dueña recibe R-05', async () => {
  const { handler, repo } = armarH2();
  const id = await salonId(handler);
  const texto = 'CITA - Ana Ruiz, +57 300 000 0102, corte, 20/06/2105, 15:30';
  await escribir(handler, texto);
  await escribir(handler, texto);
  assert.equal((await repo.listarCitas(id)).valor.length, 1);
  const r05 = (await enviados(handler)).find((m) => m.codigo === 'R-05');
  assert.equal(r05.texto, 'Esa cita ya estaba guardada para sáb 20/06 a las 3:30 p. m. No hice cambios.');
  assert.equal(r05.cita_id, null);
});

test('rechazos (H3): no se guarda nada y cada motivo tiene su respuesta; la hora ambigua pregunta con R-13 (H4)', async () => {
  const { handler, repo } = armarH2();
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Laura, 3001234567, tinte, 15/03/2105, 3pm');
  for (const t of ['Cita: Laura, 3001234567, 15/03/2105, 3pm', 'Cita: Laura, 12345, tinte, 15/03/2105, 3pm',
    'Cita: Laura, 3001234567, tinte, 10/01/2020, 3pm', 'Cita: Laura, 3001234567, tinte, 15/03/2105, 3pm',
    'Cita: Laura, 3001234567, tinte, 15/03/2105, 8']) {
    await escribir(handler, t);
  }
  assert.equal((await repo.listarCitas(id)).valor.length, 1);
  const codigos = (await enviados(handler)).map((m) => m.codigo);
  assert.deepEqual([...codigos].sort(), ['R-01', 'R-02', 'R-03', 'R-04', 'R-05', 'R-13']);
  assert.equal(codigos.filter((c) => c === 'R-05').length, 1);
  assert.equal(codigos.filter((c) => c === 'R-01').length, 1);
});

test('idempotencia: el mismo mensaje procesado dos veces da una cita, un evento y una respuesta', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const { salon } = (await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true })).valor;
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const mensaje = { version: 1, mensaje_id: 'emu.X1', telefono_remitente: DUENA, recibido_en: '2026-11-25T10:00:00.000-05:00', texto: 'Cita: Laura, 3001234567, tinte, 15/03/2105, 3pm', responde_a: null };
  const a = await procesador.procesar(mensaje);
  const b = await procesador.procesar(mensaje);
  assert.equal(a.valor.resultado, 'guardada');
  assert.equal(b.valor.resultado, 'ya_procesado');
  assert.equal((await repo.listarCitas(salon.salon_id)).valor.length, 1);
  assert.equal((await repo.listarEventos(salon.salon_id)).valor.filter((e) => e.tipo === 'CitaRegistrada').length, 1);
  assert.equal((await almacen.listarEnvios({ destino: DUENA, limite: 20 })).valor.length, 1);
});
