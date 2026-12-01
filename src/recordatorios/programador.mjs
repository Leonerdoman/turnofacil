// Puerto Programador (api-contract § 4.3): tareas de una sola vez que llaman a la propia función.
export const nombreTarea = (cita_id, tipo) => `rec-${cita_id}-${tipo}`;
export const nombreCierre = (cita_id) => `cierre-${cita_id}`;

const NO_CONFIGURADO = { ok: false, error: { codigo: 'programador_no_configurado' } };
const ERROR = { ok: false, error: { codigo: 'error_programador' } };

// Sin grupo, rol o destino el envío lo cubre el vigilante (OQ-H8-4).
export const programadorNulo = { programar: async () => NO_CONFIGURADO, borrar: async () => NO_CONFIGURADO };

// Adaptador de AWS Scheduler. El SDK se carga solo al primer uso (en Lambda); en pruebas se inyecta `cliente`.
export function crearProgramadorAws(env = {}, { cliente, comandos } = {}) {
  const { PROGRAMADOR_GRUPO: grupo, PROGRAMADOR_ROL: rol, FUNCION_ARN: arn } = env;
  if (!grupo || !rol || !arn) return programadorNulo;
  let sdk = cliente ? { cliente, comandos } : null;
  async function cargar() {
    if (!sdk) {
      const m = await import('@aws-sdk/client-scheduler');
      sdk = { cliente: new m.SchedulerClient({}), comandos: m };
    }
    return sdk;
  }
  return {
    async programar({ nombre, hora_programada, carga }) {
      try {
        const { cliente: c, comandos: k } = await cargar();
        await c.send(new k.CreateScheduleCommand({
          Name: nombre,
          GroupName: grupo,
          ScheduleExpression: `at(${hora_programada.slice(0, 19)})`,
          ScheduleExpressionTimezone: 'America/Bogota',
          FlexibleTimeWindow: { Mode: 'OFF' },
          ActionAfterCompletion: 'DELETE',
          Target: { Arn: arn, RoleArn: rol, Input: JSON.stringify(carga) },
        }));
        return { ok: true };
      } catch (e) {
        return e?.name === 'ConflictException' ? { ok: true } : ERROR;
      }
    },
    async borrar(nombre) {
      try {
        const { cliente: c, comandos: k } = await cargar();
        await c.send(new k.DeleteScheduleCommand({ Name: nombre, GroupName: grupo }));
        return { ok: true };
      } catch (e) {
        return e?.name === 'ResourceNotFoundException' ? { ok: true } : ERROR;
      }
    },
  };
}

// Programador en memoria para pruebas: guarda las tareas y permite forzar fallas.
export function crearProgramadorMemoria() {
  const p = {
    tareas: new Map(),
    borradas: [],
    fallarProgramar: false,
    fallarBorrar: false,
    async programar({ nombre, hora_programada, carga }) {
      if (p.fallarProgramar) return ERROR;
      if (!p.tareas.has(nombre)) p.tareas.set(nombre, { nombre, hora_programada, carga: structuredClone(carga) });
      return { ok: true };
    },
    async borrar(nombre) {
      if (p.fallarBorrar) return ERROR;
      if (p.tareas.delete(nombre)) p.borradas.push(nombre);
      return { ok: true };
    },
  };
  return p;
}
