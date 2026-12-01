import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarH8, CLIENTA } from './apoyo/h8.mjs';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearEmisor } from '../src/recordatorios/emisor.mjs';
import { crearLog } from '../src/comun/log.mjs';

const T = (hhmmss, dia) => `${dia}T${hhmmss}-05:00`;
const SABADO = 'Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 3:00 pm';
const PERSONALES = ['Laura', 'tinte', '3000000150', '+57', 'Hola '];

test('cargas, registros, métricas y eventos sin datos personales; intentos sin detalle', async () => {
  const a = armarH8({ ahora: T('08:00:00', '2026-12-01') });
  const cita = await a.registrar(SABADO);
  for (const t of [...a.programador.tareas.values()].filter((t) => t.nombre.startsWith('rec-'))) {
    assert.deepEqual(Object.keys(t.carga).sort(), ['cita_id', 'tipo', 'version']);
    for (const p of PERSONALES) assert.ok(!JSON.stringify(t.carga).includes(p));
  }
  a.fallas.push('transitorio');
  a.en(T('18:00:00', '2026-12-04'));
  await a.disparar(cita.cita_id, 'dia_antes');
  a.en(T('18:01:00', '2026-12-04'));
  await a.vigilar();
  const lineasH8 = a.lineas.filter((l) => /"componente":"(emisor|vigilante)"|_aws/.test(l));
  assert.ok(lineasH8.length > 0);
  for (const l of lineasH8) for (const p of PERSONALES) assert.ok(!l.includes(p), `${p} en ${l}`);
  for (const e of await a.eventos()) {
    if (e.tipo.startsWith('Recordatorio') || e.tipo === 'MensajeNoEntregado') for (const p of PERSONALES) assert.ok(!JSON.stringify(e).includes(p));
  }
  const rec = (await a.recordatorios(cita.cita_id)).find((r) => r.tipo === 'dia_antes');
  assert.ok(rec.intentos.every((i) => !('detalle' in i)));
  for (const i of a.tabla.items.values()) {
    if (/^(CITAID|RECAGENDA)#/.test(i.pk) && i.sk !== 'CITA') assert.ok(!('telefono' in i) && !('telefono_seudonimo' in i) && !('nombre_clienta' in i));
  }
});

test('el emisor no confía en la carga: formato inválido, tipo ajeno o cita inexistente no envían', async () => {
  const a = armarH8({ ahora: T('08:00:00', '2026-12-01') });
  const cita = await a.registrar(SABADO);
  a.en(T('18:00:00', '2026-12-04'));
  assert.equal((await a.handler({ version: 1, cita_id: '../x', tipo: 'dia_antes' })).resultado, 'ignorado');
  assert.equal((await a.handler({ version: 1, cita_id: cita.cita_id, tipo: 'otro' })).resultado, 'ignorado');
  assert.equal((await a.disparar('01JABCDEFGHJKMNPQRSTVWXYZ0', 'dia_antes')).resultado, 'perdida');
  // Campos extra se ignoran: el destino sale de la cita guardada.
  await a.handler({ version: 1, cita_id: cita.cita_id, tipo: 'dia_antes', telefono: '+573009999999', texto: 'otro' });
  assert.equal((await a.enviados('+573009999999')).length, 0);
  assert.equal((await a.enviados(CLIENTA))[0].texto.includes('Laura Gómez'), true);
});

test('contenido solo de la propia cita: dos salones a la misma hora', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const enviados = [];
  const canal = { enviarPlantilla: async (p) => { enviados.push(p); return { ok: true, valor: { mensaje_id: 'm' } }; } };
  const ahora = new Date('2026-12-04T18:00:00-05:00');
  const emitir = crearEmisor({ repo, canal, log: crearLog({ componente: 'emisor', salida: () => {} }), reloj: () => ahora });
  const inicio = '2026-12-05T15:00:00-05:00';
  const ids = ['01JAAAAAAAAAAAAAAAAAAAAAA1', '01JAAAAAAAAAAAAAAAAAAAAAA2'];
  for (const [n, cita_id] of ids.entries()) {
    const salon_id = `S${n}`;
    await tabla.put({ pk: `SALON#${salon_id}`, sk: 'SALON', salon_id, nombre_salon: `Salón ${n}`, envio_activo: true });
    await repo.guardarCita({ cita_id, salon_id, nombre_clienta: `Clienta ${n}`, telefono: `+57300000000${n}`, servicio: `servicio ${n}`, inicio, estado: 'guardada' }, { telefono_seudonimo: `seu${n}` });
    await repo.guardarReferenciaCita({ cita_id, salon_id, inicio, telefono_seudonimo: `seu${n}` });
    await repo.guardarRecordatorio({ cita_id, salon_id, tipo: 'dia_antes', hora_programada: '2026-12-04T18:00:00-05:00', inicio });
  }
  for (const id of ids) await emitir({ version: 1, cita_id: id, tipo: 'dia_antes' });
  assert.deepEqual(enviados.map((e) => [e.destino, ...e.variables.slice(0, 3)]), [
    ['+573000000000', 'Clienta 0', 'servicio 0', 'Salón 0'],
    ['+573000000001', 'Clienta 1', 'servicio 1', 'Salón 1'],
  ]);
});
