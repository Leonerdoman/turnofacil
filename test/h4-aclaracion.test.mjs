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
const R13_8 = '¿A las 8 de la mañana o de la noche? Responde mañana o noche y guardo la cita.';
const LAURA = 'Cita: Laura Gómez, 3000000101, tinte, 15/03/2105';

function armarH4({ ahora } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const reloj = ahora ? () => new Date(ahora.ms) : undefined;
  const handler = crearHandler({ repo, almacen, env: ENV, salida: (l) => lineas.push(l), reloj });
  tablaActual = tabla;
  return { handler, repo, tabla, lineas };
}

async function escribir(handler, texto) {
  const r = await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto }));
  assert.equal(r.statusCode, 202);
  return cuerpo(r).mensaje_id;
}
const salonId = async (handler) => cuerpo(await handler(getSalon())).salon_id;
// En orden de envío: la tabla en memoria conserva el orden de inserción.
let tablaActual;
const enviados = async () => [...tablaActual.items.values()].filter((i) => i.pk === `EMU#${DUENA}`);
const ultimo = async (handler) => (await enviados(handler)).at(-1);
const citas = async (repo, id) => (await repo.listarCitas(id)).valor;
const eventos = (lineas) => lineas.map((l) => JSON.parse(l));

test('AC-1: hora 8 → R-13 exacto y la cita no queda guardada (Vista → R-11)', async () => {
  const { handler, repo, lineas } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, `${LAURA}, 8`);
  const m = await ultimo(handler);
  assert.equal(m.codigo, 'R-13');
  assert.equal(m.texto, R13_8);
  const [publico] = cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes;
  assert.equal(publico.codigo, 'R-13');
  assert.equal(publico.texto, R13_8);
  assert.equal((await citas(repo, id)).length, 0);
  const pedida = eventos(lineas).find((l) => l.evento === 'AclaracionPedida');
  assert.equal(pedida.hora_ambigua, 8);
  assert.equal(pedida.salon_id, id);
  assert.equal(pedida.resultado, 'pendiente_aclaracion');
  assert.equal(eventos(lineas).some((l) => 'RegistrosRechazados' in l || 'FallosGuardado' in l), false);
  await escribir(handler, 'Vista 15/03/2105');
  assert.equal((await ultimo(handler)).codigo, 'R-11');
});

test('AC-2: "noche" completa el registro con R-01 a las 8:00 p. m. y un CitaRegistrada causado por la respuesta', async () => {
  const { handler, repo, lineas } = armarH4();
  const id = await salonId(handler);
  const origen = await escribir(handler, `${LAURA}, 8`);
  const noche = await escribir(handler, 'noche');
  const m = await ultimo(handler);
  assert.equal(m.codigo, 'R-01');
  assert.equal(m.texto, `Listo ✅ Cita guardada: Laura Gómez · tinte · ${diaTexto('2105-03-15')} · 8:00 p. m. Le enviaremos los recordatorios.`);
  const lista = await citas(repo, id);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].inicio, '2105-03-15T20:00:00-05:00');
  const registradas = (await repo.listarEventos(id)).valor.filter((e) => e.tipo === 'CitaRegistrada');
  assert.equal(registradas.length, 1);
  assert.equal(registradas[0].causado_por, noche);
  const resuelta = eventos(lineas).find((l) => l.evento === 'AclaracionResuelta');
  assert.equal(resuelta.respuesta, 'noche');
  assert.equal(resuelta.mensaje_origen, origen);
  assert.equal(resuelta.correlacion_id, noche);
});

test('AC-3: hora 3 se guarda directo a las 3:00 p. m., sin R-13', async () => {
  const { handler, repo } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 3');
  const ms = await enviados(handler);
  assert.deepEqual(ms.map((m) => m.codigo), ['R-01']);
  assert.match(ms[0].texto, /3:00 p\. m\./);
  assert.equal((await citas(repo, id)).length, 1);
});

for (const [nombre, hora, respuesta, esperado, pregunta] of [
  ['mañana', '7', 'De la Mañana', '7:00 a. m.', '7'],
  ['minutos', '8:30', 'pm', '8:30 p. m.', '8:30'],
  ['hora completa', '9', '21:00', '9:00 p. m.', '9'],
]) {
  test(`aclaración · ${nombre}: ${hora} y "${respuesta}" → ${esperado}`, async () => {
    const { handler, lineas } = armarH4();
    await salonId(handler);
    await escribir(handler, `${LAURA}, ${hora}`);
    assert.equal((await ultimo(handler)).texto, `¿A las ${pregunta} de la mañana o de la noche? Responde mañana o noche y guardo la cita.`);
    await escribir(handler, respuesta);
    const m = await ultimo(handler);
    assert.equal(m.codigo, 'R-01');
    assert.ok(m.texto.includes(`· ${esperado} Le enviaremos`), m.texto);
    if (nombre === 'hora completa') assert.equal(eventos(lineas).find((l) => l.evento === 'AclaracionResuelta').respuesta, 'hora_completa');
  });
}

test('VT (solo automatizado): una respuesta no reconocida repite R-13; después "noche" guarda', async () => {
  const { handler, repo, lineas } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, `${LAURA}, 8`);
  await escribir(handler, 'hola');
  assert.deepEqual((await enviados(handler)).map((m) => m.texto), [R13_8, R13_8]);
  assert.equal(eventos(lineas).filter((l) => l.evento === 'AclaracionRepetida').length, 1);
  assert.equal((await citas(repo, id)).length, 0);
  await escribir(handler, 'noche');
  assert.equal((await ultimo(handler)).codigo, 'R-01');
  assert.equal((await citas(repo, id)).length, 1);
});

test('VT (solo automatizado): un comando nuevo descarta la aclaración', async () => {
  const { handler, repo, lineas } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, `${LAURA}, 8`);
  await escribir(handler, 'Vista 15/03/2105');
  assert.equal((await ultimo(handler)).codigo, 'R-11');
  const descartada = eventos(lineas).find((l) => l.evento === 'AclaracionDescartada');
  assert.equal(descartada.motivo, 'otro_comando');
  await escribir(handler, 'noche');
  assert.equal((await ultimo(handler)).codigo, 'R-06');
  assert.equal((await citas(repo, id)).length, 0);
});

test('un registro nuevo con hora ambigua reemplaza la aclaración anterior', async () => {
  const { handler, repo } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, `${LAURA}, 8`);
  await escribir(handler, 'Cita: Ana Ruiz, 3000000102, corte, 15/03/2105, 9');
  assert.equal((await ultimo(handler)).texto, '¿A las 9 de la mañana o de la noche? Responde mañana o noche y guardo la cita.');
  await escribir(handler, 'noche');
  const lista = await citas(repo, id);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].nombre_clienta, 'Ana Ruiz');
  assert.equal(lista[0].inicio, '2105-03-15T21:00:00-05:00');
});

for (const [desfase, codigo] of [['10:30:01', 'R-06'], ['10:29:59', 'R-01']]) {
  test(`VT (solo automatizado): vence a los 30 minutos · "noche" a las ${desfase} → ${codigo}`, async () => {
    const ahora = { ms: Date.parse('2026-12-01T10:00:00-05:00') };
    const { handler, repo, lineas } = armarH4({ ahora });
    const id = await salonId(handler);
    await escribir(handler, `${LAURA}, 8`);
    ahora.ms = Date.parse(`2026-12-01T${desfase}-05:00`);
    await escribir(handler, 'noche');
    assert.equal((await ultimo(handler)).codigo, codigo);
    assert.equal((await citas(repo, id)).length, codigo === 'R-01' ? 1 : 0);
    if (codigo === 'R-06') assert.equal(eventos(lineas).find((l) => l.evento === 'AclaracionDescartada').motivo, 'vencida');
  });
}

test('después de aclarar: fecha pasada → R-04; cita repetida → R-05', async () => {
  const { handler, repo } = armarH4();
  const id = await salonId(handler);
  await escribir(handler, 'Cita: Laura Gómez, 3000000101, tinte, 10/01/2020, 8');
  assert.equal((await ultimo(handler)).codigo, 'R-13');
  await escribir(handler, 'noche');
  assert.equal((await ultimo(handler)).texto, 'No pude guardar la cita: vie 10/01 a las 8:00 p. m. ya pasó. Revisa el día y la hora.');
  await escribir(handler, `${LAURA}, 8 pm`);
  await escribir(handler, `${LAURA}, 8`);
  assert.equal((await ultimo(handler)).codigo, 'R-13');
  await escribir(handler, 'noche');
  assert.equal((await ultimo(handler)).codigo, 'R-05');
  assert.equal((await citas(repo, id)).length, 1);
});

test('orden de validaciones: hora 8 sin servicio → R-02; con teléfono 12345 → R-03; ninguno pregunta', async () => {
  const { handler } = armarH4();
  await salonId(handler);
  await escribir(handler, 'Cita: Laura Gómez, 3000000101, 15/03/2105, 8');
  await escribir(handler, 'Cita: Laura Gómez, 12345, tinte, 15/03/2105, 8');
  assert.deepEqual((await enviados(handler)).map((m) => m.codigo), ['R-02', 'R-03']);
});

function armarProcesador() {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const publicadas = [];
  const metricas = { publicar: (nombre, valor) => publicadas.push({ nombre, valor }) };
  const reloj = () => new Date('2026-12-01T10:05:00-05:00');
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen, reloj }), log: crearLog({ componente: 'procesador', salida: () => {} }), reloj, metricas });
  return { repo, almacen, procesador, publicadas };
}
const msg = (mensaje_id, texto, recibido_en) => ({ version: 1, mensaje_id, telefono_remitente: DUENA, recibido_en, texto, responde_a: null });

test('idempotencia: el mismo "noche" entregado dos veces → una cita y un R-01', async () => {
  const { repo, almacen, procesador } = armarProcesador();
  const { salon } = (await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true })).valor;
  await procesador.procesar(msg('emu.A', `${LAURA}, 8`, '2026-12-01T10:00:00.000-05:00'));
  const noche = msg('emu.B', 'noche', '2026-12-01T10:04:00.000-05:00');
  assert.equal((await procesador.procesar(noche)).valor.resultado, 'guardada');
  assert.equal((await procesador.procesar(noche)).valor.resultado, 'ya_procesado');
  assert.equal((await repo.listarCitas(salon.salon_id)).valor.length, 1);
  const codigos = (await almacen.listarEnvios({ destino: DUENA, limite: 20 })).valor.map((m) => m.codigo);
  assert.equal(codigos.filter((c) => c === 'R-01').length, 1);
});

test('latencia: R-13 se mide desde el registro y la confirmación desde la respuesta "noche"', async () => {
  const { repo, procesador, publicadas } = armarProcesador();
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true });
  assert.equal((await procesador.procesar(msg('emu.A', `${LAURA}, 8`, '2026-12-01T10:00:00.000-05:00'))).valor.resultado, 'pendiente_aclaracion');
  await procesador.procesar(msg('emu.B', 'noche', '2026-12-01T10:04:00.000-05:00'));
  const latencias = publicadas.filter((p) => p.nombre === 'LatenciaRespuestaDueña').map((p) => p.valor);
  assert.deepEqual(latencias, [5 * 60 * 1000, 60 * 1000]);
});

test('error del almacén al guardar la aclaración → R-07 y FallosGuardado', async () => {
  const tabla = crearTablaMemoria();
  const repo = { ...crearRepositorioMemoria(tabla), guardarAclaracion: async () => ({ ok: false, error: { codigo: 'error_almacen' } }) };
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const handler = crearHandler({ repo, almacen, env: ENV, salida: (l) => lineas.push(l) });
  tablaActual = tabla;
  await salonId(handler);
  await escribir(handler, `${LAURA}, 8`);
  assert.equal((await ultimo(handler)).codigo, 'R-07');
  const objetos = eventos(lineas);
  assert.equal(objetos.find((l) => l.evento === 'fallo_guardado').operacion, 'guardar_aclaracion');
  assert.equal(objetos.filter((l) => 'FallosGuardado' in l).length, 1);
});
