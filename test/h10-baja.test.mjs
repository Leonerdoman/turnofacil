import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH10, cliente, citaPara, DUENA, DUENA2, T } from './apoyo/h10.mjs';
import { TEXTOS } from '../src/procesador/respuestas.mjs';
import { crearProcesador } from '../src/procesador/procesador.mjs';
import { crearCanalEmulado } from '../src/canal/canal-emulado.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';

const crearLogNulo = () => ({ info() {}, warn() {}, error() {} });

const R20 = 'Listo, no te enviaremos más recordatorios de ningún salón que use TurnoFácil.';

test('AC-1 · "No más!!" da de baja y la clienta recibe solo R-20', async () => {
  const a = armarH10();
  const tel = cliente(60);
  const { cita_id } = await a.registrar(citaPara(60));
  await a.escribe(tel, 'No más!!');
  const enviados = await a.enviados(tel);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].codigo, 'R-20');
  assert.equal(enviados[0].texto, R20);
  assert.equal(enviados[0].tipo_mensaje, 'mensaje_baja');
  const c = await a.contacto(tel);
  assert.equal(c.condicion, 'dada_de_baja');
  assert.equal(c.dada_de_baja_en, T('10:00:00').replace('T10:00:00', 'T10:00:00.000'));
  const [e] = await a.eventosContacto(tel);
  assert.equal(e.tipo, 'ClientaDadaDeBaja');
  assert.equal(e.salon_id, null);
  assert.equal(e.cita_id, null);
  assert.equal(e.datos.telefono_seudonimo, c.telefono_seudonimo);
  assert.equal((await a.cita(cita_id)).estado, 'guardada');
  const [r] = a.registros('ClientaDadaDeBaja');
  assert.equal(r.resultado, 'dada_de_baja');
  assert.equal(r.r20_enviado, true);
  assert.equal(r.componente ?? 'procesador', 'procesador');
  assert.ok(r.correlacion_id.startsWith('emu.'));
});

for (const [i, texto] of ['stop', 'STOP 🙏', 'No mas', 'no más.'].entries()) {
  test(`AC-1 · "${texto}" también da de baja`, async () => {
    const a = armarH10();
    const tel = cliente(61 + i);
    await a.registrar(citaPara(61 + i));
    await a.escribe(tel, texto);
    assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
    assert.equal((await a.contacto(tel)).condicion, 'dada_de_baja');
  });
}

test('AC-2 · cita nueva de una clienta dada de baja: R-01b, sin recordatorios, con cierre', async () => {
  const a = armarH10();
  const tel = cliente(65);
  await a.registrar(citaPara(65));
  await a.escribe(tel, 'STOP');
  a.en(T('10:05:00'));
  const cita = await a.registrar(citaPara(65, { dia: '12/12/2026' }));
  const [resp] = await a.enviados(DUENA);
  assert.equal(resp.codigo, 'R-01b');
  assert.equal(resp.texto, 'Listo ✅ Cita guardada: Laura Gómez · tinte · sáb 12/12 · 3:00 p. m. Ojo: esta clienta pidió no recibir mensajes, así que no le enviaremos recordatorios.');
  assert.equal(cita.clienta_dada_de_baja_al_registrar, true);
  assert.equal((await a.recordatorios(cita.cita_id)).length, 0);
  const tareas = [...a.programador.tareas.keys()];
  assert.equal(tareas.some((n) => n.startsWith(`rec-${cita.cita_id}`)), false);
  assert.ok(tareas.includes(`cierre-${cita.cita_id}`));
  const ev = (await a.eventos('CitaRegistrada')).find((e) => e.cita_id === cita.cita_id);
  assert.equal(ev.datos.clienta_dada_de_baja, true);
  assert.deepEqual(ev.datos.recordatorios_programados, []);
  const reg = a.registros('CitaRegistrada').at(-1);
  assert.equal(reg.clienta_dada_de_baja, true);
  assert.equal(reg.codigo_respuesta, 'R-01b');
  // Cierre con motivo baja.
  a.en(T('15:00:00', '2026-12-12'));
  await a.cerrar(cita.cita_id);
  const motivo = (await a.eventos('CitaQuedoSinConfirmar')).find((e) => e.cita_id === cita.cita_id).datos.motivo;
  assert.equal(motivo, 'baja');
});

test('AC-2 · tras la aclaración de hora también responde R-01b', async () => {
  const a = armarH10();
  const tel = cliente(66);
  await a.registrar(citaPara(66));
  await a.escribe(tel, 'stop');
  await a.escribir(citaPara(66, { dia: '12/12/2026', hora: '8' }));
  assert.equal((await a.enviados(DUENA))[0].codigo, 'R-13');
  a.en(T('10:01:00'));
  await a.escribir('noche');
  const resp = (await a.enviados(DUENA))[0];
  assert.equal(resp.codigo, 'R-01b');
  assert.match(resp.texto, /8:00 p\. m\. Ojo: esta clienta pidió no recibir mensajes/);
});

test('AC-3 · "baja" y "para" no dan de baja y la cita siguiente da R-01', async () => {
  const a = armarH10();
  const tel = cliente(67);
  await a.registrar(citaPara(67));
  await a.escribe(tel, 'baja');
  await a.escribe(tel, 'para');
  assert.equal((await a.enviados(tel)).length, 0);
  assert.equal((await a.contacto(tel)).condicion, 'activa');
  assert.equal(a.registros('RespuestaNoEntendida').length, 2);
  assert.equal(a.registros('ClientaDadaDeBaja').length, 0);
  await a.registrar(citaPara(67, { dia: '12/12/2026' }));
  const resp = (await a.enviados(DUENA))[0];
  assert.equal(resp.codigo, 'R-01');
  assert.ok(resp.texto.endsWith('Le enviaremos los recordatorios.'));
});

test('AC-4 · tras la baja la cita queda en "Sin confirmar"', async () => {
  const a = armarH10();
  const tel = cliente(68);
  await a.registrar(citaPara(68));
  await a.escribe(tel, 'stop');
  const vista = await a.vistaDel('05/12/2026');
  assert.equal(vista.cantidad_sin_confirmar, 1);
  assert.equal(vista.cantidad_confirmadas, 0);
  const texto = (await a.enviados(DUENA))[0].texto;
  assert.match(texto, /Confirmadas:\n— ninguna/);
  assert.match(texto, /Sin confirmar:\n3:00 p\. m\. · Laura Gómez · tinte/);
});

test('AC-4 · una cita confirmada sigue confirmada tras la baja (Inv-CON-04)', async () => {
  const a = armarH10();
  const tel = cliente(69);
  const { cita_id } = await a.registrar(citaPara(69));
  await a.enviarRecordatorio(cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  await a.escribe(tel, 'sí');
  await a.escribe(tel, 'stop');
  assert.equal((await a.cita(cita_id)).estado, 'confirmada');
  assert.equal((await a.contacto(tel)).condicion, 'dada_de_baja');
  assert.equal((await a.vistaDel('05/12/2026')).cantidad_confirmadas, 1);
});

// AC-5 solo se comprueba aquí: dos salones en memoria y reloj fijo (no en el ambiente desplegado).
async function dosSalones() {
  const a = armarH10();
  await a.sembrarSegundoSalon();
  const tel = cliente(70);
  const c1 = await a.registrar(citaPara(70));
  await a.registrarComo(DUENA2, citaPara(70, { hora: '6:00 pm' }));
  const c2 = await a.ultimaCita(DUENA2);
  assert.equal((await a.enviados(DUENA2))[0].codigo, 'R-01');
  assert.equal((await a.recordatorios(c1.cita_id)).length, 2);
  assert.equal((await a.recordatorios(c2.cita_id)).length, 2);
  await a.escribe(tel, 'stop');
  return { a, tel, c1, c2 };
}

test('AC-5 · ningún salón envía recordatorios a la clienta dada de baja (tareas)', async () => {
  const { a, tel, c1, c2 } = await dosSalones();
  a.en(T('18:00:00', '2026-12-04'));
  await a.disparar(c1.cita_id, 'dia_antes');
  await a.disparar(c2.cita_id, 'dia_antes');
  a.en(T('13:00:00', '2026-12-05'));
  await a.disparar(c1.cita_id, 'dos_horas_antes');
  a.en(T('16:00:00', '2026-12-05'));
  await a.disparar(c2.cita_id, 'dos_horas_antes');
  for (const c of [c1, c2]) for (const r of await a.recordatorios(c.cita_id)) assert.equal(r.estado, 'omitido_por_baja');
  const omitidos = [...await a.eventosDelSalon(DUENA, 'RecordatorioOmitido'), ...await a.eventosDelSalon(DUENA2, 'RecordatorioOmitido')];
  assert.equal(omitidos.length, 4);
  for (const e of omitidos) assert.equal(e.datos.motivo, 'clienta_dada_de_baja');
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
  // Cierre con motivo baja en los dos salones.
  a.en(T('18:00:00', '2026-12-05'));
  await a.cerrar(c1.cita_id);
  await a.cerrar(c2.cita_id);
  for (const d of [DUENA, DUENA2]) {
    assert.equal((await a.eventosDelSalon(d, 'CitaCerrada'))[0].datos.estado_final, 'sin_confirmar');
    assert.equal((await a.eventosDelSalon(d, 'CitaQuedoSinConfirmar'))[0].datos.motivo, 'baja');
  }
});

test('AC-5 · por el vigilante tampoco sale ningún recordatorio', async () => {
  const { a, tel, c1, c2 } = await dosSalones();
  a.en(T('18:01:30', '2026-12-04'));
  await a.vigilar();
  for (const c of [c1, c2]) assert.equal((await a.recordatorios(c.cita_id)).find((r) => r.tipo === 'dia_antes').estado, 'omitido_por_baja');
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
});

test('AC-5 · cita registrada después de la baja en el segundo salón: nada que enviar', async () => {
  const { a, tel } = await dosSalones();
  a.en(T('10:05:00'));
  await a.registrarComo(DUENA2, citaPara(70, { dia: '06/12/2026' }));
  assert.equal((await a.enviados(DUENA2))[0].codigo, 'R-01b');
  const c3 = await a.ultimaCita(DUENA2);
  assert.equal((await a.recordatorios(c3.cita_id)).length, 0);
  for (const t of ['18:01:30|2026-12-04', '13:01:30|2026-12-05', '16:01:30|2026-12-05', '18:01:30|2026-12-05', '13:01:30|2026-12-06', '15:01:30|2026-12-06']) {
    const [h, d] = t.split('|');
    a.en(T(h, d));
    await a.vigilar();
  }
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
});

test('VT · baja repetida: dos R-20, un solo ClientaDadaDeBaja y registro baja_repetida', async () => {
  const a = armarH10();
  const tel = cliente(72);
  await a.registrar(citaPara(72));
  const antes = (await a.contacto(tel));
  await a.escribe(tel, 'stop');
  const primera = (await a.contacto(tel)).dada_de_baja_en;
  a.en(T('11:00:00'));
  await a.escribe(tel, 'stop');
  assert.equal(antes.condicion, 'activa');
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20', 'R-20']);
  assert.equal((await a.eventosContacto(tel)).length, 1);
  assert.equal(a.registros('baja_repetida').length, 1);
  assert.equal((await a.contacto(tel)).dada_de_baja_en, primera);
});

test('VT · idempotencia: el mismo mensaje_id procesado dos veces da un solo R-20', async () => {
  const a = armarH10();
  const tel = cliente(73);
  await a.registrar(citaPara(73));
  const canal = crearCanalEmulado({ almacen: crearAlmacenEmuladoMemoria(a.tabla), reloj: () => new Date(a.reloj.ahora) });
  const procesador = crearProcesador({ repo: a.repo, canal, log: crearLogNulo(), reloj: () => new Date(a.reloj.ahora) });
  const msg = { version: 1, mensaje_id: 'emu.01JZZZZZZZZZZZZZZZZZZZZZZZ', telefono_remitente: tel, recibido_en: T('10:00:00'), texto: 'stop', responde_a: null };
  assert.equal((await procesador.procesar(msg)).ok, true);
  assert.equal((await procesador.procesar(msg)).valor.resultado, 'ya_procesado');
  assert.equal((await a.enviados(tel)).length, 1);
  assert.equal((await a.eventosContacto(tel)).length, 1);
});

test('VT · ningún mensaje de la clienta la reactiva', async () => {
  const a = armarH10();
  const tel = cliente(74);
  await a.registrar(citaPara(74));
  await a.escribe(tel, 'stop');
  for (const t of ['sí', 'confirmo', 'hola']) await a.escribe(tel, t);
  assert.equal((await a.contacto(tel)).condicion, 'dada_de_baja');
  assert.deepEqual((await a.enviados(tel)).map((m) => m.codigo), ['R-20']);
});

test('R-20 y R-01b están en el catálogo con el texto del contrato', () => {
  assert.equal(TEXTOS['R-20'], R20);
  assert.ok(TEXTOS['R-01b'].endsWith('Ojo: esta clienta pidió no recibir mensajes, así que no le enviaremos recordatorios.'));
});
