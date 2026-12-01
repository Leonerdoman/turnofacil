import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearProgramadorAws, programadorNulo, nombreTarea } from '../src/recordatorios/programador.mjs';
import { crearRepositorioMemoria, crearTablaMemoria } from '../src/datos/repositorio-memoria.mjs';

const ENV = { PROGRAMADOR_GRUPO: 'grupo', PROGRAMADOR_ROL: 'arn:rol', FUNCION_ARN: 'arn:funcion' };
const ID = '01JABCDEFGHJKMNPQRSTVWXYZ0';

function clienteFalso(falla) {
  const enviados = [];
  class Cmd { constructor(input) { this.input = input; this.tipo = this.constructor.name; } }
  const comandos = { CreateScheduleCommand: class CreateScheduleCommand extends Cmd {}, DeleteScheduleCommand: class DeleteScheduleCommand extends Cmd {} };
  return { enviados, comandos, cliente: { async send(c) { enviados.push(c); if (falla) throw Object.assign(new Error('x'), { name: falla }); } } };
}

test('crea la tarea con at(), zona, OFF, DELETE y carga solo con identificadores', async () => {
  const f = clienteFalso();
  const p = crearProgramadorAws(ENV, f);
  const nombre = nombreTarea(ID, 'dos_horas_antes');
  assert.ok(nombre.length <= 64);
  assert.deepEqual(await p.programar({ nombre, hora_programada: '2105-03-16T13:00:00-05:00', carga: { version: 1, cita_id: ID, tipo: 'dos_horas_antes' } }), { ok: true });
  assert.deepEqual(f.enviados[0].input, {
    Name: nombre, GroupName: 'grupo', ScheduleExpression: 'at(2105-03-16T13:00:00)', ScheduleExpressionTimezone: 'America/Bogota',
    FlexibleTimeWindow: { Mode: 'OFF' }, ActionAfterCompletion: 'DELETE',
    Target: { Arn: 'arn:funcion', RoleArn: 'arn:rol', Input: JSON.stringify({ version: 1, cita_id: ID, tipo: 'dos_horas_antes' }) },
  });
});

test('nombre repetido y tarea ya borrada cuentan como éxito; otra falla no', async () => {
  assert.deepEqual(await crearProgramadorAws(ENV, clienteFalso('ConflictException')).programar({ nombre: 'n', hora_programada: '2105-03-16T13:00:00-05:00', carga: {} }), { ok: true });
  assert.deepEqual(await crearProgramadorAws(ENV, clienteFalso('ResourceNotFoundException')).borrar('n'), { ok: true });
  assert.equal((await crearProgramadorAws(ENV, clienteFalso('ThrottlingException')).borrar('n')).ok, false);
});

test('sin configuración devuelve el programador nulo', async () => {
  assert.equal(crearProgramadorAws({}), programadorNulo);
  assert.equal((await programadorNulo.programar({})).error.codigo, 'programador_no_configurado');
});

test('repositorio: uno por (cita, tipo), reserva atómica, vencidos con margen y error de almacén', async () => {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const rec = { cita_id: ID, salon_id: 'S', tipo: 'dia_antes', hora_programada: '2026-12-04T18:00:00-05:00', inicio: '2026-12-05T15:00:00-05:00' };
  assert.equal((await repo.guardarRecordatorio(rec)).valor, 'creado');
  assert.equal((await repo.guardarRecordatorio(rec)).valor, 'existente');
  const venc = async (t) => (await repo.listarRecordatoriosVencidos({ ahora: new Date(t) })).valor.length;
  assert.equal(await venc('2026-12-04T18:00:59-05:00'), 0);
  assert.equal(await venc('2026-12-04T18:01:00-05:00'), 1);
  assert.equal(await venc('2026-12-05T00:30:00-05:00'), 1); // cambio de día
  const ahora = new Date('2026-12-04T18:01:00-05:00');
  const [a, b] = await Promise.all([repo.reservarEnvio(ID, 'dia_antes', { ahora }), repo.reservarEnvio(ID, 'dia_antes', { ahora })]);
  assert.deepEqual([a.valor.reserva, b.valor.reserva].sort(), ['ganada', 'perdida']);
  for (const i of tabla.items.values()) assert.ok(!('telefono' in i) && !('telefono_seudonimo' in i));
  tabla.fallar = true;
  assert.equal((await repo.reservarEnvio(ID, 'dia_antes', { ahora })).error.codigo, 'error_almacen');
});
