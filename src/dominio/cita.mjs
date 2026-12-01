import { nuevoUlid } from '../comun/ulid.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { esTelefono } from '../comun/telefono.mjs';

// Estados desde los que la dueña puede cancelar (domain-model § 3.2).
export const CANCELABLES = ['guardada', 'confirmada', 'cancelada_clienta'];

// Agregado Cita · registrar (domain-model § 3.2). Vuelve a exigir los datos (defensa en el dominio)
// y aplica Inv-CIT-03: el inicio tiene que ser posterior a ahora. La unicidad la da el repositorio.
export function registrarCita({ datos, salon_id, ahora, clienta_dada_de_baja = false }) {
  const { nombre_clienta, telefono, servicio, inicio } = datos ?? {};
  if (!salon_id || !nombre_clienta || !servicio || !inicio || !telefono) return { ok: false, motivo: 'dato_faltante' };
  if (!esTelefono(telefono)) return { ok: false, motivo: 'telefono_invalido' };
  const ms = Date.parse(inicio);
  if (Number.isNaN(ms)) return { ok: false, motivo: 'dato_faltante' };
  if (ms <= ahora.getTime()) return { ok: false, motivo: 'fecha_pasada', inicio };
  return {
    ok: true,
    cita: {
      cita_id: nuevoUlid(), salon_id, nombre_clienta, telefono, servicio, inicio,
      estado: 'guardada', ultima_respuesta_valida: null, registrada_en: ahoraColombia(ahora),
      clienta_dada_de_baja_al_registrar: clienta_dada_de_baja, datos_borrados: false,
    },
  };
}

// Agregado Cita · cancelarPorDueña (domain-model § 3.2). Un estado final no cambia (Inv-CIT-05) y una cita
// cuyo inicio ya llegó no se cancela aunque el cierre no haya corrido (domain-model § 6, punto 1).
export function cancelarPorDuena({ cita, ahora }) {
  if (!CANCELABLES.includes(cita.estado)) return { ok: false, motivo: 'no_cancelable' };
  if (Date.parse(cita.inicio) <= ahora.getTime()) return { ok: false, motivo: 'no_cancelable' };
  return {
    ok: true,
    estado_anterior: cita.estado,
    cita: { ...cita, estado: 'cancelada_duena', cancelada_en: ahoraColombia(ahora) },
  };
}

// Estados en los que la cita ya no cambia (Inv-CIT-05).
export const FINALES = ['cancelada_duena', 'sin_confirmar', 'confirmada_cerrada', 'cancelada_clienta_cerrada'];
const CERRADO = { guardada: 'sin_confirmar', confirmada: 'confirmada_cerrada', cancelada_clienta: 'cancelada_clienta_cerrada' };

// Respuesta de la clienta (domain-model § 3.2): vale la última respuesta válida; una no entendida o una baja
// no cambian nada (Inv-CIT-06) y desde el inicio ya no se aplica aunque el cierre no haya corrido (Inv-CIT-07).
export function aplicarRespuesta({ cita, clasificacion, recibida_en }) {
  if (Date.parse(recibida_en) >= Date.parse(cita.inicio)) return { aplicada: false, motivo: 'despues_del_inicio' };
  if (FINALES.includes(cita.estado)) return { aplicada: false, motivo: 'estado_final' };
  if (clasificacion !== 'confirma' && clasificacion !== 'cancela') return { aplicada: false, motivo: clasificacion };
  let estado, evento;
  if (clasificacion === 'confirma') {
    if (cita.estado === 'confirmada') return { aplicada: false, motivo: 'sin_cambio' };
    [estado, evento] = ['confirmada', cita.estado === 'cancelada_clienta' ? 'CitaReconfirmada' : 'CitaConfirmada'];
  } else {
    if (cita.estado === 'cancelada_clienta') return { aplicada: false, motivo: 'sin_cambio' };
    [estado, evento] = ['cancelada_clienta', 'CitaCanceladaPorLaClienta'];
  }
  return {
    aplicada: true, evento, estado_anterior: cita.estado,
    cita: { ...cita, estado, ultima_respuesta_valida: { clasificacion, recibida_en } },
  };
}

// Cierre de la cita a la hora de inicio (domain-model § 2.2, RF-10): el estado queda fijo.
export function cerrar({ cita, ahora }) {
  if (FINALES.includes(cita.estado)) return { ok: false, motivo: 'ya_final' };
  if (ahora.getTime() < Date.parse(cita.inicio)) return { ok: false, motivo: 'antes_del_inicio' };
  const estado = CERRADO[cita.estado];
  return { ok: true, estado_final: estado, cita: { ...cita, estado, cerrada_en: ahoraColombia(ahora) } };
}

// Motivo de CitaQuedoSinConfirmar (events.md § 2.1).
export function motivoSinConfirmar({ recordatorios = [], clienta_dada_de_baja_al_registrar = false }) {
  const salio = recordatorios.some((r) => r.estado === 'enviado' || r.estado === 'enviado_tarde');
  // Baja: no salió ninguno y estaba dada de baja al registrar o se dio de baja después (OQ-H10-6).
  if (!salio && (clienta_dada_de_baja_al_registrar || recordatorios.some((r) => r.estado === 'omitido_por_baja'))) return 'baja';
  const fallidos = ['no_entregable', 'no_entregado', 'incumplido'];
  if (recordatorios.length > 0 && recordatorios.every((r) => fallidos.includes(r.estado))) return 'no_entregable';
  return 'sin_respuesta';
}
