import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH11, conRecordatorio, CITA, CLIENTA, DUENA, T, AVISO_CANCELO, AVISO_RECONFIRMO } from './apoyo/h11.mjs';

test('AC-1 · "cancelo" sin recordatorio no avisa a la dueña y la cita sigue sin confirmar', async () => {
  const a = armarH11();
  const { cita_id } = await a.registrar(CITA);
  await a.responder('cancelo');
  assert.deepEqual(await a.avisosA(DUENA), []);
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  assert.equal((await a.vistaDel('05/12/2026')).cantidad_sin_confirmar, 1);
  assert.deepEqual(await a.avisos(cita_id), []);
  assert.deepEqual(await a.eventos('AvisoDeCancelacionEnviado'), []);
});

test('AC-2 · tras el recordatorio, "cancelo" avisa a la dueña con nombre, servicio, día y hora', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('cancelo');
  assert.equal((await a.cita(cita_id)).estado, 'cancelada_clienta');
  assert.deepEqual((await a.avisosA(DUENA)).map((m) => m.texto), [AVISO_CANCELO]);
  const [aviso] = await a.avisos(cita_id);
  assert.equal(aviso.estado, 'enviado');
  assert.equal(aviso.tipo, 'cancelacion');
  assert.equal(aviso.secuencia, 1);
  const [e] = await a.eventos('AvisoDeCancelacionEnviado');
  assert.equal(e.cita_id, cita_id);
  assert.equal(e.datos.tipo, 'cancelacion');
  assert.equal(e.datos.secuencia, 1);
  assert.ok(e.datos.mensaje_id);
  assert.equal((await a.enviados(CLIENTA)).length, 1); // solo el recordatorio
  const [r] = a.registros('AvisoDeCancelacionEnviado');
  assert.equal(r.componente, 'procesador');
  assert.ok(r.correlacion_id.startsWith('emu.'));
});

test('AC-2 · desde confirmada: "sí" no avisa y "no puedo" sí', async () => {
  const { a } = await conRecordatorio();
  await a.responder('sí');
  assert.deepEqual(await a.avisosA(DUENA), []);
  await a.responder('no puedo');
  assert.deepEqual((await a.avisosA(DUENA)).map((m) => m.texto), [AVISO_CANCELO]);
});

test('AC-2 · sin anticipación mínima: cancelar un minuto antes también avisa', async () => {
  const a = armarH11();
  const { cita_id } = await a.registrar(CITA);
  await a.enviarRecordatorio(cita_id, 'dos_horas_antes');
  a.en(T('14:59:00', '2026-12-05'));
  await a.responder('cancelo');
  assert.deepEqual((await a.avisosA(DUENA)).map((m) => m.texto), [AVISO_CANCELO]);
});

test('AC-3 · cancelar y volver a confirmar avisa las dos cosas, en orden', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('cancelo');
  a.en(T('19:00:00', '2026-12-04'));
  await a.responder('sí');
  assert.equal((await a.cita(cita_id)).estado, 'confirmada');
  assert.deepEqual((await a.avisosA(DUENA)).map((m) => m.texto), [AVISO_CANCELO, AVISO_RECONFIRMO]);
  const avisos = await a.avisos(cita_id);
  assert.deepEqual(avisos.map((x) => [x.tipo, x.secuencia, x.estado]), [['cancelacion', 1, 'enviado'], ['reconfirmacion', 2, 'enviado']]);
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('VT · RF-12: cada aviso queda en la historia enlazado con la respuesta que lo causó', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('cancelo');
  a.en(T('19:00:00', '2026-12-04'));
  await a.responder('sí');
  const eventos = (await a.eventos()).filter((e) => e.cita_id === cita_id);
  const [cancelada] = eventos.filter((e) => e.tipo === 'CitaCanceladaPorLaClienta');
  const [reconfirmada] = eventos.filter((e) => e.tipo === 'CitaReconfirmada');
  const avisos = eventos.filter((e) => e.tipo === 'AvisoDeCancelacionEnviado').sort((x, y) => x.datos.secuencia - y.datos.secuencia);
  assert.ok(eventos.some((e) => e.tipo === 'RecordatorioEnviado'));
  assert.deepEqual(avisos.map((e) => [e.datos.tipo, e.datos.secuencia, e.causado_por]), [
    ['cancelacion', 1, cancelada.causado_por], ['reconfirmacion', 2, reconfirmada.causado_por],
  ]);
  assert.ok(avisos.every((e) => e.datos.mensaje_id));
});

test('VT · sin transición no hay aviso: cancelar dos veces, después del inicio, no entendida y baja', async () => {
  const { a, cita_id } = await conRecordatorio();
  await a.responder('cancelo');
  await a.responder('cancelo');
  assert.equal((await a.avisosA(DUENA)).length, 1);

  const b = await conRecordatorio();
  b.a.en(T('15:00:00', '2026-12-05'));
  await b.a.responder('cancelo');
  assert.deepEqual(await b.a.avisosA(DUENA), []);

  const c = await conRecordatorio();
  await c.a.responder('a qué hora era?');
  await c.a.responder('stop');
  assert.deepEqual(await c.a.avisosA(DUENA), []);
  assert.equal((await a.avisos(cita_id)).length, 1);
});

test('VT · la dueña que cancela con su comando no recibe aviso', async () => {
  const { a } = await conRecordatorio();
  await a.escribir('Cancelar: Laura Gómez, 05/12/2026, 3:00 pm');
  assert.equal((await a.citas())[0].estado, 'cancelada_duena');
  assert.deepEqual(await a.avisosA(DUENA), []);
});

test('VT · el mismo mensaje procesado dos veces envía un solo aviso', async () => {
  const { a, cita_id } = await conRecordatorio();
  const { crearAtenderRespuesta } = await import('../src/respuestas/aplicar-respuesta.mjs');
  let enviados = 0;
  const canal = { async enviarPlantilla() { enviados++; return { ok: true, valor: { mensaje_id: `emu.salida.${enviados}` } }; } };
  const log = { info() {}, warn() {}, error() {} };
  const atender = crearAtenderRespuesta({ repo: a.repo, canal, log, reloj: () => new Date(a.reloj.ahora) });
  const seudo = (await a.repo.buscarCitaPorId(cita_id)).valor.telefono_seudonimo;
  const mensaje = { version: 1, mensaje_id: 'emu.REPETIDO', telefono_remitente: CLIENTA, recibido_en: T('18:30:00', '2026-12-04'), texto: 'cancelo', responde_a: null };
  await atender(mensaje, seudo);
  await atender(mensaje, seudo);
  assert.equal(enviados, 1);
  assert.equal((await a.eventos('AvisoDeCancelacionEnviado')).length, 1);
});

test('VT · falla transitoria: la cita queda cancelada y el vigilante reenvía el aviso', async () => {
  const { a, cita_id } = await conRecordatorio();
  a.fallas.push('transitorio');
  await a.responder('cancelo');
  assert.equal((await a.cita(cita_id)).estado, 'cancelada_clienta');
  assert.equal((await a.avisos(cita_id))[0].estado, 'reintentar');
  assert.deepEqual(await a.avisosA(DUENA), []);
  a.en(T('18:31:00', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.avisos(cita_id))[0].estado, 'enviado');
  assert.deepEqual((await a.avisosA(DUENA)).map((m) => m.texto), [AVISO_CANCELO]);
  assert.equal(a.registros('AvisoDeCancelacionEnviado').at(-1).componente, 'vigilante');
  assert.equal(a.registros('latido_vigilante').at(-1).avisos_tomados, 1);
});

test('VT · falla permanente: no entregado, evento, alerta y sin reintento', async () => {
  const { a, cita_id } = await conRecordatorio();
  a.fallas.push('permanente');
  await a.responder('cancelo');
  assert.equal((await a.cita(cita_id)).estado, 'cancelada_clienta');
  assert.equal((await a.avisos(cita_id))[0].estado, 'no_entregado');
  const [e] = await a.eventos('MensajeNoEntregado');
  assert.equal(e.datos.tipo_mensaje, 'aviso_a_duena');
  assert.equal(e.datos.origen, 'rechazo_envio');
  assert.deepEqual(a.metrica('MensajesNoEntregados'), [1]);
  a.en(T('18:31:00', '2026-12-04'));
  await a.vigilar();
  assert.deepEqual(await a.avisosA(DUENA), []);
});

test('VT · tres fallas transitorias: tras el segundo reintento queda no entregado', async () => {
  const { a, cita_id } = await conRecordatorio();
  a.fallas.push('transitorio', 'transitorio', 'transitorio');
  await a.responder('cancelo');
  a.en(T('18:31:00', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.avisos(cita_id))[0].estado, 'reintentar');
  a.en(T('18:32:00', '2026-12-04'));
  await a.vigilar();
  const [aviso] = await a.avisos(cita_id);
  assert.equal(aviso.estado, 'no_entregado');
  assert.equal(aviso.intentos.length, 3);
  assert.deepEqual(a.metrica('MensajesNoEntregados'), [1]);
  assert.deepEqual(await a.avisosA(DUENA), []);
});
