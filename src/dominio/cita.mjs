import { nuevoUlid } from '../comun/ulid.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { esTelefono } from '../comun/telefono.mjs';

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
