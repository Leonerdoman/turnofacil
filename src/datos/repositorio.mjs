import { claves, sinClaves } from './claves.mjs';
import { nuevoUlid } from '../comun/ulid.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { CANCELABLES, FINALES } from '../dominio/cita.mjs';
import { PENDIENTES, isoColombia } from '../dominio/recordatorio.mjs';

const ENVIANDO_TRABADO_MS = 60 * 1000; // OQ-H8-8

// Puerto Repositorio (api-contract § 4.2, subconjunto de H1) sobre una tabla con
// get/put/query. La tabla cambia (memoria o DynamoDB); la lógica es la misma (ADR-005).
const ERROR_ALMACEN = { codigo: 'error_almacen', detalle: 'no se pudo acceder al almacén' };

async function resultado(fn) {
  try {
    return { ok: true, valor: await fn() };
  } catch {
    return { ok: false, error: ERROR_ALMACEN };
  }
}

export function crearRepositorio({ tabla }) {
  async function leerSalonPorNumero(numero) {
    const indice = await tabla.get(claves.duena(numero));
    if (!indice) return null;
    return sinClaves(await tabla.get(claves.salon(indice.salon_id)));
  }

  return {
    altaSalonSiNoExiste: ({ numero_duena, nombre_salon, envio_activo }) =>
      resultado(async () => {
        const salon = { salon_id: nuevoUlid(), nombre_salon, numero_duena, envio_activo, creado_en: ahoraColombia() };
        const gano = await tabla.put({ ...claves.duena(numero_duena), salon_id: salon.salon_id }, { siNoExiste: true });
        if (gano) {
          await tabla.put({ ...claves.salon(salon.salon_id), ...salon });
          return { creado: true, salon };
        }
        const existente = await leerSalonPorNumero(numero_duena);
        if (existente) return { creado: false, salon: existente };
        // El índice quedó escrito sin el salón (falla a mitad): se completa con los mismos datos.
        const indice = await tabla.get(claves.duena(numero_duena));
        const reparado = { ...salon, salon_id: indice.salon_id };
        await tabla.put({ ...claves.salon(reparado.salon_id), ...reparado });
        return { creado: false, salon: reparado };
      }),

    buscarSalonPorNumero: (telefono) => resultado(() => leerSalonPorNumero(telefono)),

    registrarMensajeProcesado: (mensajeId) =>
      resultado(async () => {
        const nuevo = await tabla.put({ ...claves.mensaje(mensajeId), procesado_en: ahoraColombia() }, { siNoExiste: true });
        return nuevo ? 'nuevo' : 'ya_procesado';
      }),

    agregarEvento: (evento) =>
      resultado(async () => {
        const ts = evento.ocurrido_en ?? ahoraColombia();
        const evento_id = evento.evento_id ?? nuevoUlid();
        const completo = { ...evento, evento_id, ocurrido_en: ts };
        // Sin cita ni salón (la baja es del teléfono): va al historial del contacto (H10).
        const clave = !evento.cita_id && !evento.salon_id && evento.telefono_seudonimo
          ? claves.eventoContacto(evento.telefono_seudonimo, ts, evento_id)
          : claves.auditoria(evento.salon_id, ts, evento_id);
        await tabla.put({ ...clave, ...completo }, { siNoExiste: true });
        return completo;
      }),

    // Un solo put condicional: la clave (salón, inicio, seudónimo del teléfono) garantiza Inv-CIT-04.
    guardarCita: (cita, { telefono_seudonimo }) =>
      resultado(async () => {
        const item = { ...claves.cita(cita.salon_id, cita.inicio, telefono_seudonimo), ...cita, version: 1 };
        return (await tabla.put(item, { siNoExiste: true })) ? 'ok' : 'duplicada';
      }),

    listarCitas: (salonId) =>
      resultado(async () =>
        (await tabla.query({ pk: claves.salon(salonId).pk, skDesde: 'CITA#' }))
          .filter((i) => i.sk.startsWith('CITA#'))
          .map(sinClaves)),

    // Citas de un día del salón (api-contract § 4.2), en todos los estados: las listas las arma el
    // Procesador (RB-10). El sk empieza por el inicio local, así que ya vuelven ordenadas por hora.
    listarCitasDelDia: ({ salon_id, dia }) =>
      resultado(async () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error('día inválido');
        const prefijo = `CITA#${dia}T`;
        return (await tabla.query({ pk: claves.salon(salon_id).pk, skDesde: prefijo }))
          .filter((i) => i.sk.startsWith(prefijo))
          .map(sinClaves);
      }),

    // Citas de ese inicio exacto en el salón, solo en estados cancelables (api-contract § 4.2).
    // El nombre y el teléfono los compara el Procesador (plan-H6, OQ-H6-6).
    buscarCitasParaCancelar: ({ salon_id, inicio }) =>
      resultado(async () => {
        const prefijo = `CITA#${inicio}#`;
        return (await tabla.query({ pk: claves.salon(salon_id).pk, skDesde: prefijo }))
          .filter((i) => i.sk.startsWith(prefijo) && CANCELABLES.includes(i.estado))
          .map((i) => ({ cita: sinClaves(i), telefono_seudonimo: i.sk.slice(prefijo.length) }));
      }),

    // Escritura condicional por versión: si otro cambió la cita entre medio, da 'conflicto'.
    actualizarCita: (cita, { version_esperada, telefono_seudonimo }) =>
      resultado(async () => {
        const item = { ...claves.cita(cita.salon_id, cita.inicio, telefono_seudonimo), ...cita, version: version_esperada + 1 };
        return (await tabla.put(item, { siVersion: version_esperada })) ? 'ok' : 'conflicto';
      }),

    listarEventos: (salonId) =>
      resultado(async () => (await tabla.query({ pk: claves.auditoriaPk(salonId) })).map(sinClaves)),

    // Aclaración de hora pendiente (api-contract § 3.1.1.1): una por salón; la nueva reemplaza a la anterior.
    guardarAclaracion: (aclaracion) =>
      resultado(async () => {
        await tabla.put({ ...claves.aclaracion(aclaracion.salon_id), ...aclaracion, estado: 'pendiente' });
        return null;
      }),

    // El vencimiento lo decide el Procesador con su reloj; aquí solo se filtra lo cerrado.
    leerAclaracion: (salonId) =>
      resultado(async () => {
        const item = await tabla.get(claves.aclaracion(salonId));
        if (!item || item.estado !== 'pendiente') return null;
        const { pk, sk, ...resto } = item;
        return resto;
      }),

    // Se reescribe sin datos personales (security-design § 6.3); el rol no borra ítems.
    cerrarAclaracion: (salonId, motivo) =>
      resultado(async () => {
        await tabla.put({ ...claves.aclaracion(salonId), salon_id: salonId, estado: 'cerrada', motivo, cerrada_en: ahoraColombia() });
        return null;
      }),

    // Contacto de clienta (domain-model § 3.5): uno por teléfono seudonimizado, sin nombre ni teléfono.
    // Con siNoExiste: nunca pisa una condición ya escrita (por ejemplo, una baja).
    asegurarContactoClienta: (telefono_seudonimo) =>
      resultado(async () => {
        const item = { ...claves.contacto(telefono_seudonimo), telefono_seudonimo, condicion: 'activa', creado_en: ahoraColombia() };
        return (await tabla.put(item, { siNoExiste: true })) ? 'creado' : 'existente';
      }),

    buscarContactoClienta: (telefono_seudonimo) =>
      resultado(async () => sinClaves(await tabla.get(claves.contacto(telefono_seudonimo)))),

    // Baja del contacto (api-contract § 4.2): nunca vuelve de dada_de_baja a activa. Los contactos de H5 no
    // tienen version: se escriben sin condición; los mensajes de un mismo teléfono llegan en orden (ADR-009).
    marcarBaja: (contacto) =>
      resultado(async () => {
        const clave = claves.contacto(contacto.telefono_seudonimo);
        for (let intento = 1; intento <= 2; intento++) {
          const actual = await tabla.get(clave);
          if (actual?.condicion === 'dada_de_baja') return 'ya_dada_de_baja';
          const version = (actual?.version ?? 0) + 1;
          const condicion = !actual ? { siNoExiste: true } : actual.version !== undefined ? { siVersion: actual.version } : {};
          if (await tabla.put({ ...clave, ...contacto, condicion: 'dada_de_baja', version }, condicion)) return 'marcada';
        }
        throw new Error('conflicto al marcar la baja');
      }),

    listarEventosDeContacto: (telefono_seudonimo) =>
      resultado(async () =>
        (await tabla.query({ pk: claves.contacto(telefono_seudonimo).pk, skDesde: 'EVT#' })).filter((i) => i.sk.startsWith('EVT#')).map(sinClaves)),

    buscarSalonPorId: (salonId) => resultado(async () => sinClaves(await tabla.get(claves.salon(salonId)))),

    // Referencia para llegar a la cita solo con su id (OQ-H8-3). Lleva el seudónimo, nunca el teléfono.
    guardarReferenciaCita: ({ cita_id, salon_id, inicio, telefono_seudonimo }) =>
      resultado(async () => {
        await tabla.put({ ...claves.citaRef(cita_id), cita_id, salon_id, inicio, telefono_seudonimo }, { siNoExiste: true });
        return null;
      }),

    buscarCitaPorId: (citaId) =>
      resultado(async () => {
        const ref = await tabla.get(claves.citaRef(citaId));
        if (!ref) return null;
        const cita = await tabla.get(claves.cita(ref.salon_id, ref.inicio, ref.telefono_seudonimo));
        return cita ? { cita: sinClaves(cita), telefono_seudonimo: ref.telefono_seudonimo } : null;
      }),

    // Uno por (cita, tipo) (Inv-REC-01): si ya existe no se pisa. Sin teléfono ni seudónimo.
    guardarRecordatorio: (rec) =>
      resultado(async () => {
        const item = { ...claves.recordatorio(rec.cita_id, rec.tipo), ...rec, estado: 'programado', version: 1, intentos: [] };
        const nuevo = await tabla.put(item, { siNoExiste: true });
        await tabla.put({ ...claves.agenda(rec.hora_programada, rec.cita_id, rec.tipo), cita_id: rec.cita_id, tipo: rec.tipo }, { siNoExiste: true });
        return nuevo ? 'creado' : 'existente';
      }),

    leerRecordatorio: (citaId, tipo) => resultado(async () => sinClaves(await tabla.get(claves.recordatorio(citaId, tipo)))),

    listarRecordatoriosDeCita: (citaId) =>
      resultado(async () =>
        (await tabla.query({ pk: claves.citaRef(citaId).pk, skDesde: 'REC#' })).filter((i) => i.sk.startsWith('REC#')).map(sinClaves)),

    // Reserva atómica (Inv-REC-03): solo un emisor pasa de programado/reintentar a enviando.
    reservarEnvio: (citaId, tipo, { ahora }) =>
      resultado(async () => {
        const item = await tabla.get(claves.recordatorio(citaId, tipo));
        if (!item || !PENDIENTES.includes(item.estado)) return { reserva: 'perdida' };
        const nuevo = { ...item, estado: 'enviando', estado_previo: item.estado, reservado_en: isoColombia(ahora.getTime()), version: item.version + 1 };
        if (!(await tabla.put(nuevo, { siVersion: item.version }))) return { reserva: 'perdida' };
        return { reserva: 'ganada', recordatorio: sinClaves(nuevo) };
      }),

    actualizarRecordatorio: (rec, { version_esperada }) =>
      resultado(async () => {
        const item = { ...claves.recordatorio(rec.cita_id, rec.tipo), ...rec, version: version_esperada + 1 };
        return (await tabla.put(item, { siVersion: version_esperada })) ? 'ok' : 'conflicto';
      }),

    // Agenda de hoy y de ayer (Colombia). Vencidos: programado con más de margen_s, reintentar ya
    // listo y enviando trabado por más de 60 s. Ordenados por hora programada.
    listarRecordatoriosVencidos: ({ ahora, margen_s = 60 }) =>
      resultado(async () => {
        const ms = ahora.getTime();
        const hasta = isoColombia(ms);
        const dias = [isoColombia(ms - 24 * 3600 * 1000), hasta].map((t) => t.slice(0, 10));
        const vistos = new Set();
        const lista = [];
        for (const dia of dias) {
          for (const e of await tabla.query({ pk: `RECAGENDA#${dia}` })) {
            if (e.sk.slice(0, 25) > hasta || vistos.has(e.sk)) continue;
            vistos.add(e.sk);
            const rec = sinClaves(await tabla.get(claves.recordatorio(e.cita_id, e.tipo)));
            if (!rec) continue;
            const vencido =
              (rec.estado === 'programado' && Date.parse(rec.hora_programada) <= ms - margen_s * 1000)
              || (rec.estado === 'reintentar' && Date.parse(rec.proximo_intento_en ?? rec.hora_programada) <= ms)
              || (rec.estado === 'enviando' && Date.parse(rec.reservado_en) <= ms - ENVIANDO_TRABADO_MS);
            if (vencido) lista.push(rec);
          }
        }
        return lista.sort((a, b) => (a.hora_programada < b.hora_programada ? -1 : a.hora_programada > b.hora_programada ? 1 : 0));
      }),

    // Al enviar un recordatorio: índice por mensaje enviado y lista de enviados al teléfono (cita asociada, § 3.3).
    registrarEnvioARespuesta: ({ mensaje_salida_id, cita_id, tipo, telefono_seudonimo, enviado_en }) =>
      resultado(async () => {
        await tabla.put({ ...claves.mensajeSalida(mensaje_salida_id), cita_id, tipo, telefono_seudonimo, enviado_en }, { siNoExiste: true });
        await tabla.put({ ...claves.enviado(telefono_seudonimo, enviado_en, cita_id, tipo), cita_id, tipo }, { siNoExiste: true });
        return null;
      }),

    buscarRecordatorioPorMensaje: (mensajeSalidaId) =>
      resultado(async () => {
        const item = await tabla.get(claves.mensajeSalida(mensajeSalidaId));
        return item ? { cita_id: item.cita_id, tipo: item.tipo, telefono_seudonimo: item.telefono_seudonimo } : null;
      }),

    buscarUltimoRecordatorioDeTelefono: (telefono_seudonimo) =>
      resultado(async () => {
        const [item] = await tabla.query({ pk: `ENVIADOS#${telefono_seudonimo}`, descendente: true, limite: 1 });
        return item ? { cita_id: item.cita_id, tipo: item.tipo, telefono_seudonimo } : null;
      }),

    // Una por mensaje_id (Inv-RES-01). Sin texto: solo la clasificación (OQ-H9-3).
    guardarRespuesta: (r) =>
      resultado(async () => {
        const pk = r.cita_id ? claves.citaRef(r.cita_id).pk : claves.contacto(r.telefono_seudonimo).pk;
        return (await tabla.put({ ...claves.respuesta(pk, r.recibida_en, r.mensaje_id), ...r }, { siNoExiste: true })) ? 'guardada' : 'existente';
      }),

    listarRespuestasDeCita: (citaId) =>
      resultado(async () =>
        (await tabla.query({ pk: claves.citaRef(citaId).pk, skDesde: 'RESP#' })).filter((i) => i.sk.startsWith('RESP#')).map(sinClaves)),

    guardarAgendaCierre: ({ cita_id, inicio }) =>
      resultado(async () => {
        await tabla.put({ ...claves.agendaCierre(inicio, cita_id), cita_id }, { siNoExiste: true });
        return null;
      }),

    // Agenda de hoy y de ayer: citas con inicio vencido hace más de margen_s que siguen sin estado final.
    // Las entradas no se borran (el rol no tiene DeleteItem): se filtran por el estado de la cita.
    listarCierresVencidos: ({ ahora, margen_s = 60 }) =>
      resultado(async () => {
        const ms = ahora.getTime();
        const dias = [isoColombia(ms - 24 * 3600 * 1000), isoColombia(ms)].map((t) => t.slice(0, 10));
        const lista = [];
        for (const dia of dias) {
          for (const e of await tabla.query({ pk: `CIERREAGENDA#${dia}` })) {
            const inicio = e.sk.slice(0, 25);
            if (Date.parse(inicio) > ms - margen_s * 1000) continue;
            const ref = await tabla.get(claves.citaRef(e.cita_id));
            const cita = ref && await tabla.get(claves.cita(ref.salon_id, ref.inicio, ref.telefono_seudonimo));
            if (cita && !FINALES.includes(cita.estado)) lista.push({ cita_id: e.cita_id, inicio });
          }
        }
        return lista;
      }),

    // Aviso a la dueña (domain-model § 3.7): uno por respuesta aplicada; un mensaje repetido no crea otro.
    // Sin nombre, servicio ni teléfono: el destino se lee del salón al enviar (ADR-007).
    crearAviso: (aviso) =>
      resultado(async () => {
        const clave = claves.aviso(aviso.cita_id, aviso.respuesta_id);
        const item = { ...clave, ...aviso, version: 1 };
        if (await tabla.put(item, { siNoExiste: true })) return { creado: true, aviso: sinClaves(item) };
        return { creado: false, aviso: sinClaves(await tabla.get(clave)) };
      }),

    leerAviso: (citaId, respuestaId) => resultado(async () => sinClaves(await tabla.get(claves.aviso(citaId, respuestaId)))),

    listarAvisosDeCita: (citaId) =>
      resultado(async () =>
        (await tabla.query({ pk: claves.citaRef(citaId).pk, skDesde: 'AVISO#' }))
          .filter((i) => i.sk.startsWith('AVISO#')).map(sinClaves)
          .sort((a, b) => a.secuencia - b.secuencia)),

    actualizarAviso: (aviso, { version_esperada }) =>
      resultado(async () => {
        const item = { ...claves.aviso(aviso.cita_id, aviso.respuesta_id), ...aviso, version: version_esperada + 1 };
        return (await tabla.put(item, { siVersion: version_esperada })) ? 'ok' : 'conflicto';
      }),

    guardarAgendaAviso: ({ cita_id, respuesta_id, proximo_intento_en }) =>
      resultado(async () => {
        await tabla.put({ ...claves.agendaAviso(proximo_intento_en, cita_id, respuesta_id), cita_id, respuesta_id }, { siNoExiste: true });
        return null;
      }),

    // Agenda de hoy y de ayer: avisos listos que siguen en reintentar. Las entradas no se borran (sin DeleteItem).
    listarAvisosPorReintentar: ({ ahora }) =>
      resultado(async () => {
        const ms = ahora.getTime();
        const hasta = isoColombia(ms);
        const dias = [isoColombia(ms - 24 * 3600 * 1000), hasta].map((t) => t.slice(0, 10));
        const vistos = new Set();
        const lista = [];
        for (const dia of dias) {
          for (const e of await tabla.query({ pk: `AVISOAGENDA#${dia}` })) {
            if (e.sk.slice(0, 25) > hasta) continue;
            const clave = `${e.cita_id}#${e.respuesta_id}`;
            if (vistos.has(clave)) continue;
            vistos.add(clave);
            const aviso = sinClaves(await tabla.get(claves.aviso(e.cita_id, e.respuesta_id)));
            if (aviso?.estado === 'reintentar' && Date.parse(aviso.proximo_intento_en) <= ms) lista.push(aviso);
          }
        }
        return lista;
      }),

    leerConfigCanalEmulado: () => resultado(async () => sinClaves(await tabla.get(claves.configCanalEmulado()))),
  };
}
