import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH8, CLIENTA, DUENA } from './apoyo/h8.mjs';
import { programadorNulo } from '../src/recordatorios/programador.mjs';

const T = (hhmmss, dia = '2026-12-01') => `${dia}T${hhmmss}-05:00`;
const SABADO = 'Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 3:00 pm';
const TEXTO_1 = 'Hola Laura Gómez, te recordamos tu cita de tinte en Salón de Prueba TurnoFácil mañana a las 3:00 p. m. Responde SÍ para confirmar o CANCELO si no puedes ir. Si no quieres recibir más recordatorios, escribe STOP.';
const TEXTO_2 = 'Hola Laura Gómez, tu cita de tinte en Salón de Prueba TurnoFácil es hoy a las 3:00 p. m. Si no puedes ir, responde CANCELO. Para no recibir más recordatorios, escribe STOP.';

test('AC-1: R-01 avisa los recordatorios, quedan 2 programados y 2 tareas a hora exacta', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar('Cita: Laura Gómez, 3000000150, tinte, 16/03/2105, 3:00 pm');
  const [r01] = await a.enviados(DUENA);
  assert.ok(r01.texto.endsWith('Le enviaremos los recordatorios.'));
  assert.deepEqual((await a.recordatorios(cita.cita_id)).map((r) => [r.tipo, r.estado]), [['dia_antes', 'programado'], ['dos_horas_antes', 'programado']]);
  assert.deepEqual([...a.programador.tareas.values()].filter((t) => t.nombre.startsWith('rec-')).map((t) => [t.nombre, t.hora_programada, t.carga]), [
    [`rec-${cita.cita_id}-dia_antes`, '2105-03-15T18:00:00-05:00', { version: 1, cita_id: cita.cita_id, tipo: 'dia_antes' }],
    [`rec-${cita.cita_id}-dos_horas_antes`, '2105-03-16T13:00:00-05:00', { version: 1, cita_id: cita.cita_id, tipo: 'dos_horas_antes' }],
  ]);
  assert.deepEqual((await a.eventos('CitaRegistrada'))[0].datos.recordatorios_programados, ['dia_antes', 'dos_horas_antes']);
});

test('AC-2: recordatorio del día antes a las 6:00 pm del viernes, texto exacto, retraso 0', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.en(T('18:00:00', '2026-12-04'));
  await a.disparar(cita.cita_id, 'dia_antes');
  const msgs = await a.enviados(CLIENTA);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].plantilla, 'recordatorio_dia_antes_v1');
  assert.equal(msgs[0].texto, TEXTO_1);
  const [rec] = await a.recordatorios(cita.cita_id);
  assert.equal(rec.estado, 'enviado');
  assert.equal(rec.retraso_s, 0);
  assert.equal(rec.via, 'emisor');
  assert.equal((await a.eventos('RecordatorioEnviado')).length, 1);
  assert.deepEqual(a.metrica('RetrasoEnvio'), [0]);
  // La misma carga otra vez no duplica (Inv-REC-03).
  await a.disparar(cita.cita_id, 'dia_antes');
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('AC-3: el de 2 horas antes sale aunque la cita ya esté confirmada', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar('Cita: Laura Gómez, 3000000150, tinte, 01/12/2026, 3:00 pm');
  const item = [...a.tabla.items.values()].find((i) => i.cita_id === cita.cita_id && i.sk.startsWith('CITA#'));
  item.estado = 'confirmada';
  a.en(T('13:00:00'));
  await a.disparar(cita.cita_id, 'dos_horas_antes');
  const msgs = await a.enviados(CLIENTA);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].texto, TEXTO_2);
  assert.equal((await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dos_horas_antes').estado, 'enviado');
});

test('AC-4: registrada a las 8:00 pm del día anterior, sale solo el de 2 horas antes', async () => {
  const a = armarH8({ ahora: T('20:00:00') });
  const cita = await a.registrar('Cita: Laura Gómez, 3000000150, tinte, 02/12/2026, 3:00 pm');
  assert.deepEqual((await a.recordatorios(cita.cita_id)).map((r) => r.tipo), ['dos_horas_antes']);
  assert.equal([...a.programador.tareas.keys()].filter((n) => n.startsWith('rec-')).length, 1);
  assert.deepEqual((await a.eventos('CitaRegistrada'))[0].datos.recordatorios_programados, ['dos_horas_antes']);
  a.en(T('13:00:00', '2026-12-02'));
  await a.disparar(cita.cita_id, 'dos_horas_antes');
  a.en(T('13:02:00', '2026-12-02'));
  await a.vigilar();
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('AC-4: si ya no queda ninguno a tiempo, no se crea ninguno y R-01 es igual', async () => {
  const a = armarH8({ ahora: T('14:30:00') });
  const cita = await a.registrar('Cita: Laura Gómez, 3000000150, tinte, 01/12/2026, 3:00 pm');
  assert.deepEqual(await a.recordatorios(cita.cita_id), []);
  assert.equal([...a.programador.tareas.keys()].filter((n) => n.startsWith('rec-')).length, 0);
  assert.ok((await a.enviados(DUENA))[0].texto.endsWith('Le enviaremos los recordatorios.'));
});

test('AC-5: una cita cancelada no recibe recordatorios aunque las tareas y el vigilante corran', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  await a.escribir('Cancelar: Laura Gómez, 05/12/2026, 3:00 pm');
  assert.ok((await a.enviados(DUENA)).some((m) => m.codigo === 'R-08'));
  assert.deepEqual((await a.recordatorios(cita.cita_id)).map((r) => r.estado), ['omitido', 'omitido']);
  assert.deepEqual((await a.eventos('RecordatorioOmitido')).map((e) => e.datos.motivo), ['cita_cancelada', 'cita_cancelada']);
  assert.equal([...a.programador.tareas.keys()].filter((n) => n.startsWith('rec-')).length, 0);
  for (const [t, tipo] of [[T('18:00:00', '2026-12-04'), 'dia_antes'], [T('13:00:00', '2026-12-05'), 'dos_horas_antes']]) {
    a.en(t);
    await a.disparar(cita.cita_id, tipo);
    await a.vigilar();
  }
  assert.equal((await a.enviados(CLIENTA)).length, 0);
});

test('AC-5: si borrar tareas y marcar omitido fallan, el emisor verifica la cita y no envía', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.programador.fallarBorrar = true;
  const original = a.repo.listarRecordatoriosDeCita;
  a.repo.listarRecordatoriosDeCita = async () => ({ ok: false, error: { codigo: 'error_almacen' } });
  await a.escribir('Cancelar: Laura Gómez, 05/12/2026, 3:00 pm');
  a.repo.listarRecordatoriosDeCita = original;
  a.en(T('18:00:00', '2026-12-04'));
  const r = await a.disparar(cita.cita_id, 'dia_antes');
  assert.equal(r.resultado, 'omitido');
  assert.equal((await a.enviados(CLIENTA)).length, 0);
});

test('AC-6: falla pasajera dos veces, sale una sola vez a los 2 minutos por el vigilante', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.fallas.push('transitorio', 'transitorio');
  a.en(T('18:00:00', '2026-12-04'));
  assert.equal((await a.disparar(cita.cita_id, 'dia_antes')).resultado, 'reintentar');
  a.en(T('18:01:00', '2026-12-04'));
  await a.vigilar();
  a.en(T('18:02:00', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.enviados(CLIENTA)).length, 1);
  const rec = (await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dia_antes');
  assert.equal(rec.estado, 'enviado');
  assert.equal(rec.retraso_s, 120);
  assert.equal(rec.via, 'vigilante');
  assert.equal(rec.intentos.length, 3);
  assert.ok(rec.intentos.every((i) => !('detalle' in i)));
  assert.deepEqual(a.metrica('RetrasoEnvio'), [120]);
  assert.ok(a.metrica('Latido').length >= 2);
  // RF-12: la historia de la cita tiene los dos eventos.
  const tipos = (await a.eventos()).filter((e) => e.cita_id === cita.cita_id).map((e) => e.tipo);
  assert.ok(tipos.includes('CitaRegistrada') && tipos.includes('RecordatorioEnviado'));
});

test('AC-6: emisor y vigilante a la vez reservan una sola vez', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.en(T('18:01:00', '2026-12-04'));
  await Promise.all([a.disparar(cita.cita_id, 'dia_antes'), a.vigilar()]);
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('AC-6: el de 2 horas antes que no se recupera en 5 minutos queda incumplido', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.fallas.push(...Array(10).fill('transitorio'));
  a.en(T('13:00:00', '2026-12-05'));
  await a.disparar(cita.cita_id, 'dos_horas_antes');
  for (const m of ['01', '02', '03', '04', '05', '06']) {
    a.en(T(`13:${m}:00`, '2026-12-05'));
    await a.vigilar();
  }
  const rec = (await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dos_horas_antes');
  assert.equal(rec.estado, 'incumplido');
  assert.equal((await a.eventos('RecordatorioIncumplido')).filter((e) => e.datos.tipo === 'dos_horas_antes').length, 1);
  assert.ok(a.metrica('RetrasoEnvio').some((v) => v >= 300));
  assert.equal((await a.enviados(CLIENTA)).length, 0);
});

test('AC-6: el del día antes se reintenta cada 5 minutos y sale tarde', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.fallas.push(...Array(6).fill('transitorio'));
  a.en(T('18:00:00', '2026-12-04'));
  await a.disparar(cita.cita_id, 'dia_antes');
  for (const m of ['01', '02', '03', '04', '05', '06', '10']) {
    a.en(T(`18:${m}:00`, '2026-12-04'));
    await a.vigilar();
  }
  const rec = (await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dia_antes');
  assert.equal(rec.estado, 'enviado_tarde');
  assert.equal(rec.retraso_s, 600);
  assert.deepEqual(a.metrica('RetrasoEnvio'), [600]);
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('error permanente: no entregable, sin reintento', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  a.fallas.push('permanente');
  a.en(T('18:00:00', '2026-12-04'));
  assert.equal((await a.disparar(cita.cita_id, 'dia_antes')).resultado, 'no_entregable');
  a.en(T('18:01:00', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.enviados(CLIENTA)).length, 0);
  assert.equal((await a.eventos('MensajeNoEntregado'))[0].datos.origen, 'rechazo_envio');
  assert.deepEqual(a.metrica('MensajesNoEntregados'), [1]);
});

test('tarea perdida o sin programador: el vigilante lo envía pasado el margen de 60 s', async () => {
  const a = armarH8({ ahora: T('08:00:00'), programador: programadorNulo });
  const cita = await a.registrar(SABADO);
  assert.equal(a.registros('programacion_fallida').filter((r) => r.correlacion_id.startsWith('rec-')).length, 2);
  a.en(T('18:00:59', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.enviados(CLIENTA)).length, 0);
  a.en(T('18:01:00', '2026-12-04'));
  await a.vigilar();
  assert.equal((await a.enviados(CLIENTA)).length, 1);
  assert.equal((await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dia_antes').via, 'vigilante');
});

test('envío apagado en el salón: omitido con motivo envio_apagado', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  const cita = await a.registrar(SABADO);
  const salon = [...a.tabla.items.values()].find((i) => i.sk === 'SALON' && i.pk.startsWith('SALON#'));
  salon.envio_activo = false;
  a.en(T('18:00:00', '2026-12-04'));
  assert.equal((await a.disparar(cita.cita_id, 'dia_antes')).resultado, 'omitido');
  assert.equal((await a.eventos('RecordatorioOmitido'))[0].datos.motivo, 'envio_apagado');
});

test('handler: tarea periódica publica Latido; evento desconocido no lanza', async () => {
  const a = armarH8({ ahora: T('08:00:00') });
  await a.vigilar();
  assert.deepEqual(a.metrica('Latido'), [1]);
  assert.equal(a.registros('latido_vigilante').length, 1);
  assert.equal((await a.handler({ otro: 1 })).resultado, 'ignorado');
  assert.equal(a.registros('evento_desconocido')[0].nivel, 'WARN');
});
