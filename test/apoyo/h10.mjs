import assert from 'node:assert/strict';
import { armarH9, DUENA, T } from './h9.mjs';
import { postMensaje } from './eventos-api.mjs';
import { seudonimo } from '../../src/comun/seudonimo.mjs';

export { DUENA, T };
export const DUENA2 = '+573000000002';
export const cliente = (n) => `+5730000001${n}`; // cliente(60) → +573000000160
export const citaPara = (n, { dia = '05/12/2026', hora = '3:00 pm', nombre = 'Laura Gómez' } = {}) =>
  `Cita: ${nombre}, 30000001${n}, tinte, ${dia}, ${hora}`;

// H9 más un segundo salón solo en memoria y la clienta como número variable (plan-H10 § 2.5).
export function armarH10(opciones = {}) {
  const a = armarH9(opciones);
  const sembrarSegundoSalon = async () =>
    (await a.repo.altaSalonSiNoExiste({ numero_duena: DUENA2, nombre_salon: 'Salón Dos de Prueba', envio_activo: true })).valor.salon;
  const registrarComo = async (duena, texto) => {
    assert.equal((await a.handler(postMensaje({ remitente: 'duena', telefono: duena, texto }))).statusCode, 202);
  };
  // Cita más reciente del salón de esa dueña.
  const ultimaCita = async (duena = DUENA) => {
    const salon = (await a.repo.buscarSalonPorNumero(duena)).valor;
    const lista = (await a.repo.listarCitas(salon.salon_id)).valor;
    return lista.sort((x, y) => (x.registrada_en < y.registrada_en ? -1 : 1)).at(-1);
  };
  const eventosDelSalon = async (duena, tipo) => {
    const salon = (await a.repo.buscarSalonPorNumero(duena)).valor;
    return (await a.repo.listarEventos(salon.salon_id)).valor.filter((e) => !tipo || e.tipo === tipo);
  };
  const escribe = (telefono, texto) => a.responder(texto, { telefono });
  const contacto = async (telefono) => (await a.repo.buscarContactoClienta(seudonimo(telefono))).valor;
  const eventosContacto = async (telefono) => (await a.repo.listarEventosDeContacto(seudonimo(telefono))).valor;
  return { ...a, sembrarSegundoSalon, registrarComo, ultimaCita, eventosDelSalon, escribe, contacto, eventosContacto };
}
