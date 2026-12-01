// Aviso a la dueña (domain-model § 3.7). Funciones puras: sin almacén, canal ni reloj propio.
import { diaTexto, horaTexto } from '../interprete/fecha-hora.mjs';
import { isoColombia } from './recordatorio.mjs';

export const PLANTILLA_AVISO = 'aviso_a_duena_v1';
export const LIMITE_AVISO_S = 300;
const ESPERAS_S = [10, 30]; // tras el primer y el segundo intento fallido (ADR-004)
const TIPO_DE_EVENTO = { CitaCanceladaPorLaClienta: 'cancelacion', CitaReconfirmada: 'reconfirmacion' };
const ACCION = { cancelacion: 'canceló', reconfirmacion: 'volvió a confirmar' };

// RB-11: la confirmación inicial y la cancelación por la dueña no avisan (Inv-AVI-01).
export const tipoDeAviso = (evento) => TIPO_DE_EVENTO[evento] ?? null;

// Orden de api-contract § 3.4: clienta, acción, servicio, día y hora (Inv-AVI-02).
export const variablesDelAviso = ({ cita, tipo }) =>
  [cita.nombre_clienta, ACCION[tipo], cita.servicio, diaTexto(cita.inicio), horaTexto(cita.inicio)];

// aviso.intentos ya incluye el intento que acaba de fallar.
export function decidirAvisoTrasError({ aviso, error, ahora }) {
  if (error?.tipo === 'permanente') return { estado: 'no_entregado' };
  const n = aviso.intentos.length;
  const ms = ahora.getTime();
  if (n > ESPERAS_S.length || ms - Date.parse(aviso.creado_en) >= LIMITE_AVISO_S * 1000) return { estado: 'no_entregado' };
  return { estado: 'reintentar', proximo_intento_en: isoColombia(ms + ESPERAS_S[n - 1] * 1000) };
}
