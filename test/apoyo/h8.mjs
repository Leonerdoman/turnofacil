import assert from 'node:assert/strict';
import { crearHandler } from '../../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../../src/canal/almacen-emulado-memoria.mjs';
import { crearCanalEmulado } from '../../src/canal/canal-emulado.mjs';
import { crearProgramadorMemoria } from '../../src/recordatorios/programador.mjs';
import { CLAVE, postMensaje, getEnviados, getSalon, cuerpo } from './eventos-api.mjs';

export const DUENA = '+573000000001';
export const CLIENTA = '+573000000150';
export const ESPACIO = 'TurnoFacil/Prueba';

// Handler con reloj fijo, programador en memoria y un canal falso que falla las veces que se pida (AC-6).
export function armarH8({ ahora, programador = crearProgramadorMemoria() } = {}) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const reloj = { ahora };
  const relojFn = () => new Date(reloj.ahora);
  const emulado = crearCanalEmulado({ almacen, reloj: relojFn });
  const fallas = [];
  const canal = {
    ...emulado,
    async enviarPlantilla(p) {
      const tipo = fallas.shift();
      if (tipo) return { ok: false, error: { tipo, codigo_proveedor: '131000', detalle: 'Laura tinte +573000000150' } };
      return emulado.enviarPlantilla(p);
    },
  };
  const lineas = [];
  const handler = crearHandler({
    repo, almacen, canal, programador, reloj: relojFn,
    env: { CLAVE_CANAL_EMULADO: CLAVE, METRICAS_ESPACIO: ESPACIO }, salida: (l) => lineas.push(l),
  });
  const escribir = async (texto) => assert.equal((await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto }))).statusCode, 202);
  const enviados = async (telefono) => cuerpo(await handler(getEnviados({ telefono }))).mensajes;
  const salonId = async () => cuerpo(await handler(getSalon())).salon_id;
  const citas = async () => (await repo.listarCitas(await salonId())).valor;
  const eventos = async (tipo) => (await repo.listarEventos(await salonId())).valor.filter((e) => !tipo || e.tipo === tipo);
  const recordatorios = async (cita_id) => (await repo.listarRecordatoriosDeCita(cita_id)).valor;
  const objetos = () => lineas.map((l) => JSON.parse(l));
  const registros = (nombre) => objetos().filter((l) => l.evento === nombre);
  const metrica = (nombre) => objetos().filter((l) => l._aws && nombre in l).map((l) => l[nombre]);
  const disparar = (cita_id, tipo) => handler({ version: 1, cita_id, tipo });
  const vigilar = () => handler({ opos: 'tarea_periodica' });
  const en = (t) => { reloj.ahora = t; };
  // Registra una cita y devuelve la cita guardada (la más reciente).
  const registrar = async (texto) => {
    await escribir(texto);
    const lista = await citas();
    return lista.sort((a, b) => (a.registrada_en < b.registrada_en ? -1 : 1)).at(-1);
  };
  return { handler, repo, tabla, lineas, reloj, programador, fallas, escribir, enviados, citas, eventos, recordatorios, registros, metrica, disparar, vigilar, en, registrar, salonId };
}
