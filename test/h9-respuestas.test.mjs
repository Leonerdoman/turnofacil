import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH9, CITA, CLIENTA, DUENA, INICIO, T } from './apoyo/h9.mjs';

async function conRecordatorio() {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  const msg = await a.enviarRecordatorio(cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  return { a, cita_id, msg };
}

test('AC-1 · sin recordatorio, responder "sí" no cambia nada ni recibe respuesta', async () => {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  await a.responder('sí');
  assert.equal((await a.enviados(CLIENTA)).length, 0);
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  const vista = await a.vistaDel('05/12/2026');
  assert.equal((await a.enviados(DUENA))[0].codigo, 'R-10');
  assert.equal(vista.cantidad_confirmadas, 0);
  assert.equal(vista.cantidad_sin_confirmar, 1);
  const [r] = a.registros('respuesta_clasificada');
  assert.equal(r.cita_id, null);
  assert.equal(r.aplicada, false);
  assert.equal(r.motivo, 'sin_recordatorio');
});

for (const texto of ['Sí', 'ok', '👍']) {
  test(`AC-2 · "${texto}" tras el recordatorio confirma la cita`, async () => {
    const { a, cita_id } = await conRecordatorio();
    await a.responder(texto);
    const cita = await a.cita(cita_id);
    assert.equal(cita.estado, 'confirmada');
    assert.equal(cita.ultima_respuesta_valida.clasificacion, 'confirma');
    const [e] = await a.eventos('CitaConfirmada');
    assert.ok(e.datos.respuesta_id.startsWith('emu.'));
    assert.equal((await a.vistaDel('05/12/2026')).cantidad_confirmadas, 1);
    assert.equal((await a.enviados(CLIENTA)).length, 1); // solo el recordatorio
  });
}

test('AC-2 · variantes y reacción con tono de piel confirman', async () => {
  for (const texto of ['👍🏽', 'SI!!', 'Sí, gracias', 'Confirmo', 'Listo.']) {
    const { a, cita_id } = await conRecordatorio();
    await a.responder(texto);
    assert.equal((await a.cita(cita_id)).estado, 'confirmada', texto);
  }
});

test('AC-2 · responder citando un recordatorio confirma esa cita aunque haya otro más reciente', async () => {
  const a = armarH9();
  const primera = await a.registrar(CITA);
  const segunda = await a.registrar('Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 6:00 pm');
  const msg1 = await a.enviarRecordatorio(primera.cita_id);
  await a.enviarRecordatorio(segunda.cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  await a.responder('sí', { responde_a: msg1 });
  assert.equal((await a.cita(primera.cita_id)).estado, 'confirmada');
  assert.equal((await a.cita(segunda.cita_id)).estado, 'guardada');
  assert.equal(a.registros('respuesta_clasificada').at(-1).via_asociacion, 'responde_a');
});

test('AC-3 · "no puedo" cancela, queda en Sin confirmar y el recordatorio 2 se omite', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('no puedo');
  assert.equal((await a.cita(cita_id)).estado, 'cancelada_clienta');
  const [e] = await a.eventos('CitaCanceladaPorLaClienta');
  assert.equal(e.datos.estado_anterior, 'guardada');
  const vista = await a.vistaDel('05/12/2026');
  assert.equal(vista.cantidad_sin_confirmar, 1);
  assert.equal(vista.cantidad_confirmadas, 0);
  assert.equal((await a.enviados(CLIENTA)).length, 1);
  await a.enviarRecordatorio(cita_id, 'dos_horas_antes');
  assert.equal((await a.recordatorios(cita_id)).find((r) => r.tipo === 'dos_horas_antes').estado, 'omitido');
});

test('AC-3 · variantes cancelan; "no más" no cancela', async () => {
  for (const texto of ['No puedo ir', 'CANCELO', 'cancelar porfa']) {
    const { a, cita_id } = await conRecordatorio();
    await a.responder(texto);
    assert.equal((await a.cita(cita_id)).estado, 'cancelada_clienta', texto);
  }
  const { a, cita_id } = await conRecordatorio();
  await a.responder('no más');
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  assert.equal(a.registros('respuesta_clasificada').at(-1).motivo, 'baja');
});

test('AC-4 · una respuesta no entendida no cambia nada y nadie recibe mensaje', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('sí');
  const antes = await a.cita(cita_id);
  const duena = (await a.enviados(DUENA)).length;
  await a.responder('a qué hora era?');
  const despues = await a.cita(cita_id);
  assert.equal(despues.estado, 'confirmada');
  assert.deepEqual(despues.ultima_respuesta_valida, antes.ultima_respuesta_valida);
  const [e] = await a.eventos('RespuestaNoEntendida');
  assert.equal(e.datos.tipo_contenido, 'texto');
  assert.equal((await a.enviados(CLIENTA)).length, 1);
  assert.equal((await a.enviados(DUENA)).length, duena);
});

test('AC-4 · vale la última respuesta; un audio no cambia nada; RF-12 guarda la historia', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('sí');
  a.en(T('18:31:00', '2026-12-04'));
  await a.responder('no puedo');
  assert.equal((await a.vistaDel('05/12/2026')).cantidad_sin_confirmar, 1);
  a.en(T('18:32:00', '2026-12-04'));
  await a.responder('confirmo');
  a.en(T('18:33:00', '2026-12-04'));
  assert.equal((await a.cita(cita_id)).estado, 'confirmada');
  assert.equal((await a.eventos('CitaReconfirmada')).length, 1);
  await a.responder(null);
  assert.equal((await a.cita(cita_id)).estado, 'confirmada');
  assert.equal(a.registros('respuesta_clasificada').at(-1).tipo_contenido, 'otro');
  const historia = await a.respuestas(cita_id);
  assert.deepEqual(historia.map((r) => [r.clasificacion, r.aplicada]), [['confirma', true], ['cancela', true], ['confirma', true], ['no_entendida', false]]);
  a.en(INICIO);
  await a.cerrar(cita_id);
  const tipos = (await a.eventos()).filter((e) => e.cita_id === cita_id).map((e) => e.tipo);
  for (const t of ['RecordatorioEnviado', 'CitaConfirmada', 'CitaCanceladaPorLaClienta', 'CitaReconfirmada', 'CitaCerrada']) assert.ok(tipos.includes(t), t);
});

test('AC-5 · a la hora de inicio queda sin_confirmar y una respuesta tardía no se aplica', async () => {
  const { a, cita_id } = await conRecordatorio();
  assert.ok(a.programador.tareas.has(`cierre-${cita_id}`));
  assert.equal(a.programador.tareas.get(`cierre-${cita_id}`).hora_programada, INICIO);
  a.en(INICIO);
  await a.cerrar(cita_id);
  assert.equal((await a.cita(cita_id)).estado, 'sin_confirmar');
  assert.equal((await a.eventos('CitaCerrada'))[0].datos.estado_final, 'sin_confirmar');
  assert.equal((await a.eventos('CitaQuedoSinConfirmar'))[0].datos.motivo, 'sin_respuesta');
  a.en(T('15:10:00', '2026-12-05'));
  await a.responder('confirmo');
  assert.equal((await a.cita(cita_id)).estado, 'sin_confirmar');
  const r = (await a.respuestas(cita_id)).at(-1);
  assert.equal(r.aplicada, false);
  assert.equal(r.motivo, 'despues_del_inicio');
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('AC-5 · respuesta después del inicio con la tarea perdida; el vigilante cierra', async () => {
  const { a, cita_id } = await conRecordatorio();
  a.en(T('15:00:30', '2026-12-05'));
  await a.responder('confirmo');
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  a.en(T('15:01:00', '2026-12-05'));
  await a.vigilar();
  assert.equal((await a.cita(cita_id)).estado, 'sin_confirmar');
  assert.equal((await a.eventos('CitaCerrada'))[0].datos.via, 'vigilante');
});

test('AC-5 · los otros estados finales y la tarea repetida', async () => {
  for (const [texto, final] of [['sí', 'confirmada_cerrada'], ['no puedo', 'cancelada_clienta_cerrada']]) {
    const { a, cita_id } = await conRecordatorio();
    await a.responder(texto);
    a.en(INICIO);
    await a.cerrar(cita_id);
    await a.cerrar(cita_id);
    assert.equal((await a.cita(cita_id)).estado, final);
    assert.equal((await a.eventos('CitaCerrada')).length, 1);
  }
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  await a.escribir('Cancelar: Laura Gómez, 05/12/2026, 3:00 pm');
  a.en(INICIO);
  await a.cerrar(cita_id);
  assert.equal((await a.cita(cita_id)).estado, 'cancelada_duena');
  assert.equal((await a.eventos('CitaCerrada')).length, 0);
});

test('VT · todos los recordatorios no entregables → motivo no_entregable', async () => {
  const a = armarH9();
  const { cita_id } = await a.registrar(CITA);
  a.fallas.push('permanente');
  await a.enviarRecordatorio(cita_id);
  a.fallas.push('permanente');
  await a.enviarRecordatorio(cita_id, 'dos_horas_antes');
  a.en(INICIO);
  await a.cerrar(cita_id);
  assert.equal((await a.eventos('CitaQuedoSinConfirmar'))[0].datos.motivo, 'no_entregable');
});

test('VT · el mismo mensaje_id dos veces deja un solo evento y una sola respuesta', async () => {
  const { a, cita_id } = await conRecordatorio();
  const mensaje = { version: 1, mensaje_id: 'emu.REPETIDO', telefono_remitente: CLIENTA, recibido_en: T('18:30:00', '2026-12-04'), texto: 'sí', responde_a: null };
  const { crearColaEnProceso } = await import('../src/cola/cola-en-proceso.mjs');
  const { crearProcesador } = await import('../src/procesador/procesador.mjs');
  const procesador = crearProcesador({ repo: a.repo, canal: { enviarTexto: async () => assert.fail('no responde') }, log: { info() {}, warn() {}, error() {} }, reloj: () => new Date(a.reloj.ahora) });
  const cola = crearColaEnProceso({ procesador });
  await cola.encolar(mensaje);
  await cola.encolar(mensaje);
  assert.equal((await a.eventos('CitaConfirmada')).length, 1);
  assert.equal((await a.respuestas(cita_id)).length, 1);
});

test('VT · un número desconocido que escribe "sí" no guarda ni recibe nada', async () => {
  const { a } = await conRecordatorio();
  const otro = '+573000000999';
  await a.responder('sí', { telefono: otro });
  assert.equal(a.registros('respuesta_clasificada').length, 0);
  assert.equal((await a.enviados(otro)).length, 0);
});
