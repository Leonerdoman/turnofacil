import assert from 'node:assert/strict';
import { crearHandler } from '../../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../../src/canal/almacen-emulado-memoria.mjs';
import { CLAVE, postMensaje, getEnviados, getSalon, cuerpo } from './eventos-api.mjs';

export const DUENA = '+573000000001';
const ENV = { CLAVE_CANAL_EMULADO: CLAVE, METRICAS_ESPACIO: 'TurnoFacil/Prueba' };

// Handler con todo en memoria. `ahora` se puede mover para simular que el tiempo pasa.
export function armarH6({ ahora, repoCambios = () => ({}) } = {}) {
  const tabla = crearTablaMemoria();
  const base = crearRepositorioMemoria(tabla);
  const repo = { ...base, ...repoCambios(base, tabla) };
  const almacen = crearAlmacenEmuladoMemoria(tabla);
  const lineas = [];
  const reloj = { ahora };
  const handler = crearHandler({ repo, almacen, env: ENV, salida: (l) => lineas.push(l), reloj: reloj.ahora ? () => new Date(reloj.ahora) : undefined });
  // Dos envíos del mismo milisegundo no tienen orden fijo: cada mensaje de la dueña guarda su respuesta nueva.
  const vistos = new Set();
  let respuesta = null;
  const escribir = async (texto, telefono = DUENA, remitente = 'duena') => {
    const r = await handler(postMensaje({ remitente, telefono, texto }));
    assert.equal(r.statusCode, 202);
    if (telefono !== DUENA) return;
    const nuevos = cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes.filter((m) => !vistos.has(m.mensaje_id));
    assert.equal(nuevos.length, 1);
    vistos.add(nuevos[0].mensaje_id);
    respuesta = nuevos[0];
  };
  const ultimo = async () => respuesta;
  const enviados = async (telefono) => cuerpo(await handler(getEnviados({ telefono }))).mensajes;
  const salonId = async () => cuerpo(await handler(getSalon())).salon_id;
  const citas = async () => (await base.listarCitas(await salonId())).valor;
  const eventos = async (tipo) => (await base.listarEventos(await salonId())).valor.filter((e) => e.tipo === tipo);
  const registros = (nombre) => lineas.map((l) => JSON.parse(l)).filter((l) => l.evento === nombre);
  return { handler, repo: base, tabla, lineas, reloj, escribir, ultimo, enviados, salonId, citas, eventos, registros };
}
