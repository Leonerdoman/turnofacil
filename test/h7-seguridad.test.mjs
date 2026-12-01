import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { armarH6, DUENA } from './apoyo/h6.mjs';

// Seguridad de la vista (security-design § 2, § 4.2, § 6.2, § 6.3).
const DUENA_B = '+573000000002';

function dosSalones() {
  const tabla = crearTablaMemoria();
  const base = crearRepositorioMemoria(tabla);
  const llamadas = [];
  const repo = { ...base, listarCitasDelDia: (a) => { llamadas.push(a); return base.listarCitasDelDia(a); } };
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: (l) => lineas.push(l) }) });
  let n = 0;
  const escribir = (tel, texto) => procesador.procesar({ version: 1, mensaje_id: `emu.S7${++n}`, telefono_remitente: tel, recibido_en: new Date().toISOString(), texto, responde_a: null });
  const ultimo = async (tel) => (await almacen.listarEnvios({ destino: tel, limite: 50 })).valor[0];
  const alta = async (numero_duena, nombre_salon) => (await base.altaSalonSiNoExiste({ numero_duena, nombre_salon, envio_activo: true })).valor.salon.salon_id;
  return { base, almacen, llamadas, lineas, escribir, ultimo, alta };
}

test('aislamiento entre salones (obligatoria): cada dueña ve solo las citas de su salón', async () => {
  const s = dosSalones();
  const a = await s.alta(DUENA, 'A');
  const b = await s.alta(DUENA_B, 'B');
  await s.escribir(DUENA, 'Cita: Lucía Mora, 3000000150, corte, 28/03/2105, 3:00 pm');
  await s.escribir(DUENA_B, 'Vista 28/03/2105');
  assert.equal((await s.ultimo(DUENA_B)).codigo, 'R-11');
  await s.escribir(DUENA_B, 'Cita: Rosa Vélez, 3000000151, tinte, 28/03/2105, 4:00 pm');
  await s.escribir(DUENA, 'Vista 28/03/2105');
  await s.escribir(DUENA_B, 'Vista 28/03/2105');
  const va = (await s.ultimo(DUENA)).texto;
  const vb = (await s.ultimo(DUENA_B)).texto;
  assert.ok(va.includes('Lucía Mora') && !va.includes('Rosa Vélez'));
  assert.ok(vb.includes('Rosa Vélez') && !vb.includes('Lucía Mora'));
  assert.deepEqual(s.llamadas.map((l) => l.salon_id), [b, a, b]);
  const eventosB = (await s.base.listarEventos(b)).valor.filter((e) => e.tipo === 'VistaEntregada');
  assert.equal(eventosB.length, 2);
});

test('el intérprete no lee números ni salones: "Vista +573000000002" es un día no entendido', async () => {
  const s = dosSalones();
  await s.alta(DUENA, 'A');
  await s.alta(DUENA_B, 'B');
  await s.escribir(DUENA, 'Vista +573000000002');
  assert.equal((await s.ultimo(DUENA)).codigo, 'R-12');
  assert.deepEqual(s.llamadas, []);
});

test('clienta y desconocido que piden la vista no reciben nada ni generan VistaEntregada', async () => {
  const h = armarH6();
  await h.escribir('Cita: Laura Gómez, 3000000140, tinte, 24/03/2105, 4:00 pm');
  for (const tel of ['+573000000140', '+573000000904']) {
    await h.escribir('Vista 24/03/2105', tel, tel === '+573000000140' ? 'clienta' : 'desconocido');
    assert.deepEqual(await h.enviados(tel), []);
  }
  assert.deepEqual(await h.eventos('VistaEntregada'), []);
  const avisos = h.registros('comando_de_no_duena');
  assert.equal(avisos.length, 2);
  assert.ok(avisos.every((r) => r.tipo_comando === 'vista'));
  assert.equal((await h.enviados(DUENA)).length, 1);
});

test('registros, métricas y eventos de la vista sin datos personales', async () => {
  const h = armarH6({ ahora: '2026-12-01T16:00:00-05:00' });
  await h.escribir('Cita: Laura Gómez, 3000000140, tinte, 24/03/2105, 4:00 pm');
  await h.escribir('Cita: Ana Ruiz, 3000000141, corte, 24/03/2105, 10:00 am');
  const desde = h.lineas.length;
  await h.escribir('Vista 24/03/2105');
  await h.escribir('Vista');
  await h.escribir('Vista 25/03/2105');
  await h.escribir('Vista el otro jueves por la tarde');
  await h.escribir('Cancelar: Ana Ruiz, 24/03/2105, 10:00 am');
  await h.escribir('Vista 24/03/2105');
  const nuevas = h.lineas.slice(desde);
  for (const l of nuevas) {
    for (const dato of ['Laura', 'Gómez', 'Ana', 'Ruiz', 'tinte', 'corte', '3000000140', 'jueves', 'Vista 24']) assert.ok(!l.includes(dato), `${dato} en ${l}`);
  }
  assert.ok(h.registros('VistaEntregada').every((r) => r.salon_id === h.registros('VistaEntregada')[0].salon_id && r.salon_id));
  for (const e of await h.eventos('VistaEntregada')) {
    assert.deepEqual(Object.keys(e.datos).sort(), ['cantidad_confirmadas', 'cantidad_sin_confirmar', 'dia']);
    assert.ok(!/Laura|Ana|tinte|corte|300000014/.test(JSON.stringify(e)));
  }
});

test('R-07 por falla de lectura no trae detalles internos', async () => {
  const h = armarH6({ repoCambios: () => ({ listarCitasDelDia: async () => ({ ok: false, error: { codigo: 'error_almacen', detalle: 'no se pudo acceder al almacén' } }) }) });
  await h.escribir('Vista 24/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-07');
  assert.ok(!/error_almacen|almacén|DynamoDB/i.test(m.texto));
});

test('entrada larga: "Vista " con 10.000 caracteres responde R-12 sin excepciones', async () => {
  // La ruta del canal emulado rechaza más de 4.096 caracteres: se prueba directo en el Procesador.
  const s = dosSalones();
  await s.alta(DUENA, 'A');
  const r = await s.escribir(DUENA, `Vista ${'x'.repeat(10000)}`);
  assert.equal(r.valor.resultado, 'dia_no_entendido');
  assert.equal((await s.ultimo(DUENA)).codigo, 'R-12');
  assert.deepEqual(s.llamadas, []);
});
