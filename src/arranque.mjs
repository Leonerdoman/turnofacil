import { error } from './comun/http.mjs';
import { crearLog } from './comun/log.mjs';
import { crearMetricas } from './comun/metricas.mjs';
import { elegirCanal } from './canal/elegir-canal.mjs';
import { crearProcesador } from './procesador/procesador.mjs';
import { crearColaEnProceso } from './cola/cola-en-proceso.mjs';
import { cargarConfigCanalEmulado, verificarClave } from './prueba/clave.mjs';
import { recibirMensaje, listarEnviados, consultarSalonDePrueba } from './rutas/canal-emulado.mjs';
import { recibirWebhook, verificarSuscripcion } from './rutas/webhook-meta.mjs';
import { crearLectorSecretos } from './comun/secretos.mjs';
import { crearProgramadorAws } from './recordatorios/programador.mjs';
import { crearEmisor, esCargaRecordatorio } from './recordatorios/emisor.mjs';
import { crearVigilante } from './recordatorios/vigilante.mjs';
import { crearCierre, esCargaCierre } from './recordatorios/cierre.mjs';
import { crearAvisarDuena } from './respuestas/avisar-duena.mjs';

const RUTAS = {
  'POST /prueba/canal-emulado/mensajes': recibirMensaje,
  'GET /prueba/canal-emulado/mensajes-enviados': listarEnviados,
  'GET /prueba/canal-emulado/salon-de-prueba': consultarSalonDePrueba,
};

// Frontera A: existe en todos los ambientes y no depende del modo del canal emulado ni de X-Clave-Prueba.
const RUTAS_WEBHOOK = {
  'GET /webhook/meta': verificarSuscripcion,
  'POST /webhook/meta': recibirWebhook,
};

const noExiste = () => error(404, 'ruta_no_encontrada', 'la ruta no existe');

// Arma el handler con dependencias inyectadas: en Lambda las reales, en pruebas las de memoria.
export function crearHandler({ repo, almacen, env = {}, salida, reloj, canal: canalInyectado, leerSecreto, programador = crearProgramadorAws(env) }) {
  const raiz = crearLog({ componente: 'canal_emulado', salida });
  const log = raiz.hijo('canal_emulado');
  // Segunda barrera (§ 10.6): en producción el canal emulado no arranca y el handler tampoco.
  // Un canal inyectado (el adaptador real cuando exista) no pasa por esa elección.
  const canal = canalInyectado ?? elegirCanal({ env, almacen, reloj });
  let config = null;
  const metricas = crearMetricas({ espacio: env.METRICAS_ESPACIO, salida, reloj });
  const procesador = crearProcesador({
    repo, canal, log: raiz.hijo('procesador'), reloj, metricas, programador,
    claveSeudonimo: () => config?.claveSeudonimo,
  });
  const logEmisor = raiz.hijo('emisor');
  const logVigilante = raiz.hijo('vigilante');
  const emitir = crearEmisor({ repo, canal, log: logEmisor, metricas, reloj });
  const logCierre = raiz.hijo('cierre');
  const cerrar = crearCierre({ repo, log: logCierre, metricas, reloj });
  const { reintentarAviso } = crearAvisarDuena({ repo, canal, log: logVigilante, metricas, reloj });
  const vigilar = crearVigilante({ repo, emitir, cerrar, reintentarAviso, log: logVigilante, metricas, reloj });

  // Tareas que no son peticiones HTTP (.build/reglas.md): nunca lanzan; los errores quedan en ERROR.
  async function atenderTarea(evento) {
    const inicio = Date.now();
    const periodica = evento && Object.keys(evento).length === 1 && evento.opos === 'tarea_periodica';
    const log = periodica ? logVigilante : logEmisor;
    const correlacion_id = periodica ? undefined : `rec-${evento?.cita_id}-${evento?.tipo}`;
    try {
      if (periodica) {
        const r = await vigilar();
        log.info('tarea_periodica', { ...r, resultado: 'ok', duracion_ms: Date.now() - inicio });
        return r;
      }
      if (esCargaRecordatorio(evento)) {
        const r = await emitir({ version: 1, cita_id: evento.cita_id, tipo: evento.tipo }, { via: 'emisor' });
        log.info('tarea_recordatorio', { correlacion_id, resultado: r.resultado, duracion_ms: Date.now() - inicio });
        return r;
      }
      if (esCargaCierre(evento)) {
        const r = await cerrar({ version: 1, cita_id: evento.cita_id }, { via: 'cierre' });
        logCierre.info('tarea_cierre', { correlacion_id: `cierre-${evento.cita_id}`, resultado: r.resultado, duracion_ms: Date.now() - inicio });
        return r;
      }
      log.warn('evento_desconocido', { resultado: 'ignorado', duracion_ms: Date.now() - inicio });
      return { resultado: 'ignorado' };
    } catch (e) {
      log.error('error_interno', { correlacion_id, error_tipo: e?.name ?? 'Error', resultado: 'error_interno', duracion_ms: Date.now() - inicio });
      return { resultado: 'error_interno' };
    }
  }
  let avisado = false;
  const secretos = crearLectorSecretos({ env, leerSecreto, reloj });
  const receptor = raiz.hijo('receptor');
  // Las dos fronteras usan la misma cola en proceso y el mismo Procesador; el seudónimo sale de la configuración vigente.
  const cola = { encolar: (m) => crearColaEnProceso({ procesador, claveSeudonimo: config?.claveSeudonimo }).encolar(m) };

  async function configuracion() {
    // Se guarda solo en modo estricto; si no, se vuelve a leer en la siguiente petición
    // para que una clave agregada después a la tabla se aplique sin redesplegar.
    if (config?.modo === 'estricto') return config;
    config = await cargarConfigCanalEmulado({ env, repo, leerSecreto });
    if (config.errorSecreto) log.error('clave_prueba_no_disponible', { resultado: 'rutas_deshabilitadas' });
    if (config.modo === 'abierto' && !avisado) {
      avisado = true;
      log.warn('clave_no_configurada', { resultado: 'rutas_sin_clave' });
    }
    return config;
  }

  async function atenderWebhook(accion, evento, metodo, ruta) {
    const inicio = Date.now();
    const trace_id = evento?.headers?.['x-amzn-trace-id'];
    let r;
    try {
      // La configuración solo aporta la clave del seudónimo; su modo no habilita ni bloquea el webhook.
      if (metodo === 'POST') await configuracion();
      r = await accion(evento, { secretos, cola, log: receptor, reloj });
    } catch (e) {
      r = { respuesta: error(500, 'error_interno', 'error inesperado'), resultado: 'error_interno' };
      receptor.error('error_interno', { trace_id, error_tipo: e?.name ?? 'Error' });
    }
    const campos = {
      metodo, ruta, estado_http: r.respuesta.statusCode, correlacion_id: r.correlacion_id ?? evento?.requestContext?.requestId,
      trace_id, resultado: r.resultado, duracion_ms: Date.now() - inicio,
    };
    if (r.respuesta.statusCode >= 500) receptor.error('peticion_webhook', campos);
    else receptor.info('peticion_webhook', campos);
    return r.respuesta;
  }

  return async function handler(evento) {
    if (!evento?.requestContext?.http) return atenderTarea(evento);
    const inicio = Date.now();
    const metodo = evento?.requestContext?.http?.method ?? 'GET';
    const ruta = evento?.rawPath ?? evento?.requestContext?.http?.path ?? '/';
    const webhook = RUTAS_WEBHOOK[`${metodo} ${ruta}`];
    if (webhook) return atenderWebhook(webhook, evento, metodo, ruta);
    const trace_id = evento?.headers?.['x-amzn-trace-id'];
    let respuesta;
    let correlacion_id = evento?.requestContext?.requestId;
    let resultado = 'ok';

    try {
      const accion = RUTAS[`${metodo} ${ruta}`];
      const cfg = accion ? await configuracion() : null;
      if (!accion || cfg.modo === 'deshabilitado') {
        respuesta = noExiste();
        resultado = 'ruta_no_encontrada';
      } else if (cfg.modo === 'estricto' && !verificarClave(evento, cfg.clave)) {
        respuesta = error(401, 'clave_invalida', 'clave de prueba ausente o incorrecta');
        resultado = 'clave_invalida';
        log.warn('clave_invalida', { trace_id, ruta });
      } else {
        const r = await accion(evento, { repo, almacen, cola, log, reloj: reloj ?? (() => new Date()) });
        respuesta = r.respuesta;
        correlacion_id = r.correlacion_id ?? correlacion_id;
        if (respuesta.statusCode >= 400) resultado = JSON.parse(respuesta.body).error.codigo;
      }
    } catch (e) {
      respuesta = error(500, 'error_interno', 'error inesperado');
      resultado = 'error_interno';
      log.error('error_interno', { trace_id, error_tipo: e?.name ?? 'Error' });
    }

    const campos = { metodo, ruta, estado_http: respuesta.statusCode, correlacion_id, trace_id, resultado, duracion_ms: Date.now() - inicio };
    if (respuesta.statusCode >= 500) log.error('peticion_canal_emulado', campos);
    else log.info('peticion_canal_emulado', campos);
    return respuesta;
  };
}

// Dependencias reales: una tabla DynamoDB para el repositorio y el almacén emulado.
export async function crearHandlerReal(env = process.env) {
  const { crearTablaDynamo, crearRepositorioDynamo } = await import('./datos/repositorio-dynamo.mjs');
  const { crearAlmacenEmuladoDynamo } = await import('./canal/almacen-emulado-dynamo.mjs');
  const tabla = await crearTablaDynamo({ nombre: env.TABLE_NAME });
  const { leerSecretoAws } = await import('./prueba/secreto-aws.mjs');
  return crearHandler({
    leerSecreto: leerSecretoAws,
    repo: await crearRepositorioDynamo({ tabla }),
    almacen: crearAlmacenEmuladoDynamo({ tabla }),
    env,
  });
}
