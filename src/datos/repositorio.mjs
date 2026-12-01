import { claves, sinClaves } from './claves.mjs';
import { nuevoUlid } from '../comun/ulid.mjs';
import { ahoraColombia } from '../comun/hora.mjs';
import { CANCELABLES } from '../dominio/cita.mjs';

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
        await tabla.put({ ...claves.auditoria(evento.salon_id, ts, evento_id), ...completo }, { siNoExiste: true });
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

    leerConfigCanalEmulado: () => resultado(async () => sinClaves(await tabla.get(claves.configCanalEmulado()))),
  };
}
