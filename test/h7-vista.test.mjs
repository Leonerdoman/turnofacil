import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { diaTexto } from '../src/interprete/fecha-hora.mjs';
import { armarH6, DUENA } from './apoyo/h6.mjs';

// H7 · Vista de confirmadas y sin confirmar (api-contract § 3.1.3, RB-10, FI-3).
const LAURA = 'Cita: Laura Gómez, 3000000140, tinte, 24/03/2105, 4:00 pm';
const ANA = 'Cita: Ana Ruiz, 3000000141, corte, 24/03/2105, 10:00 am';
const R10_AC1 = `Citas del ${diaTexto('2105-03-24')}\n\nConfirmadas:\n— ninguna\n\nSin confirmar:\n10:00 a. m. · Ana Ruiz · corte\n4:00 p. m. · Laura Gómez · tinte`;
const R12 = 'No entendí el día. Escribe Vista para mañana o Vista 28/11 para otro día.';

// Repositorio espía: guarda cada llamada a listarCitasDelDia.
function conEspia() {
  const llamadas = [];
  const repoCambios = (base) => ({ listarCitasDelDia: (a) => { llamadas.push(a); return base.listarCitasDelDia(a); } });
  return { llamadas, repoCambios };
}

async function sembrar(h, citas) {
  const salon_id = await h.salonId();
  for (const [i, { estado, hora, nombre = `Clienta ${estado}`, dia = '2105-03-27' }] of citas.entries()) {
    const cita = { cita_id: `C-${i}`, salon_id, nombre_clienta: nombre, telefono: `+5730000002${10 + i}`, servicio: 'corte', inicio: `${dia}T${hora}:00-05:00`, estado, ultima_respuesta_valida: null };
    await h.repo.guardarCita(cita, { telefono_seudonimo: `semilla-${i}` });
  }
}

test('AC-1: vista de un día indicado con las dos listas ordenadas por hora', async () => {
  const espia = conEspia();
  const h = armarH6(espia);
  await h.escribir(LAURA);
  await h.escribir(ANA);
  await h.escribir('Vista 24/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-10');
  assert.equal(m.texto, R10_AC1);
  assert.deepEqual(espia.llamadas, [{ salon_id: await h.salonId(), dia: '2105-03-24' }]);
  const [evento] = await h.eventos('VistaEntregada');
  assert.deepEqual(evento.datos, { dia: '2105-03-24', cantidad_confirmadas: 0, cantidad_sin_confirmar: 2 });
  assert.match(evento.clave_idempotencia, /^VistaEntregada:emu\./);
  const [registro] = h.registros('VistaEntregada');
  assert.equal(registro.resultado, 'vista_enviada');
  assert.equal(registro.por_defecto, false);
  assert.equal(registro.cantidad_sin_confirmar, 2);
});

test('AC-1: la respuesta mide su latencia contra 10 s', async () => {
  const h = armarH6();
  await h.escribir(LAURA);
  await h.escribir('Vista 24/03/2105');
  const metricas = h.lineas.map((l) => JSON.parse(l)).filter((l) => 'RespuestaDueñaLenta' in l);
  assert.equal(metricas.at(-1).RespuestaDueñaLenta, 0);

  // Canal que tarda 11 s: el reloj del canal va 11 s detrás de la llegada del mensaje.
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true });
  const publicadas = [];
  const reloj = () => new Date('2026-12-01T10:00:11-05:00');
  const procesador = crearProcesador({
    repo, canal: crearCanalEmulado({ almacen: crearAlmacenEmuladoMemoria(tabla), reloj }), reloj,
    log: crearLog({ componente: 'procesador', salida: () => {} }), metricas: { publicar: (nombre, valor) => publicadas.push({ nombre, valor }) },
  });
  const r = await procesador.procesar({ version: 1, mensaje_id: 'emu.L', telefono_remitente: DUENA, recibido_en: '2026-12-01T10:00:00.000-05:00', texto: 'Vista 24/03/2105', responde_a: null });
  assert.equal(r.valor.resultado, 'sin_citas');
  assert.deepEqual(publicadas.filter((p) => p.nombre === 'RespuestaDueñaLenta').map((p) => p.valor), [1]);
});

test('AC-2: sin día, la vista nombra el día de mañana (reloj fijo, por la tarde)', async () => {
  const h = armarH6({ ahora: '2026-12-01T16:00:00-05:00' });
  await h.escribir('Vista');
  let m = await h.ultimo();
  assert.equal(m.codigo, 'R-11');
  assert.equal(m.texto, 'No tienes citas el mié 02/12.');
  await h.escribir('Cita: Laura Gómez, 3000000140, tinte, 02/12/2026, 3:00 pm');
  await h.escribir('Vista');
  m = await h.ultimo();
  assert.equal(m.codigo, 'R-10');
  assert.ok(m.texto.startsWith('Citas del mié 02/12\n'));
  assert.deepEqual((await h.eventos('VistaEntregada')).map((e) => e.datos.dia), ['2026-12-02', '2026-12-02']);
  assert.ok(h.registros('VistaEntregada').every((r) => r.por_defecto === true));
});

test('AC-2: de noche (ya es otro día en UTC) sigue siendo mañana en Colombia', async () => {
  const h = armarH6({ ahora: '2026-12-01T23:30:00-05:00' });
  await h.escribir('Vista');
  assert.equal((await h.ultimo()).texto, 'No tienes citas el mié 02/12.');
});

test('AC-2: el 31 de diciembre, mañana es el 1 de enero del año siguiente', async () => {
  const h = armarH6({ ahora: '2026-12-31T20:00:00-05:00' });
  await h.escribir('Vista');
  assert.equal((await h.ultimo()).texto, 'No tienes citas el vie 01/01.');
  assert.equal((await h.eventos('VistaEntregada'))[0].datos.dia, '2027-01-01');
});

test('AC-3: un día sin citas responde R-11 y registra VistaEntregada con cantidades 0', async () => {
  const h = armarH6();
  await h.escribir(LAURA);
  await h.escribir('Vista 25/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-11');
  assert.equal(m.texto, `No tienes citas el ${diaTexto('2105-03-25')}.`);
  assert.deepEqual((await h.eventos('VistaEntregada'))[0].datos, { dia: '2105-03-25', cantidad_confirmadas: 0, cantidad_sin_confirmar: 0 });
  assert.equal(h.registros('VistaEntregada')[0].resultado, 'sin_citas');
});

test('AC-4: un día que no se entiende responde R-12, sin leer citas ni registrar VistaEntregada', async () => {
  const espia = conEspia();
  const h = armarH6(espia);
  await h.escribir('Vista el otro jueves por la tarde');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-12');
  assert.equal(m.texto, R12);
  assert.equal((await h.enviados(DUENA)).length, 1);
  assert.deepEqual(espia.llamadas, []);
  assert.deepEqual(await h.eventos('VistaEntregada'), []);
  const [registro] = h.registros('VistaDiaNoEntendido');
  assert.equal(registro.resultado, 'dia_no_entendido');
  assert.equal(registro.salon_id, await h.salonId());
});

test('AC-5: una cita cancelada por la dueña no aparece en la vista', async () => {
  const h = armarH6();
  await h.escribir('Cita: Marta Díaz, 3000000142, uñas, 26/03/2105, 4:00 pm');
  await h.escribir('Cita: Paula Gil, 3000000143, cejas, 26/03/2105, 5:00 pm');
  await h.escribir('Cancelar: Marta Díaz, 26/03/2105, 4:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-08');
  await h.escribir('Vista 26/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-10');
  assert.ok(!m.texto.includes('Marta Díaz'));
  assert.ok(m.texto.endsWith('Sin confirmar:\n5:00 p. m. · Paula Gil · cejas'));
});

test('AC-5: si todas las citas del día están canceladas por la dueña → R-11', async () => {
  const h = armarH6();
  await h.escribir('Cita: Marta Díaz, 3000000142, uñas, 26/03/2105, 4:00 pm');
  await h.escribir('Cancelar: Marta Díaz, 26/03/2105, 4:00 pm');
  await h.escribir('Vista 26/03/2105');
  assert.equal((await h.ultimo()).codigo, 'R-11');
});

test('VT: confirmada y confirmada_cerrada van en "Confirmadas", ordenadas por hora', async () => {
  const h = armarH6();
  await sembrar(h, [{ estado: 'confirmada', hora: '09:00', nombre: 'Uno' }, { estado: 'confirmada_cerrada', hora: '08:00', nombre: 'Dos' }]);
  await h.escribir('Vista 27/03/2105');
  assert.equal((await h.ultimo()).texto, `Citas del ${diaTexto('2105-03-27')}\n\nConfirmadas:\n8:00 a. m. · Dos · corte\n9:00 a. m. · Uno · corte\n\nSin confirmar:\n— ninguna`);
  assert.deepEqual((await h.eventos('VistaEntregada'))[0].datos, { dia: '2105-03-27', cantidad_confirmadas: 2, cantidad_sin_confirmar: 0 });
});

test('VT: guardada, sin_confirmar y canceladas por la clienta van en "Sin confirmar"; cancelada_duena no aparece', async () => {
  const h = armarH6();
  await sembrar(h, [
    { estado: 'cancelada_clienta_cerrada', hora: '12:00', nombre: 'D' }, { estado: 'guardada', hora: '09:00', nombre: 'A' },
    { estado: 'cancelada_duena', hora: '10:30', nombre: 'Oculta' }, { estado: 'cancelada_clienta', hora: '11:00', nombre: 'C' },
    { estado: 'sin_confirmar', hora: '10:00', nombre: 'B' },
  ]);
  await h.escribir('Vista 27/03/2105');
  const m = await h.ultimo();
  assert.ok(m.texto.endsWith('Sin confirmar:\n9:00 a. m. · A · corte\n10:00 a. m. · B · corte\n11:00 a. m. · C · corte\n12:00 m. · D · corte'));
  assert.ok(!m.texto.includes('Oculta'));
  assert.deepEqual((await h.eventos('VistaEntregada'))[0].datos, { dia: '2105-03-27', cantidad_confirmadas: 0, cantidad_sin_confirmar: 4 });
});

test('VT: la vista nunca se envía sin que la dueña la pida', async () => {
  const h = armarH6();
  await h.escribir(LAURA);
  await h.escribir('Cancelar: Laura Gómez, 24/03/2105, 4:00 pm');
  await h.escribir('Sí', '+573000000140', 'clienta');
  await h.escribir('Vista 24/03/2105');
  const todos = [...(await h.enviados(DUENA)), ...(await h.enviados('+573000000140'))];
  assert.deepEqual(todos.filter((m) => ['R-10', 'R-11'].includes(m.codigo)).length, 1);
  assert.equal((await h.eventos('VistaEntregada')).length, 1);
});

test('sinónimos y separadores dan la misma vista de AC-1', async () => {
  const h = armarH6();
  await h.escribir(LAURA);
  await h.escribir(ANA);
  for (const texto of ['citas 24/03/2105', 'AGENDA: 24/03/2105', 'vista - 24/03/2105']) {
    await h.escribir(texto);
    assert.equal((await h.ultimo()).texto, R10_AC1, texto);
  }
});

test('una cita de otro día no aparece, aunque sea a medianoche', async () => {
  const h = armarH6();
  await h.escribir('Cita: Noche Uno, 3000000144, corte, 24/03/2105, 11:30 pm');
  await h.escribir('Cita: Noche Dos, 3000000145, corte, 25/03/2105, 12:30 am');
  await h.escribir('Vista 24/03/2105');
  const m = await h.ultimo();
  assert.ok(m.texto.includes('11:30 p. m. · Noche Uno · corte'));
  assert.ok(!m.texto.includes('Noche Dos'));
});

test('si la lectura falla, la dueña recibe R-07 y queda una línea fallo_guardado', async () => {
  const h = armarH6({
    repoCambios: (base, tabla) => ({
      listarCitasDelDia: async (a) => { tabla.fallar = true; try { return await base.listarCitasDelDia(a); } finally { tabla.fallar = false; } },
    }),
  });
  await h.escribir(LAURA);
  await h.escribir('Vista 24/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-07');
  assert.ok(!/error_almacen|almacén/.test(m.texto));
  const [registro] = h.registros('fallo_guardado');
  assert.equal(registro.operacion, 'vista');
  assert.equal(registro.nivel, 'ERROR');
  assert.ok(h.lineas.some((l) => JSON.parse(l).FallosGuardado === 1));
  assert.deepEqual(await h.eventos('VistaEntregada'), []);
});

test('si falla solo el evento, la dueña recibe su vista y no suma FallosGuardado', async () => {
  const h = armarH6({
    repoCambios: (base) => ({ agregarEvento: async (e) => (e.tipo === 'VistaEntregada' ? { ok: false, error: { codigo: 'error_almacen' } } : base.agregarEvento(e)) }),
  });
  await h.escribir(LAURA);
  await h.escribir('Vista 24/03/2105');
  assert.equal((await h.ultimo()).codigo, 'R-10');
  assert.equal(h.registros('fallo_guardado')[0].operacion, 'evento_vista_entregada');
  assert.ok(!h.lineas.some((l) => 'FallosGuardado' in JSON.parse(l)));
});

test('con una aclaración de hora pendiente, Vista responde la vista y cierra la aclaración', async () => {
  const h = armarH6();
  await h.escribir(LAURA);
  await h.escribir('Cita: Rita Paz, 3000000146, corte, 24/03/2105, 8');
  assert.equal((await h.ultimo()).codigo, 'R-13');
  await h.escribir('Vista 24/03/2105');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-10');
  assert.ok(!m.texto.includes('Rita'));
  const item = h.tabla.items.get(`SALON#${await h.salonId()}\u0000ACLARACION`);
  assert.equal(item.estado, 'cerrada');
  assert.equal(item.motivo, 'otro_comando');
});

test('idempotencia: el mismo mensaje procesado dos veces responde una vez y registra un VistaEntregada', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const { salon } = (await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true })).valor;
  const reloj = () => new Date('2026-12-01T10:00:01-05:00');
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen, reloj }), reloj, log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const msg = { version: 1, mensaje_id: 'emu.V1', telefono_remitente: DUENA, recibido_en: '2026-12-01T10:00:00.000-05:00', texto: 'Vista 24/03/2105', responde_a: null };
  assert.equal((await procesador.procesar(msg)).valor.resultado, 'sin_citas');
  assert.equal((await procesador.procesar(msg)).valor.resultado, 'ya_procesado');
  assert.equal((await almacen.listarEnvios({ destino: DUENA, limite: 20 })).valor.length, 1);
  assert.equal((await repo.listarEventos(salon.salon_id)).valor.filter((e) => e.tipo === 'VistaEntregada').length, 1);
});
