import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { crearRepositorio } from '../src/datos/repositorio.mjs';

// Prueba de contrato del puerto Repositorio (subconjunto de H1). El adaptador DynamoDB
// usa el mismo repositorio sobre otra tabla; sin AWS solo se ejecuta la de memoria.
function contratoRepositorio(nombre, crear) {
  test(`${nombre}: alta de salón idempotente y búsqueda por número`, async () => {
    const repo = crear();
    const datos = { numero_duena: '+573000000001', nombre_salon: 'S', envio_activo: true };
    const a = await repo.altaSalonSiNoExiste(datos);
    const b = await repo.altaSalonSiNoExiste(datos);
    assert.equal(a.ok, true);
    assert.equal(a.valor.creado, true);
    assert.equal(b.valor.creado, false);
    assert.equal(b.valor.salon.salon_id, a.valor.salon.salon_id);
    const encontrado = await repo.buscarSalonPorNumero('+573000000001');
    assert.equal(encontrado.valor.salon_id, a.valor.salon.salon_id);
    assert.equal(encontrado.valor.nombre_salon, 'S');
    assert.equal((await repo.buscarSalonPorNumero('+573000000901')).valor, null);
  });

  test(`${nombre}: mensaje procesado una sola vez`, async () => {
    const repo = crear();
    assert.equal((await repo.registrarMensajeProcesado('emu.1')).valor, 'nuevo');
    assert.equal((await repo.registrarMensajeProcesado('emu.1')).valor, 'ya_procesado');
  });

  test(`${nombre}: eventos de auditoría solo se agregan`, async () => {
    const repo = crear();
    await repo.agregarEvento({ salon_id: 'X', tipo: 'alta_salon', operador: 'o', motivo: 'm' });
    await repo.agregarEvento({ salon_id: 'X', tipo: 'alta_salon', operador: 'o', motivo: 'm' });
    const r = await repo.listarEventos('X');
    assert.equal(r.valor.length, 2);
    assert.equal(r.valor[0].tipo, 'alta_salon');
  });
  test(`${nombre}: guardarCita es única por salón, teléfono e inicio (Inv-CIT-04)`, async () => {
    const repo = crear();
    const cita = (salon_id, telefono, inicio, cita_id) => ({
      cita_id, salon_id, nombre_clienta: 'Laura', telefono, servicio: 'tinte', inicio, estado: 'guardada',
      ultima_respuesta_valida: null, registrada_en: '2026-12-01T10:00:00.000-05:00',
      clienta_dada_de_baja_al_registrar: false, datos_borrados: false,
    });
    const tel = '+573000000101';
    const inicio = '2105-03-15T15:00:00-05:00';
    const op = { telefono_seudonimo: 'abc123' };
    assert.deepEqual(await repo.guardarCita(cita('A', tel, inicio, 'c1'), op), { ok: true, valor: 'ok' });
    assert.deepEqual(await repo.guardarCita(cita('A', tel, inicio, 'c2'), op), { ok: true, valor: 'duplicada' });
    assert.equal((await repo.guardarCita(cita('B', tel, inicio, 'c3'), op)).valor, 'ok');
    assert.equal((await repo.guardarCita(cita('A', tel, '2105-03-15T16:00:00-05:00', 'c4'), op)).valor, 'ok');
    const citas = (await repo.listarCitas('A')).valor;
    assert.deepEqual(citas.map((c) => c.cita_id).sort(), ['c1', 'c4']);
    assert.equal(citas[0].version, 1);
    assert.equal(citas[0].telefono, tel);
  });

  test(`${nombre}: Contacto de clienta por seudónimo, único y sin datos personales (H5)`, async () => {
    const repo = crear();
    assert.deepEqual(await repo.buscarContactoClienta('abc'), { ok: true, valor: null });
    assert.deepEqual(await repo.asegurarContactoClienta('abc'), { ok: true, valor: 'creado' });
    assert.deepEqual(await repo.asegurarContactoClienta('abc'), { ok: true, valor: 'existente' });
    const c = (await repo.buscarContactoClienta('abc')).valor;
    assert.equal(c.telefono_seudonimo, 'abc');
    assert.equal(c.condicion, 'activa');
    assert.deepEqual(Object.keys(c).sort(), ['condicion', 'creado_en', 'telefono_seudonimo']);
  });

  test(`${nombre}: buscar citas para cancelar por inicio exacto y actualizar por versión`, async () => {
    const repo = crear();
    const base = { salon_id: 'S1', nombre_clienta: 'Marta', telefono: '+573000000130', servicio: 'uñas', estado: 'guardada' };
    const inicio = '2105-03-20T14:00:00-05:00';
    await repo.guardarCita({ ...base, cita_id: 'C1', inicio }, { telefono_seudonimo: 'aa' });
    await repo.guardarCita({ ...base, cita_id: 'C2', inicio: '2105-03-20T15:30:00-05:00' }, { telefono_seudonimo: 'aa' });
    await repo.guardarCita({ ...base, cita_id: 'C3', salon_id: 'S2', inicio }, { telefono_seudonimo: 'aa' });
    await repo.guardarCita({ ...base, cita_id: 'C4', inicio, estado: 'cancelada_duena' }, { telefono_seudonimo: 'bb' });
    const r = await repo.buscarCitasParaCancelar({ salon_id: 'S1', inicio });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.map((x) => [x.cita.cita_id, x.telefono_seudonimo]), [['C1', 'aa']]);
    assert.equal(r.valor[0].cita.pk, undefined);
    const { cita } = r.valor[0];
    const nueva = { ...cita, estado: 'cancelada_duena' };
    assert.deepEqual(await repo.actualizarCita(nueva, { version_esperada: 1, telefono_seudonimo: 'aa' }), { ok: true, valor: 'ok' });
    assert.equal((await repo.actualizarCita({ ...cita, estado: 'confirmada' }, { version_esperada: 1, telefono_seudonimo: 'aa' })).valor, 'conflicto');
    const [guardada] = (await repo.listarCitas('S1')).valor.filter((c) => c.cita_id === 'C1');
    assert.equal(guardada.estado, 'cancelada_duena');
    assert.equal(guardada.version, 2);
    assert.deepEqual((await repo.buscarCitasParaCancelar({ salon_id: 'S1', inicio })).valor, []);
  });

}

test('memoria: asegurar no pisa un Contacto dado de baja y la clave es por seudónimo', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  await tabla.put({ pk: 'CONTACTO#xyz', sk: 'CONTACTO', telefono_seudonimo: 'xyz', condicion: 'dada_de_baja' });
  assert.equal((await repo.asegurarContactoClienta('xyz')).valor, 'existente');
  assert.equal((await repo.buscarContactoClienta('xyz')).valor.condicion, 'dada_de_baja');
  tabla.fallar = true;
  assert.equal((await repo.asegurarContactoClienta('xyz')).error.codigo, 'error_almacen');
  assert.equal((await repo.buscarContactoClienta('xyz')).error.codigo, 'error_almacen');
});

contratoRepositorio('memoria', () => crearRepositorioMemoria());

test('errores del almacén salen como resultado tipado, sin excepción', async () => {
  const tabla = crearTablaMemoria();
  tabla.fallar = true;
  const repo = crearRepositorio({ tabla });
  const r = await repo.buscarSalonPorNumero('+573000000001');
  assert.deepEqual(r, { ok: false, error: { codigo: 'error_almacen', detalle: 'no se pudo acceder al almacén' } });
});

test('almacén emulado: del más reciente al más antiguo, filtro desde y límite', async () => {
  const almacen = crearAlmacenEmuladoMemoria();
  const base = { destino: '+573000000001', forma: 'texto', codigo: 'R-06', plantilla: null, variables: null, texto: 't', tipo_mensaje: 'respuesta_duena', cita_id: null };
  await almacen.guardarEnvio({ ...base, mensaje_id: 'emu.A', enviado_en: '2026-11-25T10:00:00.000-05:00' });
  await almacen.guardarEnvio({ ...base, mensaje_id: 'emu.B', enviado_en: '2026-11-25T10:00:05.000-05:00' });
  const todos = await almacen.listarEnvios({ destino: '+573000000001', limite: 20 });
  assert.deepEqual(todos.valor.map((m) => m.mensaje_id), ['emu.B', 'emu.A']);
  assert.equal(todos.valor[0].destino, undefined);
  assert.equal(todos.valor[0].vence_en, undefined);
  const desde = await almacen.listarEnvios({ destino: '+573000000001', desde: '2026-11-25T15:00:01Z', limite: 20 });
  assert.deepEqual(desde.valor.map((m) => m.mensaje_id), ['emu.B']);
  const uno = await almacen.listarEnvios({ destino: '+573000000001', limite: 1 });
  assert.equal(uno.valor.length, 1);
  assert.deepEqual((await almacen.listarEnvios({ destino: '+573000000150', limite: 20 })).valor, []);
});

test('almacén emulado: no devuelve envíos vencidos (7 días)', async () => {
  const almacen = crearAlmacenEmuladoMemoria();
  await almacen.guardarEnvio({ destino: '+573000000001', mensaje_id: 'emu.V', enviado_en: '2026-11-01T10:00:00.000-05:00', forma: 'texto', texto: 't' });
  const r = await almacen.listarEnvios({ destino: '+573000000001', limite: 20, ahora: new Date('2026-11-25T15:00:00Z') });
  assert.deepEqual(r.valor, []);
});

test('clave de la cita sin teléfono ni nombre, y error_almacen al guardar', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const c = { cita_id: 'c1', salon_id: 'A', nombre_clienta: 'Laura', telefono: '+573000000101', servicio: 't', inicio: '2105-03-15T15:00:00-05:00' };
  await repo.guardarCita(c, { telefono_seudonimo: 'seud' });
  const item = [...tabla.items.values()].find((i) => i.sk.startsWith('CITA#'));
  assert.equal(item.pk, 'SALON#A');
  assert.equal(item.sk, 'CITA#2105-03-15T15:00:00-05:00#seud');
  tabla.fallar = true;
  assert.equal((await repo.guardarCita({ ...c, cita_id: 'c2' }, { telefono_seudonimo: 'otro' })).error.codigo, 'error_almacen');
});

test('aclaración pendiente: guardar, reemplazar, cerrar sin datos personales y aislada por salón', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorio({ tabla });
  const base = { salon_id: 'S1', nombre_clienta: 'Laura', telefono: '+573000000101', servicio: 'tinte', fecha: '2105-03-15', hora_ambigua: 8, minutos: 0, mensaje_origen: 'emu.1', creada_en: '2026-12-01T10:00:00.000-05:00', vence_en: '2026-12-01T10:30:00.000-05:00' };
  assert.equal((await repo.leerAclaracion('S1')).valor, null);
  assert.equal((await repo.guardarAclaracion(base)).ok, true);
  const leida = (await repo.leerAclaracion('S1')).valor;
  assert.equal(leida.nombre_clienta, 'Laura');
  assert.equal(leida.vence_en, base.vence_en);
  assert.equal(leida.estado, 'pendiente');
  await repo.guardarAclaracion({ ...base, nombre_clienta: 'Ana', hora_ambigua: 9 });
  assert.equal((await repo.leerAclaracion('S1')).valor.nombre_clienta, 'Ana');
  assert.equal((await repo.leerAclaracion('S2')).valor, null);
  assert.equal((await repo.cerrarAclaracion('S1', 'resuelta')).ok, true);
  assert.equal((await repo.leerAclaracion('S1')).valor, null);
  const item = tabla.items.get('SALON#S1\u0000ACLARACION');
  assert.equal(item.motivo, 'resuelta');
  for (const k of ['nombre_clienta', 'telefono', 'servicio', 'fecha', 'hora_ambigua']) assert.equal(k in item, false, k);
  assert.ok(!/3000000101|Laura|Ana/.test(item.pk + item.sk));
  tabla.fallar = true;
  assert.equal((await repo.leerAclaracion('S1')).error.codigo, 'error_almacen');
  assert.equal((await repo.guardarAclaracion(base)).error.codigo, 'error_almacen');
});

test('listarCitasDelDia: solo ese día y ese salón, ordenadas por hora, con todos los estados', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorio({ tabla });
  const cita = (salon_id, inicio, estado = 'guardada') => ({ cita_id: `${salon_id}-${inicio}`, salon_id, nombre_clienta: 'X', telefono: '+573000000101', servicio: 'corte', inicio, estado });
  await repo.guardarCita(cita('S1', '2105-03-24T23:30:00-05:00'), { telefono_seudonimo: 'a' });
  await repo.guardarCita(cita('S1', '2105-03-24T09:00:00-05:00', 'cancelada_duena'), { telefono_seudonimo: 'b' });
  await repo.guardarCita(cita('S1', '2105-03-25T00:30:00-05:00'), { telefono_seudonimo: 'c' });
  await repo.guardarCita(cita('S2', '2105-03-24T10:00:00-05:00'), { telefono_seudonimo: 'd' });
  const r = await repo.listarCitasDelDia({ salon_id: 'S1', dia: '2105-03-24' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor.map((c) => c.inicio), ['2105-03-24T09:00:00-05:00', '2105-03-24T23:30:00-05:00']);
  assert.deepEqual(r.valor.map((c) => c.estado), ['cancelada_duena', 'guardada']);
  assert.equal('pk' in r.valor[0], false);
  assert.deepEqual((await repo.listarCitasDelDia({ salon_id: 'S2', dia: '2105-03-25' })).valor, []);
  assert.equal((await repo.listarCitasDelDia({ salon_id: 'S1', dia: '2105-03' })).error.codigo, 'error_almacen');
  tabla.fallar = true;
  assert.equal((await repo.listarCitasDelDia({ salon_id: 'S1', dia: '2105-03-24' })).error.codigo, 'error_almacen');
});

// H9 · índices de respuesta, respuestas guardadas y agenda de cierres
test('H9 · índice por mensaje y último recordatorio del teléfono', async () => {
  const repo = crearRepositorioMemoria();
  await repo.registrarEnvioARespuesta({ mensaje_salida_id: 'emu.1', cita_id: 'A', tipo: 'dia_antes', telefono_seudonimo: 'S1', enviado_en: '2026-12-04T15:00:00-05:00' });
  await repo.registrarEnvioARespuesta({ mensaje_salida_id: 'emu.2', cita_id: 'B', tipo: 'dia_antes', telefono_seudonimo: 'S1', enviado_en: '2026-12-04T16:00:00-05:00' });
  assert.deepEqual((await repo.buscarRecordatorioPorMensaje('emu.1')).valor, { cita_id: 'A', tipo: 'dia_antes', telefono_seudonimo: 'S1' });
  assert.equal((await repo.buscarRecordatorioPorMensaje('emu.x')).valor, null);
  assert.equal((await repo.buscarUltimoRecordatorioDeTelefono('S1')).valor.cita_id, 'B');
  assert.equal((await repo.buscarUltimoRecordatorioDeTelefono('S2')).valor, null);
});

test('H9 · una respuesta por mensaje_id', async () => {
  const repo = crearRepositorioMemoria();
  const r = { mensaje_id: 'm1', cita_id: 'A', telefono_seudonimo: 'S1', clasificacion: 'confirma', recibida_en: '2026-12-04T18:00:00-05:00', aplicada: true };
  assert.equal((await repo.guardarRespuesta(r)).valor, 'guardada');
  assert.equal((await repo.guardarRespuesta(r)).valor, 'existente');
  assert.equal((await repo.listarRespuestasDeCita('A')).valor.length, 1);
});

test('H9 · cierres vencidos respetan el margen, el cambio de día y el estado', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const alta = async (cita_id, inicio, estado = 'guardada') => {
    await repo.guardarCita({ cita_id, salon_id: 'SAL', inicio, estado }, { telefono_seudonimo: cita_id });
    await repo.guardarReferenciaCita({ cita_id, salon_id: 'SAL', inicio, telefono_seudonimo: cita_id });
    await repo.guardarAgendaCierre({ cita_id, inicio });
  };
  await alta('A', '2026-12-04T23:30:00-05:00');
  await alta('B', '2026-12-05T00:00:00-05:00');
  await alta('C', '2026-12-05T00:00:00-05:00', 'cancelada_duena');
  const ids = async (ahora) => (await repo.listarCierresVencidos({ ahora: new Date(ahora), margen_s: 60 })).valor.map((c) => c.cita_id);
  assert.deepEqual(await ids('2026-12-05T00:00:30-05:00'), ['A']);
  assert.deepEqual(await ids('2026-12-05T00:01:00-05:00'), ['A', 'B']);
  tabla.fallar = true;
  assert.equal((await repo.listarCierresVencidos({ ahora: new Date() })).error.codigo, 'error_almacen');
  assert.equal((await repo.guardarRespuesta({ mensaje_id: 'x', cita_id: 'A', recibida_en: 'x' })).ok, false);
});

test('H10 memoria: marcarBaja marca, no repite, crea si falta y asegurar no la pisa', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  await repo.asegurarContactoClienta('s1');
  const activa = (await repo.buscarContactoClienta('s1')).valor;
  const baja = { ...activa, condicion: 'dada_de_baja', dada_de_baja_en: 'T1' };
  assert.equal((await repo.marcarBaja(baja)).valor, 'marcada');
  assert.equal((await repo.marcarBaja({ ...baja, dada_de_baja_en: 'T2' })).valor, 'ya_dada_de_baja');
  const leida = (await repo.buscarContactoClienta('s1')).valor;
  assert.equal(leida.condicion, 'dada_de_baja');
  assert.equal(leida.dada_de_baja_en, 'T1');
  assert.equal((await repo.asegurarContactoClienta('s1')).valor, 'existente');
  assert.equal((await repo.buscarContactoClienta('s1')).valor.condicion, 'dada_de_baja');

  assert.equal((await repo.marcarBaja({ telefono_seudonimo: 's2', condicion: 'dada_de_baja', dada_de_baja_en: 'T3', creado_en: 'T3' })).valor, 'marcada');
  assert.equal((await repo.buscarContactoClienta('s2')).valor.condicion, 'dada_de_baja');

  // Un contacto de H5 sin version también se marca.
  await tabla.put({ pk: 'CONTACTO#s3', sk: 'CONTACTO', telefono_seudonimo: 's3', condicion: 'activa', creado_en: 'T0' });
  assert.equal((await repo.marcarBaja({ telefono_seudonimo: 's3', condicion: 'dada_de_baja', dada_de_baja_en: 'T4', creado_en: 'T0' })).valor, 'marcada');
  assert.equal((await repo.buscarContactoClienta('s3')).valor.dada_de_baja_en, 'T4');

  tabla.fallar = true;
  assert.equal((await repo.marcarBaja(baja)).error.codigo, 'error_almacen');
});

test('H10 memoria: un evento sin cita queda en el historial del contacto, una sola vez', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const e = { tipo: 'ClientaDadaDeBaja', version: 1, salon_id: null, cita_id: null, telefono_seudonimo: 's1', causado_por: 'm1', clave_idempotencia: 'ClientaDadaDeBaja:m1', evento_id: 'E1', ocurrido_en: 'T1', datos: { telefono_seudonimo: 's1' } };
  assert.equal((await repo.agregarEvento(e)).ok, true);
  await repo.agregarEvento(e);
  const lista = (await repo.listarEventosDeContacto('s1')).valor;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].tipo, 'ClientaDadaDeBaja');
  assert.equal([...tabla.items.keys()].some((k) => k.startsWith('AUDITORIA#null')), false);
});

// H11: avisos a la dueña (S-DB-1).
const avisoBase = (respuesta_id, secuencia, tipo = 'cancelacion') => ({
  cita_id: '01JCITA00000000000000000000', salon_id: 'S1', respuesta_id, tipo, secuencia,
  estado: 'pendiente', intentos: [], creado_en: `2026-12-04T18:3${secuencia}:00-05:00`,
});

test('avisos: crearAviso es idempotente por respuesta y la secuencia sale de los previos', async () => {
  const repo = crearRepositorioMemoria();
  const a = await repo.crearAviso(avisoBase('emu.1', 1));
  const b = await repo.crearAviso({ ...avisoBase('emu.1', 2), estado: 'enviado' });
  assert.equal(a.valor.creado, true);
  assert.equal(b.valor.creado, false);
  assert.equal(b.valor.aviso.secuencia, 1);
  assert.equal(b.valor.aviso.estado, 'pendiente');
  await repo.crearAviso(avisoBase('emu.2', 2, 'reconfirmacion'));
  const lista = (await repo.listarAvisosDeCita('01JCITA00000000000000000000')).valor;
  assert.deepEqual(lista.map((x) => [x.secuencia, x.tipo]), [[1, 'cancelacion'], [2, 'reconfirmacion']]);
});

test('avisos: actualizarAviso con versión', async () => {
  const repo = crearRepositorioMemoria();
  const { aviso } = (await repo.crearAviso(avisoBase('emu.1', 1))).valor;
  assert.equal((await repo.actualizarAviso({ ...aviso, estado: 'enviado' }, { version_esperada: aviso.version })).valor, 'ok');
  assert.equal((await repo.actualizarAviso({ ...aviso, estado: 'no_entregado' }, { version_esperada: aviso.version })).valor, 'conflicto');
  assert.equal((await repo.leerAviso(aviso.cita_id, 'emu.1')).valor.estado, 'enviado');
});

test('avisos: la agenda respeta la hora, el cambio de día y solo devuelve los que siguen en reintentar', async () => {
  const repo = crearRepositorioMemoria();
  const cita_id = '01JCITA00000000000000000000';
  for (const [id, sec, prox] of [['emu.1', 1, '2026-12-04T23:59:50-05:00'], ['emu.2', 2, '2026-12-05T00:00:30-05:00'], ['emu.3', 3, '2026-12-05T00:00:05-05:00']]) {
    const { aviso } = (await repo.crearAviso(avisoBase(id, sec))).valor;
    await repo.actualizarAviso({ ...aviso, estado: 'reintentar', proximo_intento_en: prox }, { version_esperada: aviso.version });
    await repo.guardarAgendaAviso({ cita_id, respuesta_id: id, proximo_intento_en: prox });
  }
  const a3 = (await repo.leerAviso(cita_id, 'emu.3')).valor;
  await repo.actualizarAviso({ ...a3, estado: 'enviado' }, { version_esperada: a3.version });
  const lista = (await repo.listarAvisosPorReintentar({ ahora: new Date('2026-12-05T00:00:10-05:00') })).valor;
  assert.deepEqual(lista.map((x) => x.respuesta_id), ['emu.1']);
});

test('avisos: almacén caído → error_almacen', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  tabla.fallar = true;
  assert.equal((await repo.crearAviso(avisoBase('emu.1', 1))).error.codigo, 'error_almacen');
  assert.equal((await repo.listarAvisosPorReintentar({ ahora: new Date() })).error.codigo, 'error_almacen');
});
