import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearHandler } from '../src/arranque.mjs';
import { crearTablaMemoria, crearRepositorioMemoria } from '../src/datos/repositorio-memoria.mjs';
import { crearAlmacenEmuladoMemoria } from '../src/canal/almacen-emulado-memoria.mjs';
import { CLAVE, postMensaje, getEnviados, cuerpo } from './apoyo/eventos-api.mjs';

// Vista mínima (api-contract § 3.1.3): la usa la compuerta de aceptación de H3 para comprobar
// que una cita rechazada no quedó guardada (.build/decisiones.md).
const DUENA = '+573000000001';

function armarVista(reloj) {
  const tabla = crearTablaMemoria();
  const repo = crearRepositorioMemoria(tabla);
  const lineas = [];
  const handler = crearHandler({ repo, almacen: crearAlmacenEmuladoMemoria(tabla), env: { CLAVE_CANAL_EMULADO: CLAVE }, salida: (l) => lineas.push(l), reloj });
  const escribir = async (texto) => assert.equal((await handler(postMensaje({ remitente: 'duena', telefono: DUENA, texto }))).statusCode, 202);
  const ultimo = async () => cuerpo(await handler(getEnviados({ telefono: DUENA }))).mensajes[0];
  return { handler, escribir, ultimo, lineas };
}

test('H3 compuerta: tras un registro sin servicio, la vista de ese día dice que no hay citas (R-11)', async () => {
  const { escribir, ultimo } = armarVista();
  await escribir('Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm');
  assert.equal((await ultimo()).codigo, 'R-02');
  await escribir('Vista 15/03/2105');
  const m = await ultimo();
  assert.equal(m.codigo, 'R-11');
  assert.equal(m.texto, 'No tienes citas el dom 15/03.');
});

test('vista con citas: R-10 ordenada por hora, en "Sin confirmar"', async () => {
  const { escribir, ultimo } = armarVista();
  await escribir('Cita: Laura Gómez, 3000000101, tinte, 16/03/2105, 4:00 pm');
  await escribir('Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 10:00 am');
  await escribir('Cita: Otra, 3000000103, corte, 17/03/2105, 10:00 am');
  await escribir('Vista 16/03/2105');
  const m = await ultimo();
  assert.equal(m.codigo, 'R-10');
  assert.equal(m.texto, 'Citas del lun 16/03\n\nConfirmadas:\n— ninguna\n\nSin confirmar:\n10:00 a. m. · Ana Ruiz · corte\n4:00 p. m. · Laura Gómez · tinte');
});

test('Vista sin día es de mañana; un día que no se entiende responde R-12', async () => {
  // El reloj avanza un segundo por lectura para que cada respuesta tenga su propia hora de envío.
  let ms = Date.parse('2026-12-01T16:00:00-05:00');
  const { escribir, ultimo, lineas } = armarVista(() => new Date(ms += 1000));
  await escribir('Vista');
  assert.equal((await ultimo()).texto, 'No tienes citas el mié 02/12.');
  await escribir('Vista el otro jueves por la tarde');
  const m = await ultimo();
  assert.equal(m.codigo, 'R-12');
  assert.equal(m.texto, 'No entendí el día. Escribe Vista para mañana o Vista 28/11 para otro día.');
  assert.ok(!lineas.join('\n').includes('jueves'));
});
