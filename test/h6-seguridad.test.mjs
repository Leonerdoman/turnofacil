import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { armarH6, DUENA } from './apoyo/h6.mjs';

const MARTA = 'Cita: Marta Díaz, 3000000130, uñas, 20/03/2105, 2:00 pm';
const CANCELAR_MARTA = 'Cancelar: Marta Díaz, 20/03/2105, 2:00 pm';

test('aislamiento entre salones: la dueña B no cancela una cita de A aunque escriba nombre y teléfono exactos', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const A = (await repo.altaSalonSiNoExiste({ numero_duena: '+573000000001', nombre_salon: 'A', envio_activo: true })).valor.salon;
  await repo.altaSalonSiNoExiste({ numero_duena: '+573000000002', nombre_salon: 'B', envio_activo: true });
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: () => {} }) });
  let n = 0;
  const enviar = (telefono_remitente, texto) => procesador.procesar({ version: 1, mensaje_id: `emu.S${++n}`, telefono_remitente, recibido_en: '2026-12-01T10:00:00.000-05:00', texto, responde_a: null });
  await enviar('+573000000001', 'Cita: Lucía Mora, 3000000135, corte, 23/03/2105, 4:00 pm');
  for (const texto of ['Cancelar: Lucía Mora, 23/03/2105, 4:00 pm', 'Cancelar: Lucía Mora, 3000000135, 23/03/2105, 4:00 pm']) {
    assert.equal((await enviar('+573000000002', texto)).valor.resultado, 'no_encontrada');
  }
  const codigosB = (await almacen.listarEnvios({ destino: '+573000000002', limite: 20 })).valor.map((e) => e.codigo);
  assert.deepEqual(codigosB, ['R-09', 'R-09']);
  const [cita] = (await repo.listarCitas(A.salon_id)).valor;
  assert.equal(cita.estado, 'guardada');
  assert.equal(cita.version, 1);
});

test('una clienta que escribe Cancelar no recibe nada y su cita sigue guardada', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  await h.escribir(CANCELAR_MARTA, '+573000000130', 'clienta');
  assert.deepEqual(await h.enviados('+573000000130'), []);
  assert.equal((await h.citas())[0].estado, 'guardada');
  assert.deepEqual(h.registros('comando_de_no_duena').map((l) => l.tipo_comando), ['cancelar']);
});

test('un número desconocido que escribe Cancelar no recibe nada y no cambia nada', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  await h.escribir(CANCELAR_MARTA, '+573000000903', 'desconocido');
  assert.deepEqual(await h.enviados('+573000000903'), []);
  assert.equal((await h.citas())[0].estado, 'guardada');
});

test('al cancelar, el canal solo envía a la dueña', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true });
  const real = crearCanalEmulado({ almacen });
  const destinos = [];
  const canal = { ...real, enviarTexto: (m) => { destinos.push(m.destino); return real.enviarTexto(m); } };
  const procesador = crearProcesador({ repo, canal, log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const msj = (id, texto) => ({ version: 1, mensaje_id: id, telefono_remitente: DUENA, recibido_en: '2026-12-01T10:00:00.000-05:00', texto, responde_a: null });
  await procesador.procesar(msj('emu.D1', MARTA));
  assert.equal((await procesador.procesar(msj('emu.D2', CANCELAR_MARTA))).valor.resultado, 'cancelada');
  assert.deepEqual([...new Set(destinos)], [DUENA]);
});

test('registros, métricas y eventos de la cancelación no llevan datos personales', async () => {
  const h = armarH6({ ahora: '2026-12-01T10:00:00-05:00' });
  await h.escribir(MARTA);
  await h.escribir(CANCELAR_MARTA);
  await h.escribir('Cancelar: Nadia Inexistente, 21/03/2105, 6:00 pm');
  await h.escribir('Cita: Sofía Pérez, 3000000131, corte, 22/03/2105, 5:00 pm');
  await h.escribir('Cita: Sofía Pérez, 3000000132, tinte, 22/03/2105, 5:00 pm');
  await h.escribir('Cancelar: Sofía Pérez, 22/03/2105, 5:00 pm');
  await h.escribir('Cita: Paula Gil, 3000000133, corte, 01/12/2026, 2:00 pm');
  h.reloj.ahora = '2026-12-01T14:01:00-05:00';
  await h.escribir('Cancelar: Paula Gil, 01/12/2026, 2:00 pm');
  const prohibidos = ['Marta', 'Díaz', 'Nadia', 'Sofía', 'Paula', 'uñas', '3000000130', '573000000130', 'Cancelar'];
  const cancelacion = h.lineas.filter((l) => /Cancel|cancel/.test(JSON.parse(l).evento ?? ''));
  assert.ok(cancelacion.length >= 4);
  for (const linea of h.lineas) for (const p of prohibidos) assert.ok(!linea.includes(p), `${p} en ${linea}`);
  for (const l of cancelacion.map((x) => JSON.parse(x))) assert.ok(l.salon_id);
  assert.ok(h.registros('CitaCanceladaPorLaDueña')[0].cita_id);
  const eventos = [...await h.eventos('CitaCanceladaPorLaDueña'), ...await h.eventos('CancelacionNoEncontrada')];
  assert.equal(eventos.length, 4);
  for (const e of eventos) for (const p of prohibidos) assert.ok(!JSON.stringify(e).includes(p), `${p} en ${e.tipo}`);
});

test('entrada muy larga → R-06 sin excepciones (la ruta emulada la corta antes; aquí llega al procesador)', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true });
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const r = await procesador.procesar({ version: 1, mensaje_id: 'emu.L1', telefono_remitente: DUENA, recibido_en: '2026-12-01T10:00:00.000-05:00', texto: `Cancelar:${'x'.repeat(10000)}`, responde_a: null });
  assert.equal(r.valor.resultado, 'no_entendido');
  assert.deepEqual((await almacen.listarEnvios({ destino: DUENA, limite: 5 })).valor.map((e) => e.codigo), ['R-06']);
});
