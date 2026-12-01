import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { crearMetricas } from '../src/comun/metricas.mjs';
import { armarRespuesta, respuestaDeRechazo } from '../src/procesador/respuestas.mjs';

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
    version: 1, mensaje_id: `emu.H3S${++n}`, telefono_remitente: telefono, recibido_en: new Date().toISOString(), texto, responde_a: null,
  });
  const enviados = async (destino) => (await almacen.listarEnvios({ destino, limite: 50 })).valor;
  return { repo, lineas, salonA, salonB, escribir, enviados };
}

test('registros y métricas de los rechazos sin datos personales; con salon_id, motivo y dato_faltante', async () => {
  const { lineas, salonA, escribir } = await armar();
  await escribir(A, 'Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm');
  await escribir(A, 'Cita: Laura Gómez, 12345, tinte, 15/03/2105, 3:00 pm');
  await escribir(A, 'Cita: Laura Gómez, 3000000101, tinte, 10/01/2020, 3:00 pm');
  await escribir(A, 'Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 4:00 pm');
  await escribir(A, 'Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 4:00 pm');
  const todo = lineas.join('\n');
  for (const prohibido of ['Laura', 'Ana', 'tinte', 'corte', '3000000101', '+573000000101', '12345']) assert.ok(!todo.includes(prohibido), prohibido);
  const rechazos = lineas.map((l) => JSON.parse(l)).filter((l) => l.evento === 'RegistroRechazado');
  assert.deepEqual(rechazos.map((r) => r.motivo), ['dato_faltante', 'telefono_invalido', 'fecha_pasada', 'duplicada']);
  for (const r of rechazos) assert.equal(r.salon_id, salonA.salon_id);
  assert.equal(rechazos[0].dato_faltante, 'servicio');
  assert.equal(rechazos[1].dato_faltante, undefined);
});

test('sin eco del texto: un nombre raro en un registro incompleto recibe R-02 exacto', async () => {
  const { escribir, enviados } = await armar();
  await escribir(A, 'Cita: <script>alert(1)</script> 💇‍♀️, 3000000101, 15/03/2105, 3:00 pm');
  const [m] = await enviados(A);
  assert.equal(m.codigo, 'R-02');
  assert.equal(m.texto, 'No pude guardar la cita: falta el servicio. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm');
});

test('la cita repetida se busca solo dentro del salón', async () => {
  const { escribir, enviados } = await armar();
  const cita = 'Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 4:00 pm';
  await escribir(A, cita);
  await escribir(B, cita);
  assert.deepEqual((await enviados(B)).map((m) => m.codigo), ['R-01']);
});

test('solo la dueña recibe rechazos: un desconocido o una clienta no reciben respuesta', async () => {
  const { escribir, enviados } = await armar();
  for (const tel of ['+573000000901', '+573000000101']) {
    const r = await escribir(tel, 'Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm');
    assert.equal(r.valor.clasificacion, 'desconocido');
    assert.equal((await enviados(tel)).length, 0);
  }
  assert.equal((await enviados(A)).length, 0);
});

test('entrada de 4.096 caracteres con forma de registro: se rechaza rápido y no se guarda nada', async () => {
  const { repo, salonA, escribir } = await armar();
  const texto = `Cita: Laura, 3000000101, ${'1,a,'.repeat(1100)}`.slice(0, 4096);
  const t0 = performance.now();
  const r = await escribir(A, texto);
  assert.ok(performance.now() - t0 < 100);
  assert.match(r.valor.resultado, /^rechazado:/);
  assert.equal((await repo.listarCitas(salonA.salon_id)).valor.length, 0);
});

test('respuestaDeRechazo: código por motivo, nombres fijos de dato y sin detalle interno', () => {
  const codigos = Object.fromEntries(['dato_faltante', 'telefono_invalido', 'fecha_pasada', 'duplicada', 'hora_ambigua', 'otro']
    .map((m) => [m, respuestaDeRechazo(m, { dato_faltante: 'servicio', dia_texto: 'vie 10/01', hora_texto: '3:00 p. m.' }).codigo]));
  assert.deepEqual(codigos, { dato_faltante: 'R-02', telefono_invalido: 'R-03', fecha_pasada: 'R-04', duplicada: 'R-05', hora_ambigua: 'R-06', otro: 'R-06' });
  const nombres = { clienta: 'el nombre de la clienta', telefono: 'el teléfono', servicio: 'el servicio', dia: 'el día', hora: 'la hora' };
  for (const [dato, nombre] of Object.entries(nombres)) {
    const { codigo, variables } = respuestaDeRechazo('dato_faltante', { dato_faltante: dato });
    assert.equal(armarRespuesta(codigo, variables), `No pude guardar la cita: falta ${nombre}. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm`);
  }
  const r04 = respuestaDeRechazo('fecha_pasada', { dia_texto: 'vie 10/01', hora_texto: '3:00 p. m.' });
  assert.equal(armarRespuesta(r04.codigo, r04.variables), 'No pude guardar la cita: vie 10/01 a las 3:00 p. m. ya pasó. Revisa el día y la hora.');
  for (const m of ['telefono_invalido', 'fecha_pasada']) {
    const { codigo, variables } = respuestaDeRechazo(m, { dia_texto: 'vie 10/01', hora_texto: '3:00 p. m.' });
    assert.ok(!/rechazo:|error|undefined/.test(armarRespuesta(codigo, variables)));
  }
});
