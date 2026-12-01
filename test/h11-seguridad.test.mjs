import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH11, conRecordatorio, CITA, CLIENTA, DUENA, T } from './apoyo/h11.mjs';
import { crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAvisarDuena } from '../src/respuestas/avisar-duena.mjs';

const OTRA = '+573000000160';
const log = { info() {}, warn() {}, error() {} };

test('dos salones: el aviso va solo a la dueña del salón de la cita (security § 4.2)', async () => {
  const repo = crearRepositorioMemoria();
  const A = (await repo.altaSalonSiNoExiste({ numero_duena: '+573000000001', nombre_salon: 'A', envio_activo: true })).valor.salon;
  const B = (await repo.altaSalonSiNoExiste({ numero_duena: '+573000000002', nombre_salon: 'B', envio_activo: false })).valor.salon;
  const destinos = [];
  const canal = { async enviarPlantilla(p) { destinos.push(p); return { ok: true, valor: { mensaje_id: 'emu.s1' } }; } };
  const { avisar } = crearAvisarDuena({ repo, canal, log, reloj: () => new Date('2026-12-04T18:30:00-05:00') });
  const cita = { cita_id: '01JCITAB000000000000000000', salon_id: B.salon_id, nombre_clienta: 'Laura Gómez', servicio: 'tinte', inicio: '2026-12-05T15:00:00-05:00', telefono: '+573000000001' };
  assert.equal((await avisar({ cita, evento: 'CitaCanceladaPorLaClienta', respuesta_id: 'emu.r1' })).resultado, 'enviado');
  assert.deepEqual(destinos.map((p) => p.destino), ['+573000000002']);
  assert.deepEqual(destinos[0].referencia, { salon_id: B.salon_id, cita_id: cita.cita_id, tipo_mensaje: 'aviso_a_duena' });
  assert.notEqual(A.salon_id, B.salon_id);
});

test('un salón sin número de dueña no envía y queda WARN aviso_sin_destino', async () => {
  const repo = crearRepositorioMemoria();
  const avisos = [];
  const canal = { async enviarPlantilla() { assert.fail('no envía'); } };
  const { avisar } = crearAvisarDuena({ repo, canal, log: { ...log, warn: (e) => avisos.push(e) } });
  const cita = { cita_id: '01JCITAC000000000000000000', salon_id: 'NOEXISTE', nombre_clienta: 'L', servicio: 's', inicio: '2026-12-05T15:00:00-05:00' };
  assert.equal((await avisar({ cita, evento: 'CitaReconfirmada', respuesta_id: 'emu.r2' })).resultado, 'sin_destino');
  assert.deepEqual(avisos, ['aviso_sin_destino']);
});

test('un número desconocido que escribe "cancelo" no avisa a nadie', async () => {
  const { a } = await conRecordatorio();
  await a.responder('cancelo', { telefono: OTRA });
  assert.deepEqual(await a.avisosA(DUENA), []);
});

test('responde_a ajeno: otra clienta no cancela la cita ni avisa a su dueña', async () => {
  const a = armarH11();
  const citaA = await a.registrar(CITA);
  const msgA = await a.enviarRecordatorio(citaA.cita_id);
  await a.registrar('Cita: Sofía Paz, 3000000160, corte, 06/12/2026, 3:00 pm');
  a.en(T('18:30:00', '2026-12-04'));
  await a.responder('cancelo', { responde_a: msgA, telefono: OTRA });
  assert.equal((await a.cita(citaA.cita_id)).estado, 'guardada');
  assert.deepEqual(await a.avisosA(DUENA), []);
});

test('registros, eventos y avisos guardados sin datos personales; la clienta no recibe el aviso', async () => {
  const { a, cita_id } = await conRecordatorio();
  const desde = a.lineas.length;
  await a.responder('cancelo');
  await a.responder('sí');
  const eventos = (await a.eventos()).filter((e) => ['AvisoDeCancelacionEnviado', 'CitaCanceladaPorLaClienta', 'CitaReconfirmada'].includes(e.tipo));
  const avisos = await a.avisos(cita_id);
  const datos = JSON.stringify([a.lineas.slice(desde), eventos, avisos]);
  for (const prohibido of ['Laura', 'Gómez', 'tinte', '3000000150', '3000000001', 'cancelo']) assert.ok(!datos.includes(prohibido), prohibido);
  const [r] = a.registros('AvisoDeCancelacionEnviado');
  for (const campo of ['correlacion_id', 'cita_id', 'salon_id', 'tipo', 'secuencia']) assert.ok(r[campo], campo);
  for (const av of avisos) for (const campo of ['cita_id', 'salon_id', 'tipo', 'secuencia', 'respuesta_id', 'mensaje_salida_id']) assert.ok(av[campo], campo);
  assert.equal((await a.enviados(CLIENTA)).length, 1);
});

test('falla del canal: el detalle del proveedor no llega a registros, eventos ni al aviso', async () => {
  const { a, cita_id } = await conRecordatorio();
  a.fallas.push('permanente');
  const desde = a.lineas.length;
  await a.responder('cancelo');
  const datos = JSON.stringify([a.lineas.slice(desde), await a.eventos('MensajeNoEntregado'), await a.avisos(cita_id)]);
  for (const prohibido of ['Laura', 'tinte', '3000000150']) assert.ok(!datos.includes(prohibido), prohibido);
});
