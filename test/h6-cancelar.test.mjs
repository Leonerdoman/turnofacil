import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearLog } from '../src/comun/log.mjs';
import { diaTexto } from '../src/interprete/fecha-hora.mjs';
import { armarH6, DUENA } from './apoyo/h6.mjs';

const MARTA = 'Cita: Marta Díaz, 3000000130, uñas, 20/03/2105, 2:00 pm';
const INICIO_MARTA = '2105-03-20T14:00:00-05:00';
const R08_MARTA = `Listo, cancelé la cita de Marta Díaz del ${diaTexto(INICIO_MARTA)} a las 2:00 p. m. No le enviaremos más recordatorios.`;


// Cita sembrada directamente en un estado que hoy no se alcanza por el chat (H9).
async function sembrar(h, { estado, nombre = 'Rosa Vega', telefono = '+573000000134', seudonimo = 'semilla' }) {
  const cita = {
    cita_id: `C-${estado}`, salon_id: await h.salonId(), nombre_clienta: nombre, telefono, servicio: 'corte',
    inicio: '2105-03-24T10:00:00-05:00', estado, ultima_respuesta_valida: null,
  };
  await h.repo.guardarCita(cita, { telefono_seudonimo: `${seudonimo}-${estado}` });
  return cita;
}

test('AC-1: la cita queda cancelada, la dueña recibe R-08 y la clienta no recibe nada', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  assert.equal((await h.ultimo()).codigo, 'R-01');
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-08');
  assert.equal(m.texto, R08_MARTA);
  const [cita] = await h.citas();
  assert.equal(cita.estado, 'cancelada_duena');
  assert.equal(cita.version, 2);
  assert.equal(m.cita_id, cita.cita_id);
  const [evento] = await h.eventos('CitaCanceladaPorLaDueña');
  assert.deepEqual(evento.datos, { estado_anterior: 'guardada' });
  assert.equal(evento.cita_id, cita.cita_id);
  assert.match(evento.clave_idempotencia, /^CitaCanceladaPorLaDueña:emu\./);
  assert.deepEqual(await h.enviados('+573000000130'), []);
  const registro = h.registros('CitaCanceladaPorLaDueña')[0];
  assert.equal(registro.estado_anterior, 'guardada');
  assert.equal(registro.resultado, 'cancelada');
  await h.escribir('Vista 20/03/2105');
  assert.equal((await h.ultimo()).codigo, 'R-11');
});

test('AC-1: sin tildes ni mayúsculas también cancela', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  await h.escribir('cancelar: marta diaz, 20/03/2105, 2pm');
  assert.equal((await h.ultimo()).texto, R08_MARTA);
});

test('AC-2: si no hay cita, R-09 con lo que escribió la dueña y evento CancelacionNoEncontrada', async () => {
  const h = armarH6();
  await h.escribir('Cancelar: Nadia Inexistente, 21/03/2105, 6:00 pm');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-09');
  assert.equal(m.texto, `No encontré una cita de Nadia Inexistente el ${diaTexto('2105-03-21')} a las 6:00 p. m. Revisa el nombre, el día y la hora.`);
  const [evento] = await h.eventos('CancelacionNoEncontrada');
  assert.deepEqual(evento.datos, { ambigua: false });
  const registro = h.registros('CancelacionNoEncontrada')[0];
  assert.equal(registro.coincidencias, 0);
  assert.equal(registro.resultado, 'no_encontrada');
});

test('AC-3: dos clientas con el mismo nombre a la misma hora → R-09b; con el teléfono se cancela solo una', async () => {
  const h = armarH6();
  await h.escribir('Cita: Sofía Pérez, 3000000131, corte, 22/03/2105, 5:00 pm');
  await h.escribir('Cita: Sofía Pérez, 3000000132, tinte, 22/03/2105, 5:00 pm');
  await h.escribir('Cancelar: Sofía Pérez, 22/03/2105, 5:00 pm');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-09b');
  assert.equal(m.texto, 'Hay más de una cita con ese nombre a esa hora. Escríbelo con el teléfono: Cancelar: Laura Gómez, 3001234567, 28/11, 3:00 pm');
  assert.deepEqual((await h.citas()).map((c) => c.estado), ['guardada', 'guardada']);
  assert.deepEqual((await h.eventos('CancelacionNoEncontrada'))[0].datos, { ambigua: true });
  await h.escribir('Cancelar: Sofía Pérez, 3000000132, 22/03/2105, 5:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-08');
  const estados = Object.fromEntries((await h.citas()).map((c) => [c.telefono, c.estado]));
  assert.deepEqual(estados, { '+573000000131': 'guardada', '+573000000132': 'cancelada_duena' });
});

for (const [caso, hora] of [['un minuto después', '14:01:00'], ['justo a la hora de inicio', '14:00:00']]) {
  test(`AC-4: una cita que ya pasó no se puede cancelar (${caso})`, async () => {
    const h = armarH6({ ahora: '2026-12-01T10:00:00-05:00' });
    await h.escribir('Cita: Paula Gil, 3000000133, corte, 01/12/2026, 2:00 pm');
    assert.equal((await h.ultimo()).codigo, 'R-01');
    h.reloj.ahora = `2026-12-01T${hora}-05:00`;
    await h.escribir('Cancelar: Paula Gil, 01/12/2026, 2:00 pm');
    const m = await h.ultimo();
    assert.equal(m.codigo, 'R-09');
    assert.equal(m.texto, `No encontré una cita de Paula Gil el ${diaTexto('2026-12-01')} a las 2:00 p. m. Revisa el nombre, el día y la hora.`);
    const [cita] = await h.citas();
    assert.equal(cita.estado, 'guardada');
    assert.equal(cita.version, 1);
    assert.equal((await h.eventos('CancelacionNoEncontrada')).length, 1);
    assert.equal((await h.eventos('CitaCanceladaPorLaDueña')).length, 0);
  });
}

test('una cita en estado final cuenta como no encontrada', async () => {
  const h = armarH6();
  await sembrar(h, { estado: 'sin_confirmar' });
  await sembrar(h, { estado: 'cancelada_duena' });
  await h.escribir('Cancelar: Rosa Vega, 24/03/2105, 10:00 am');
  assert.equal((await h.ultimo()).codigo, 'R-09');
  assert.deepEqual((await h.citas()).map((c) => [c.estado, c.version]).sort(), [['cancelada_duena', 1], ['sin_confirmar', 1]]);
});

test('cancelar dos veces la misma cita: la segunda da R-09', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-09');
  assert.equal((await h.eventos('CitaCanceladaPorLaDueña')).length, 1);
});

for (const estado of ['confirmada', 'cancelada_clienta']) {
  test(`se cancela una cita ${estado} y el evento guarda el estado anterior`, async () => {
    const h = armarH6();
    await sembrar(h, { estado });
    await h.escribir('Cancelar: Rosa Vega, 24/03/2105, 10:00 am');
    assert.equal((await h.ultimo()).codigo, 'R-08');
    assert.equal((await h.citas())[0].estado, 'cancelada_duena');
    assert.deepEqual((await h.eventos('CitaCanceladaPorLaDueña'))[0].datos, { estado_anterior: estado });
  });
}

// La clienta cambia la cita entre la búsqueda y la escritura: la primera escritura da conflicto.
function carrera(estadoClienta) {
  return (base) => ({
    async actualizarCita(cita, opciones) {
      if (!this.yaCorrio) {
        this.yaCorrio = true;
        const [{ cita: vieja }] = (await base.buscarCitasParaCancelar({ salon_id: cita.salon_id, inicio: cita.inicio })).valor;
        await base.actualizarCita({ ...vieja, estado: estadoClienta }, opciones);
      }
      return base.actualizarCita(cita, opciones);
    },
  });
}

test('carrera con la clienta: se relee y se cancela con el estado nuevo', async () => {
  const h = armarH6({ repoCambios: carrera('confirmada') });
  await h.escribir(MARTA);
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-08');
  const [cita] = await h.citas();
  assert.equal(cita.estado, 'cancelada_duena');
  assert.equal(cita.version, 3);
  assert.deepEqual((await h.eventos('CitaCanceladaPorLaDueña'))[0].datos, { estado_anterior: 'confirmada' });
  assert.equal(h.registros('cancelacion_conflicto').length, 1);
});

test('carrera: si entre medio la cita llegó a un estado final, R-09', async () => {
  const h = armarH6({ repoCambios: carrera('cancelada_duena') });
  await h.escribir(MARTA);
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-09');
  assert.equal((await h.eventos('CitaCanceladaPorLaDueña')).length, 0);
});

test('dos conflictos seguidos → R-07', async () => {
  const h = armarH6({ repoCambios: () => ({ actualizarCita: async () => ({ ok: true, valor: 'conflicto' }) }) });
  await h.escribir(MARTA);
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-07');
  assert.equal((await h.citas())[0].estado, 'guardada');
  assert.equal(h.registros('fallo_guardado')[0].operacion, 'cancelar');
});

test('error del almacén al guardar → R-07, cita sin cambios, ERROR y FallosGuardado', async () => {
  const h = armarH6({
    repoCambios: (base, tabla) => ({
      async actualizarCita(...args) {
        tabla.fallar = true;
        const r = await base.actualizarCita(...args);
        tabla.fallar = false;
        return r;
      },
    }),
  });
  await h.escribir(MARTA);
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  const m = await h.ultimo();
  assert.equal(m.codigo, 'R-07');
  assert.doesNotMatch(m.texto, /error_almacen|almacén/);
  const [cita] = await h.citas();
  assert.equal(cita.estado, 'guardada');
  const [error] = h.registros('fallo_guardado');
  assert.equal(error.nivel, 'ERROR');
  assert.equal(error.operacion, 'cancelar');
  const emf = h.lineas.map((l) => JSON.parse(l)).filter((l) => 'FallosGuardado' in l);
  assert.equal(emf.length, 1);
  assert.equal(emf[0].FallosGuardado, 1);
});

for (const texto of ['Cancelar: Marta Díaz, 20/03/2105', 'Cancelar: 20/03/2105, 2:00 pm', 'Cancelar: Marta Díaz, 20/03/2105, 8', 'Cancelar: Marta Díaz, 12345, 20/03/2105, 2:00 pm']) {
  test(`no entendido sin cambios: "${texto}"`, async () => {
    const h = armarH6();
    await h.escribir(MARTA);
    await h.escribir(texto);
    assert.equal((await h.ultimo()).codigo, 'R-06');
    assert.equal((await h.citas())[0].estado, 'guardada');
  });
}

test('con una aclaración pendiente, Cancelar la descarta y cancela', async () => {
  const h = armarH6();
  await h.escribir(MARTA);
  await h.escribir('Cita: Eva Ríos, 3000000140, corte, 21/03/2105, 8');
  assert.equal((await h.ultimo()).codigo, 'R-13');
  await h.escribir('Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await h.ultimo()).codigo, 'R-08');
  assert.equal(h.registros('AclaracionDescartada')[0].motivo, 'otro_comando');
});

test('idempotencia: el mismo mensaje de Cancelar procesado dos veces da un evento y un R-08', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const { salon } = (await repo.altaSalonSiNoExiste({ numero_duena: DUENA, nombre_salon: 'S', envio_activo: true })).valor;
  const procesador = crearProcesador({ repo, canal: crearCanalEmulado({ almacen }), log: crearLog({ componente: 'procesador', salida: () => {} }) });
  const msj = (id, texto) => ({ version: 1, mensaje_id: id, telefono_remitente: DUENA, recibido_en: '2026-12-01T10:00:00.000-05:00', texto, responde_a: null });
  await procesador.procesar(msj('emu.C0', MARTA));
  const cancelar = msj('emu.C1', 'Cancelar: Marta Díaz, 20/03/2105, 2:00 pm');
  assert.equal((await procesador.procesar(cancelar)).valor.resultado, 'cancelada');
  assert.equal((await procesador.procesar(cancelar)).valor.resultado, 'ya_procesado');
  assert.equal((await repo.listarEventos(salon.salon_id)).valor.filter((e) => e.tipo === 'CitaCanceladaPorLaDueña').length, 1);
  const codigos = (await almacen.listarEnvios({ destino: DUENA, limite: 20 })).valor.map((e) => e.codigo);
  assert.deepEqual(codigos.filter((c) => c === 'R-08'), ['R-08']);
});
