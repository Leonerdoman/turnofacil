import { darDeBaja } from '../dominio/contacto.mjs';
import { armarRespuesta } from '../procesador/respuestas.mjs';
import { ahoraColombia } from '../comun/hora.mjs';

const sinMetricas = { publicar() {} };

// Baja de la clienta (api-contract § 3.3, RF-07): marca el Contacto (vale en todos los salones), registra
// ClientaDadaDeBaja y responde R-20 solo al número remitente. No toca citas ni recordatorios: el emisor los
// omite al verificarse (OQ-H10-1). Solo lleva el seudónimo, nunca el teléfono ni el texto (ADR-007).
export function crearAplicarBaja({ repo, canal, log, metricas = sinMetricas, reloj = () => new Date() }) {
  function falloAlmacen(mensaje, base, error, operacion) {
    log.error('fallo_almacen', { ...base, operacion, error_tipo: error.codigo, resultado: 'error' });
    metricas.publicar('FallosGuardado', 1);
    return { ok: false, error };
  }

  return async function aplicarBaja({ mensaje, telefono_seudonimo, inicio = Date.now() }) {
    const base = { correlacion_id: mensaje.mensaje_id, componente: 'procesador', telefono_seudonimo };
    const leido = await repo.buscarContactoClienta(telefono_seudonimo);
    if (!leido.ok) return falloAlmacen(mensaje, base, leido.error, 'leer_contacto');
    const ahora = ahoraColombia(reloj());
    const d = darDeBaja({ contacto: leido.valor, telefono_seudonimo, ahora });
    let resultado = 'ya_dada_de_baja';
    if (d.cambio) {
      const m = await repo.marcarBaja(d.contacto);
      if (!m.ok) return falloAlmacen(mensaje, base, m.error, 'marcar_baja');
      if (m.valor === 'marcada') resultado = 'dada_de_baja';
    }
    if (resultado === 'dada_de_baja') {
      const e = await repo.agregarEvento({
        tipo: 'ClientaDadaDeBaja', version: 1, salon_id: null, cita_id: null, telefono_seudonimo,
        causado_por: mensaje.mensaje_id, clave_idempotencia: `ClientaDadaDeBaja:${mensaje.mensaje_id}`, ocurrido_en: ahora,
        datos: { telefono_seudonimo, respuesta_id: mensaje.mensaje_id },
      });
      if (!e.ok) log.error('fallo_guardado', { ...base, operacion: 'evento_ClientaDadaDeBaja', error_tipo: e.error.codigo });
    } else log.info('baja_repetida', { ...base, resultado }); // OQ-H10-2

    // Después de guardar la baja. El destino es siempre el remitente, nunca un número del texto.
    const envio = await canal.enviarTexto({
      destino: mensaje.telefono_remitente, codigo: 'R-20', texto: armarRespuesta('R-20'),
      referencia: { salon_id: null, cita_id: null, tipo_mensaje: 'mensaje_baja' },
    });
    // Si falla el envío la baja queda hecha y no se reintenta (OQ-H10-5).
    if (!envio.ok) log.error('fallo_envio_r20', { ...base, error_tipo: envio.error?.tipo ?? envio.error?.codigo ?? 'desconocido' });
    log.info('ClientaDadaDeBaja', { ...base, resultado, r20_enviado: envio.ok, duracion_ms: Date.now() - inicio });
    return { ok: true, valor: { resultado, r20_enviado: envio.ok } };
  };
}
