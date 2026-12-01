import assert from 'node:assert/strict';
import { armarH8, CLIENTA, DUENA } from './h8.mjs';
import { postMensaje } from './eventos-api.mjs';

export { CLIENTA, DUENA };
export const T = (hora, dia = '2026-12-01') => `${dia}T${hora}-05:00`;
export const CITA = 'Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 3:00 pm';
export const INICIO = T('15:00:00', '2026-12-05');

// H8 más la clienta que responde y la vista de la dueña, con reloj fijo.
export function armarH9({ ahora = T('10:00:00'), ...resto } = {}) {
  const a = armarH8({ ahora, ...resto });
  const responder = async (texto, { responde_a, telefono = CLIENTA } = {}) =>
    assert.equal((await a.handler(postMensaje({ remitente: 'clienta', telefono, texto, ...(responde_a ? { responde_a } : {}) }))).statusCode, 202);
  const vistaDel = async (dia) => {
    await a.escribir(`Vista ${dia}`);
    return a.registros('VistaEntregada').at(-1);
  };
  const cita = async (cita_id) => (await a.repo.buscarCitaPorId(cita_id)).valor.cita;
  const respuestas = async (cita_id) => (await a.repo.listarRespuestasDeCita(cita_id)).valor;
  // Envía el recordatorio con el reloj en su hora y devuelve el id del mensaje enviado.
  const enviarRecordatorio = async (cita_id, tipo = 'dia_antes') => {
    const rec = (await a.recordatorios(cita_id)).find((r) => r.tipo === tipo);
    a.en(rec.hora_programada);
    await a.disparar(cita_id, tipo);
    return (await a.recordatorios(cita_id)).find((r) => r.tipo === tipo).mensaje_salida_id;
  };
  const cerrar = (cita_id) => a.handler({ version: 1, cita_id });
  return { ...a, responder, vistaDel, cita, respuestas, enviarRecordatorio, cerrar };
}
