import { armarH9, CITA, CLIENTA, DUENA, INICIO, T } from './h9.mjs';

export { CITA, CLIENTA, DUENA, INICIO, T };
export const AVISO_CANCELO = 'Aviso TurnoFácil: Laura Gómez canceló su cita de tinte del sáb 05/12 a las 3:00 p. m.';
export const AVISO_RECONFIRMO = 'Aviso TurnoFácil: Laura Gómez volvió a confirmar su cita de tinte del sáb 05/12 a las 3:00 p. m.';
export const esAviso = (m) => (m.texto ?? '').startsWith('Aviso TurnoFácil:');

// H9 más los avisos que recibe la dueña (del más antiguo al más reciente) y los guardados de la cita.
export function armarH11(opciones) {
  const a = armarH9(opciones);
  const avisosA = async (telefono = DUENA) => (await a.enviados(telefono)).filter(esAviso).reverse();
  const avisos = async (cita_id) => (await a.repo.listarAvisosDeCita(cita_id)).valor;
  return { ...a, avisosA, avisos };
}

// Cita registrada con el recordatorio 1 enviado y el reloj media hora después.
export async function conRecordatorio(opciones) {
  const a = armarH11(opciones);
  const { cita_id } = await a.registrar(CITA);
  const msg = await a.enviarRecordatorio(cita_id);
  a.en(T('18:30:00', '2026-12-04'));
  return { a, cita_id, msg };
}
