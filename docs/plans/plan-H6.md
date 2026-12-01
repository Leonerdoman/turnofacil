# Plan ejecutable · H6 · Cancelar una cita por chat

**Date:** 2026-12-01
**Story:** docs/stories.md § H6
**Estimación:** 3 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H5):** "Cancelar: …" de la dueña responde `R-06` ("No entendí el mensaje…"), porque `detectarComando` solo reconoce Registrar y Vista. H6 agrega el comando Cancelar (api-contract § 3.1.2).
- **Qué construye H6:**
  1. **Intérprete de Cancelar** (función pura, ADR-008): clienta, día, hora y, si hace falta, el teléfono para desempatar.
  2. **Búsqueda en el salón del remitente** de las citas con ese nombre (sin tildes ni mayúsculas) y ese inicio exacto, solo en estados cancelables y **con inicio todavía futuro**.
  3. **Operación del dominio `cancelarPorDueña`** que lleva la cita a `cancelada_duena` (estado final) y una **escritura condicional por versión** (`actualizarCita`), para que una respuesta de la clienta al mismo tiempo no se pierda ni se pise.
  4. **Respuestas** `R-08` (cancelada), `R-09` (no encontrada) y `R-09b` (varias coincidencias). Eventos `CitaCanceladaPorLaDueña` y `CancelacionNoEncontrada`. **A la clienta no se le envía nada.**
- **AC-4 (cita que ya pasó):** hoy nadie cierra las citas al llegar su hora. El cierre llega con los recordatorios (H8), así que una cita pasada sigue en `guardada`. Por eso la búsqueda **descarta las citas cuyo inicio ya pasó**, según el reloj del Procesador. Así AC-4 se cumple desde ya y no depende de H8. Se cubre **solo con pruebas automatizadas**, que corren en la compuerta de pruebas antes de desplegar. La prueba registra la cita con un reloj fijo y después lo adelanta, porque Inv-CIT-03 no deja guardar una cita en el pasado.
- **Recordatorios:** todavía no existen (H8). H6 no crea ni borra eventos programados. El efecto "los pendientes pasan a `omitido`" queda garantizado porque el Emisor de H8 vuelve a mirar el estado antes de enviar (Inv-REC-04; api-contract § 4.3). Ver OQ-H6-3.
- **Sin cambios en el modelo de datos:** la cita ya tiene `version: 1` desde H2, y su clave `CITA#<inicio>#<seudónimo>` permite buscar por inicio exacto sin índices nuevos. Solo se agrega a la tabla la opción de escritura condicional por versión.
- **CP-01 no entra:** una cita pasada responde `R-09` ("No encontré una cita…"), no un mensaje propio.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-01, criterio 1.3 (la dueña cancela; a la clienta no se le avisa) · § 6 Rendimiento (respuesta en menos de 10 s, `[ASUNCIÓN SIN EVIDENCIA]`) · § 6 Observabilidad (alerta 3: registro o cancelación no guardada).
- **RFC:** § 1.2 RF-02 · flujo F2 · § 2.1.4 (zona fija America/Bogota; error al guardar → aviso a la dueña) · RF-12 (historia de la cita).
- **ADRs aplicables:**
  - ADR-008 · el intérprete de Cancelar son reglas deterministas en funciones puras, sin IA ni red.
  - ADR-006 · el `salon_id` sale del número del remitente; la búsqueda nunca sale de ese salón, aunque el texto nombre a una clienta de otro.
  - ADR-003 · los recordatorios de una cita cancelada no salen: el Emisor verifica el estado antes de enviar. H6 no programa nada (OQ-H6-3).
  - ADR-005 · la búsqueda y la escritura condicional pasan por el puerto `Repositorio` (memoria en pruebas, DynamoDB en Lambda).
  - ADR-007 · los registros no llevan nombre, teléfono ni texto; solo `salon_id`, `cita_id` y `estado_anterior`.
  - ADR-009 · un mensaje se procesa una sola vez (`registrarMensajeProcesado`); una reentrega no cancela dos veces ni responde dos veces.
- **Entidades del UL (domain-model):** Cita (§ 3.2) con `estado`, `inicio`, `nombre_clienta`, `telefono`, `version`; transición `guardada | confirmada | cancelada_clienta ──cancela la dueña──▶ cancelada_duena (final)`; operación `cancelarPorDueña()`; Inv-CIT-05 (un estado final no cambia nunca) e Inv-CIT-08 (solo la Cita cambia su estado). Comando de la dueña (§ 3.3) con `TipoComando = cancelar` y `ResultadoComando` `cancelada` | `no_encontrada` | `error_al_guardar`. § 6, punto 1: una cita cuyo inicio pasó no se cancela y responde "no se encontró". Recordatorio (`omitido`, Inv-REC-04).
- **Endpoints del contract:**
  - § 3.1.2 Cancelar: formato `Cancelar: <clienta>, <día>, <hora>` y con desempate `Cancelar: <clienta>, <teléfono>, <día>, <hora>`; sinónimos `cancelar`, `cancela`, `anular`; búsqueda por nombre normalizado e inicio exacto; estados cancelables; sin coincidencia → `R-09`; varias → `R-09b`; efecto → `R-08`.
  - § 3.1 normalización previa y separadores (coma o salto de línea); § 3.1.1 formatos de día y hora (los mismos de Registrar).
  - § 3.2 catálogo: `R-07`, `R-08`, `R-09`, `R-09b`.
  - § 4.2 puerto `Repositorio`: `buscarCitasParaCancelar(salon_id, nombre_normalizado, inicio, telefono?)` → `Cita[]` (solo cancelables); `actualizarCita(Cita, version_esperada)` → `ok` | `conflicto`; `agregarEvento`.
  - § 4.3 al cancelar se intenta borrar los eventos programados; si falla, el Emisor omite igual.
  - § 6.4 `error_almacen` → `R-07` y métrica de fallo de guardado.
  - Frontera E § 10.1 y § 10.2 para comprobar AC-1, AC-2 y AC-3 tras el despliegue.
- **Eventos (events.md § 2.1):** `CitaCanceladaPorLaDueña` (origen `Cita.cancelarPorDueña`, datos `estado_anterior`, clave `CitaCanceladaPorLaDueña:<mensaje_id>`) · `CancelacionNoEncontrada` (origen Procesador, datos `ambigua: boolean`, clave `CancelacionNoEncontrada:<mensaje_id>`).
- **Integration-flows FI-2:** buscar → `actualizarCita` a `cancelada_duena` + evento → pendientes a `omitido` → borrar `rec-…` y `cierre-…` → `R-08`. Caminos de error: ninguna coincidencia o estado final → `R-09`; varias → `R-09b`; carrera con la clienta → gana una sola por versión, la otra relee; falla del repositorio → `R-07`.
- **Controles de security:** § 2 STRIDE (Spoofing por `from` firmado; Repudiation: comando con `mensaje_id` y resultado) · § 4.2 matriz ("Cancelar cita: ✅ solo su salón"; nadie más) · § 6.2 (validación de entrada, texto truncado a 4.096, aislamiento entre salones con prueba obligatoria de dos salones: "la dueña A no puede cancelar ni ver citas de B, aunque escriba el nombre exacto de una clienta de B", errores sin detalle, idempotencia) · § 6.3 (minimización).
- **Observabilidad requerida:** observability-design § 1.2 (el Procesador registra comando interpretado, evento de dominio, respuesta enviada y fallo de guardado en `ERROR`) · `FalloGuardado` por operación registrar/cancelar (alerta 3, AL-06, RB-04) · `LatenciaRespuestaDueña` por comando, SLO de guardado < 10 s para registrar y cancelar · D12-4 (`correlacion_id` = `mensaje_id`) · RB de restauración, que usa los registros de `CitaCanceladaPorLaDueña`.
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros. No se toca `infra/`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`. Datos y reloj inyectados en memoria.
  - Un registro JSON por petición. Métricas por EMF en `METRICAS_ESPACIO`, sin dimensiones; solo cinco métricas tienen alarma y la de guardado se llama `FallosGuardado`.
  - Ningún secreto en el código.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`, así que se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H5) y se reutiliza

| Pieza | Estado al empezar H6 |
|---|---|
| `src/interprete/comando.mjs` | `CLAVE_REGISTRAR`, `CLAVE_VISTA`; `detectarComando` → `'registrar'` \| `'vista'` \| `null`. El comentario dice "Cancelar llega en su historia" |
| `src/interprete/registrar.mjs` | Clasifica cada trozo por su forma (día → hora → teléfono → texto). H6 reutiliza ese patrón, no la función |
| `src/interprete/fecha-hora.mjs`, `normalizar.mjs` | `leerDia`, `leerHora` (`{ambigua}` para 7, 8 y 9), `armarInicio`, `diaTexto`, `horaTexto`, `hoyColombia`; `normalizar` (minúsculas, sin tildes) |
| `src/comun/telefono.mjs`, `seudonimo.mjs` | `normalizarTelefono`, `esTelefono`; `seudonimo(telefono, clave)` |
| `src/dominio/cita.mjs` | Solo `registrarCita` |
| `src/datos/repositorio.mjs` | `guardarCita` (put con `siNoExiste`, `version: 1`), `listarCitas`, `agregarEvento`. No hay `actualizarCita` ni `buscarCitasParaCancelar` |
| `src/datos/repositorio-memoria.mjs`, `repositorio-dynamo.mjs` | `put(item, {siNoExiste})`; no hay condición por versión |
| `src/procesador/procesador.mjs` | `responder`, `falloGuardado` (`R-07` + `FallosGuardado`), atención de la aclaración (descarta con `otro_comando` si llega un comando), `noDuena` (registra `comando_de_no_duena` con `tipo_comando`) |
| `src/procesador/respuestas.mjs` | Catálogo con `R-01` a `R-07`, `R-10` a `R-13`. Falta `R-08`, `R-09`, `R-09b` |
| Pruebas que cambian | `test/interprete-registrar.test.mjs` espera que `'Cancelar: x'` dé `null`; `test/h5-solo-duena.test.mjs` cuenta los `tipo_comando` de una clienta que escribe "Cancelar: …" |

### 1.3 Lo que NO entra en H6

- Mensaje propio para una cita pasada (CP-01, cambio pendiente del backlog).
- Avisar a la clienta (fuera de alcance por decisión del PRD; Inv-AVI-01).
- Crear, omitir o borrar recordatorios y eventos programados (`rec-…`, `cierre-…`): no existen hasta H8 (OQ-H6-3).
- Cierre automático de la cita al llegar su inicio (Lambda de cierre, H8).
- Aclaración de hora ambigua para Cancelar: el contrato solo la define para Registrar (OQ-H6-2).
- Cancelar varias citas en un mismo mensaje.

---

## 2. Subtasks (vertical slice)

Capas: datos, intérprete, dominio, Procesador, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp. **Sin migraciones:** la tabla es DynamoDB sin esquema y la cita ya trae `version`.

### 2.1 Database

#### S-DB-1 · Escritura condicional por versión y búsqueda de citas para cancelar

```yaml
id: S-DB-1
title: put con siVersion en las dos tablas; actualizarCita y buscarCitasParaCancelar en el puerto Repositorio
layer: database
files:
  create: []
  modify: [src/datos/repositorio-memoria.mjs, src/datos/repositorio-dynamo.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 4.2 actualizarCita (ok | conflicto, escritura condicional por versión) y buscarCitasParaCancelar (solo estados cancelables)
  - artifact_id: external:domain
    type: docs
    description: § 3.2 estados cancelables y atributo version; Inv-CIT-05
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (puerto Repositorio), ADR-007 (sin teléfono en claves)
produce:
  - artifact_id: repo-cancelar
    type: code
    description: repo.buscarCitasParaCancelar({salon_id, inicio}) → {ok, valor: [{cita, telefono_seudonimo}]}; repo.actualizarCita(cita, {version_esperada, telefono_seudonimo}) → {ok, valor:'ok'|'conflicto'} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 40
risk: medium
```

- **Acciones:**
  1. **Tablas:** `put(item, { siNoExiste, siVersion })`. En memoria: si `siVersion` viene y el ítem guardado no existe o tiene otra `version`, devuelve `false`. En DynamoDB: `ConditionExpression: 'version = :v'` con `ExpressionAttributeValues`; `ConditionalCheckFailedException` → `false`, como ya se hace con `siNoExiste`.
  2. **`buscarCitasParaCancelar({ salon_id, inicio })`:** `query` con `pk = SALON#<salon_id>` y `skDesde = CITA#<inicio>#`; se queda con los `sk` que empiezan por ese prefijo. Devuelve cada cita sin claves, junto con el `telefono_seudonimo` que sale del final del `sk`, para poder reescribirla. **Filtra solo por estado cancelable** (`guardada`, `confirmada`, `cancelada_clienta`), como pide el contrato. El nombre, el teléfono y la hora pasada los filtra el Procesador (S-BE-3), porque comparar nombres normalizados es una regla del intérprete y no del almacén (OQ-H6-6).
  3. **`actualizarCita(cita, { version_esperada, telefono_seudonimo })`:** `put` del ítem completo con la misma clave, `version: version_esperada + 1` y `siVersion: version_esperada`. `true` → `'ok'`; `false` → `'conflicto'`.
  4. Errores del almacén → `error_almacen`, como el resto del repositorio.
  5. Batería de contrato del puerto: buscar por inicio exacto devuelve solo las citas de ese inicio y de ese salón (otra cita a las 3:30 o en otro salón no aparece); una cita `cancelada_duena` no aparece; actualizar con la versión correcta da `ok` y deja `version: 2`; actualizar otra vez con `version_esperada: 1` da `conflicto` y no cambia nada.
- **DoD:** la batería pasa con el repositorio en memoria; la clave de la cita no cambia al actualizar; ni el teléfono ni el nombre aparecen en `pk` o `sk`.

### 2.2 Backend

#### S-BE-1 · Intérprete del comando Cancelar

```yaml
id: S-BE-1
title: detectarComando reconoce Cancelar; interpretarCancelar lee clienta, día, hora y teléfono opcional por su forma
layer: backend
files:
  create: [src/interprete/cancelar.mjs]
  modify: [src/interprete/comando.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.2 formatos y sinónimos; § 3.1 normalización y separadores; § 3.1.1 formatos de día y hora
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas, funciones puras)
produce:
  - artifact_id: interprete-cancelar
    type: code
    description: detectarComando(texto) → 'registrar'|'cancelar'|'vista'|null; interpretarCancelar(texto, hoy) → {ok:true, datos:{nombre_clienta, inicio, telefono|null}} | {ok:false, motivo:'no_entendido'|'telefono_invalido'|'hora_ambigua'}
estimated_minutes: 45
risk: high
```

- **Acciones:**
  1. `CLAVE_CANCELAR = /^\s*(?:cancelar|cancela|anular)(?=$|[\s:-])\s*[:-]?/i`, en `comando.mjs`. `detectarComando` la prueba antes de Registrar y Vista. "Cancelo" no es comando de la dueña (es una palabra de la clienta, domain-model): no se agrega.
  2. `interpretarCancelar(texto, hoy)`: trunca a 4.096 caracteres, quita la palabra clave, parte por comas y saltos de línea y clasifica cada trozo por su forma, en el mismo orden que Registrar: día (`leerDia`) → hora (`leerHora`) → teléfono (`[\d+\-.() ]+` con al menos 3 dígitos) → texto.
  3. Válido si hay **exactamente** un texto (la clienta, de 1 a 80 caracteres y sin caracteres de control), un día, una hora y como mucho un teléfono. Si no → `no_entendido` (OQ-H6-1).
  4. Teléfono presente: `normalizarTelefono`; si no da un número válido → `telefono_invalido`. Hora 7, 8 o 9 sin a. m. ni p. m. → `hora_ambigua` (OQ-H6-2).
  5. `inicio = armarInicio(dia, hora)`, exactamente el mismo texto ISO que usa Registrar; por eso la búsqueda por prefijo de clave encuentra la cita. El nombre se devuelve tal como lo escribió la dueña, para repetirlo en `R-09`.
  6. Un `dd/mm` sin año usa la misma regla que Registrar (año en curso, o el siguiente si cae dentro de 60 días).
- **DoD:** los textos de AC-1, AC-2 y AC-3 (con y sin teléfono) dan `ok:true` con el inicio esperado; `Anular - Marta Díaz, …` y un dato por renglón también; el módulo no importa nada de `src/datos` ni `src/canal`.

#### S-BE-2 · Agregado Cita: `cancelarPorDueña`

```yaml
id: S-BE-2
title: cancelarPorDuena(cita, ahora) aplica la transición a cancelada_duena solo desde estados cancelables y con inicio futuro
layer: backend
files:
  create: []
  modify: [src/dominio/cita.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.2 máquina de estados, cancelarPorDueña, Inv-CIT-05, Inv-CIT-08; § 6 punto 1
produce:
  - artifact_id: dominio-cancelar
    type: code
    description: cancelarPorDuena({cita, ahora}) → {ok:true, cita:{...cita, estado:'cancelada_duena', cancelada_en}, estado_anterior} | {ok:false, motivo:'no_cancelable'}
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. `CANCELABLES = ['guardada', 'confirmada', 'cancelada_clienta']`, exportada para que el repositorio y el Procesador usen la misma lista.
  2. Estado fuera de esa lista → `no_cancelable` (Inv-CIT-05).
  3. `inicio <= ahora` → `no_cancelable`, aunque el estado siga en `guardada` porque el cierre todavía no corrió (domain-model § 6, punto 1). Es la regla que cubre AC-4.
  4. Si pasa: devuelve la cita con `estado: 'cancelada_duena'`, `cancelada_en: ahoraColombia(ahora)` y el `estado_anterior`. No toca `ultima_respuesta_valida`.
- **DoD:** desde cada estado cancelable da `ok`; desde los cuatro estados finales da `no_cancelable`; una cita `guardada` con inicio un minuto antes de `ahora` da `no_cancelable`.

#### S-BE-3 · Procesador: rama Cancelar con `R-08`, `R-09`, `R-09b` y `R-07`

```yaml
id: S-BE-3
title: El Procesador interpreta Cancelar, busca en el salón del remitente, cancela por versión, registra el evento y responde solo a la dueña
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs, src/procesador/respuestas.mjs]
consume:
  - artifact_id: interprete-cancelar
    type: code
    description: detectarComando, interpretarCancelar
  - artifact_id: dominio-cancelar
    type: code
    description: cancelarPorDuena, CANCELABLES
  - artifact_id: repo-cancelar
    type: code
    description: buscarCitasParaCancelar, actualizarCita
  - artifact_id: external:contract
    type: contract
    description: § 3.1.2 reglas; § 3.2 textos R-07, R-08, R-09, R-09b; events.md § 2.1
  - artifact_id: external:story
    type: docs
    description: H6 AC-1 a AC-4 y Verificación técnica
produce:
  - artifact_id: procesador-cancelar
    type: code
    description: procesar(MensajeEntrante) de la dueña con Cancelar → {clasificacion:'duena', resultado:'cancelada'|'no_encontrada'|'no_entendido'|'error_al_guardar', cita_id?}
estimated_minutes: 60
risk: high
```

- **Acciones:**
  1. **`respuestas.mjs`:** agregar los textos exactos del catálogo:
     - `R-08`: `Listo, cancelé la cita de {clienta} del {dia_texto} a las {hora_texto}. No le enviaremos más recordatorios.`
     - `R-09`: `No encontré una cita de {clienta} el {dia_texto} a las {hora_texto}. Revisa el nombre, el día y la hora.`
     - `R-09b`: `Hay más de una cita con ese nombre a esa hora. Escríbelo con el teléfono: Cancelar: Laura Gómez, 3001234567, 28/11, 3:00 pm`
  2. **Enrutado:** en `procesar()`, `comando === 'cancelar'` → `cancelar(mensaje, salon, inicio)`. La aclaración pendiente ya se descarta con `otro_comando` cuando llega cualquier comando, así que un "Cancelar" durante una aclaración la descarta y se procesa normal (api-contract § 3.1.1.1), sin cambios en `atenderAclaracion`.
  3. **`cancelar()`:**
     1. `comando_interpretado` con `tipo: 'cancelar'`. `interpretarCancelar(texto, hoyColombia(reloj()))`. Si no es `ok` → `R-06`, resultado `no_entendido` (OQ-H6-1, OQ-H6-2).
     2. `buscarCitasParaCancelar({ salon_id: salon.salon_id, inicio })`, con el `salon_id` **del remitente** (ADR-006). Error → `falloGuardado(…, 'cancelar', …)` → `R-07`.
     3. Filtrar: `normalizar(c.nombre_clienta) === normalizar(nombre)` (y espacios reducidos); si vino teléfono, `c.telefono === telefono`; e **inicio todavía futuro** según `reloj()`.
     4. **Ninguna** → `agregarEvento CancelacionNoEncontrada { salon_id, causado_por: mensaje_id, clave_idempotencia: 'CancelacionNoEncontrada:<mensaje_id>', datos: { ambigua: false } }` → `R-09` con `clienta` tal como la escribió la dueña, `dia_texto` y `hora_texto` del inicio leído. Resultado `no_encontrada`.
     5. **Dos o más** → el mismo evento con `ambigua: true` → `R-09b`. No cancela ninguna. Resultado `no_encontrada`.
     6. **Una** → `cancelarPorDuena({ cita, ahora: reloj() })` → `actualizarCita(nueva, { version_esperada: cita.version, telefono_seudonimo })`.
        - `conflicto`: se relee **una vez** (pasos 2 y 3) y se vuelve a aplicar. Si ahora no hay coincidencia (la clienta llevó la cita a un estado no cancelable, o el inicio pasó), sigue el camino de "ninguna". Un segundo conflicto → `R-07` con `operacion: 'cancelar'` (OQ-H6-5).
        - error del almacén → `R-07`, `FallosGuardado = 1`, resultado `error_al_guardar`; la cita conserva su estado.
     7. **Cancelada:** `agregarEvento CitaCanceladaPorLaDueña { salon_id, cita_id, causado_por: mensaje_id, clave_idempotencia: 'CitaCanceladaPorLaDueña:<mensaje_id>', datos: { estado_anterior } }`. Si falla solo el evento, la cita ya está cancelada: se responde `R-08` igual, con `ERROR` y `FallosGuardado = 1` (mismo criterio que OQ-H2-7).
     8. `R-08` con `clienta` = `nombre_clienta` guardado en la cita, `dia_texto`, `hora_texto`; `referencia { salon_id, cita_id, tipo_mensaje: 'respuesta_duena' }`. Resultado `cancelada`.
  4. **Nunca** se llama a `canal.enviarTexto` con un destino distinto de `salon.numero_duena` (US-01·1.3).
- **DoD:** AC-1 a AC-4 pasan por el handler (S-TEST-1); los textos de `R-08`, `R-09` y `R-09b` son exactamente los del catálogo; las suites de H1 a H5 siguen en verde, con los dos ajustes de S-TEST-1.

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén emulado y reloj se inyectan con `crearHandler(deps)`, como en H1 a H5.

#### S-TEST-1 · Criterios de aceptación por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1, AC-2, AC-3 y AC-4 de punta a punta, más los puntos solo automatizados de la Verificación técnica
layer: tests
files:
  create: [test/h6-cancelar.test.mjs]
  modify: [test/interprete-registrar.test.mjs, test/h5-solo-duena.test.mjs]
consume:
  - artifact_id: procesador-cancelar
    type: code
    description: handler con dependencias en memoria y reloj inyectable
  - artifact_id: obs-cancelar
    type: code
    description: registros y métrica de la rama Cancelar
  - artifact_id: external:story
    type: docs
    description: AC-1 a AC-4 y Verificación técnica de H6
produce:
  - artifact_id: suite-h6-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 60
risk: medium
```

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · cancelada y confirmación | La dueña `+573000000001` registra `Cita: Marta Díaz, 3000000130, uñas, 20/03/2105, 2:00 pm` → `R-01` · envía `Cancelar: Marta Díaz, 20/03/2105, 2:00 pm` → recibe exactamente `Listo, cancelé la cita de Marta Díaz del <dia_texto> a las 2:00 p. m. No le enviaremos más recordatorios.` con `codigo: 'R-08'` · la cita queda `cancelada_duena` con `version: 2` · hay un `CitaCanceladaPorLaDueña` con `estado_anterior: 'guardada'` · `mensajes-enviados` de `+573000000130` vacío · `Vista 20/03/2105` → `R-11` (RB-10) |
| AC-1 · sin tildes ni mayúsculas | `cancelar: marta diaz, 20/03/2105, 2pm` sobre otra cita igual → `R-08` |
| AC-2 · no encontrada | Sin cita registrada · `Cancelar: Nadia Inexistente, 21/03/2105, 6:00 pm` → exactamente `No encontré una cita de Nadia Inexistente el <dia_texto> a las 6:00 p. m. Revisa el nombre, el día y la hora.` (`R-09`) · un `CancelacionNoEncontrada` con `ambigua: false` |
| AC-3 · mismo nombre y misma hora | Dos citas `Sofía Pérez` con `3000000131` y `3000000132` el 22/03/2105 a las 5:00 pm · `Cancelar: Sofía Pérez, 22/03/2105, 5:00 pm` → `R-09b` exacto, las dos siguen `guardada`, evento con `ambigua: true` · `Cancelar: Sofía Pérez, 3000000132, 22/03/2105, 5:00 pm` → `R-08`; solo la de `…132` queda `cancelada_duena` |
| **AC-4 · cita que ya pasó (solo automatizado)** | Reloj fijo en `2026-12-01T10:00:00-05:00` · la dueña registra `Cita: Paula Gil, 3000000133, corte, 01/12/2026, 2:00 pm` → `R-01` · se adelanta el reloj a `2026-12-01T14:01:00-05:00` · `Cancelar: Paula Gil, 01/12/2026, 2:00 pm` → `R-09` exacto con `Paula Gil`, el día y `2:00 p. m.` · la cita sigue `guardada` y en `version: 1` · evento `CancelacionNoEncontrada` · ningún `CitaCanceladaPorLaDueña` |
| AC-4 · justo a la hora de inicio | Mismo caso con el reloj exactamente en `14:00:00` → `R-09` (el inicio ya llegó: `inicio <= ahora`) |
| Estado final cuenta como no encontrada | Cita sembrada en el repositorio en memoria con `estado: 'sin_confirmar'` (y otra con `cancelada_duena`) → `R-09`, sin cambios |
| Cancelar dos veces | AC-1 y después el mismo `Cancelar` con otro `mensaje_id` → `R-09` (ya es `cancelada_duena`) |
| `confirmada` y `cancelada_clienta` (solo automatizado) | Citas sembradas con esos estados → `R-08`, `estado_anterior` correcto en el evento |
| Carrera con la clienta (solo automatizado) | Repositorio envuelto: el primer `actualizarCita` da `conflicto` y entre medio la cita pasa a `confirmada` → se relee y se cancela, `estado_anterior: 'confirmada'`. Si entre medio pasa a `cancelada_duena` → `R-09` |
| `R-07` (solo automatizado) | `tabla.fallar = true` justo antes de `actualizarCita` → `R-07`, cita sin cambios, una línea `ERROR` `fallo_guardado` con `operacion: 'cancelar'`, una línea EMF `FallosGuardado: 1`, la ruta responde 202 |
| Datos incompletos | `Cancelar: Marta Díaz, 20/03/2105` (sin hora) y `Cancelar: 20/03/2105, 2:00 pm` (sin nombre) → `R-06`, sin cambios |
| Hora ambigua | `Cancelar: Marta Díaz, 20/03/2105, 8` → `R-06`, sin cambios (OQ-H6-2) |
| Teléfono de desempate inválido | `Cancelar: Sofía Pérez, 12345, 22/03/2105, 5:00 pm` → `R-06` (OQ-H6-1) |
| Aclaración pendiente | Con una aclaración de hora abierta, la dueña envía `Cancelar: …` de una cita existente → `R-08` y la aclaración queda cerrada con `otro_comando` |
| Idempotencia | El mismo `MensajeEntrante` de AC-1 procesado dos veces → un solo evento y un solo `R-08` |
| Ajustes de suites anteriores | `interprete-registrar.test.mjs`: `'Cancelar: x'` ahora da `'cancelar'` (se saca de la lista de `null`; se agrega `cancelo` como no comando). `h5-solo-duena.test.mjs`: la clienta que escribe `Cancelar: …` ahora registra `tipo_comando: 'cancelar'` (cierra OQ-H5-9); se actualizan las listas esperadas |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H5.

#### S-TEST-2 · Pruebas unitarias del intérprete y del dominio

```yaml
id: S-TEST-2
title: Tabla de casos de detectarComando, interpretarCancelar y cancelarPorDuena
layer: tests
files:
  create: [test/interprete-cancelar.test.mjs]
  modify: [test/dominio-cita.test.mjs]
consume:
  - artifact_id: interprete-cancelar
    type: code
    description: funciones puras del intérprete
  - artifact_id: dominio-cancelar
    type: code
    description: cancelarPorDuena
produce:
  - artifact_id: suite-h6-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 30
risk: low
```

- Casos mínimos: `cancelar`, `Cancela`, `ANULAR` y `cancelar -` son Cancelar; `cancelación`, `cancelo` y `quiero cancelar` no; formato con teléfono en cualquier posición (se lee por forma); un dato por renglón; dos textos (`Marta Díaz, uñas, …`) → `no_entendido`; `dd/mm` sin año con un "hoy" fijo en diciembre; un nombre de 81 caracteres → `no_entendido`. Dominio: cada estado de la máquina contra `cancelarPorDuena`, e inicio igual a `ahora` → `no_cancelable`.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad de la cancelación

```yaml
id: S-TEST-3
title: Aislamiento entre salones, solo la dueña cancela, registros sin datos personales y errores sin detalle
layer: tests
files:
  create: [test/h6-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-cancelar
    type: code
    description: handler con logger capturable
  - artifact_id: controles-cancelar
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 4.2 matriz, § 6.2 aislamiento entre salones (prueba obligatoria), § 6.3
produce:
  - artifact_id: suite-h6-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 35
risk: medium
```

| Caso | Prueba |
|---|---|
| Aislamiento entre salones (obligatoria, § 6.2) | Salones A y B. A registra `Lucía Mora` el 23/03/2105 a las 4:00 pm · la dueña B envía `Cancelar: Lucía Mora, 23/03/2105, 4:00 pm` → `R-09` de B; la cita de A sigue `guardada` · B escribe el teléfono exacto de la clienta de A → igual `R-09` |
| Clienta que escribe Cancelar | `+573000000130` (clienta de la cita de AC-1) envía `Cancelar: Marta Díaz, 20/03/2105, 2:00 pm` → nada enviado, la cita sigue `guardada`, `comando_de_no_duena` con `tipo_comando: 'cancelar'` |
| Número desconocido | `+573000000903` envía la misma cancelación → nada enviado, sin cambios |
| A la clienta no se le avisa | En AC-1, ningún `enviarTexto` con destino distinto de `+573000000001` (canal espía) |
| Registros sin datos personales | En AC-1 a AC-4, ninguna línea capturada (registros y EMF) contiene `Marta`, `Díaz`, `Nadia`, `Sofía`, `uñas`, `3000000130`, `573000000130` ni el texto del mensaje. Sí contienen `salon_id` y, si hay cita, `cita_id` |
| Eventos sin datos personales | `CitaCanceladaPorLaDueña` y `CancelacionNoEncontrada` guardados no tienen nombre, teléfono, servicio ni el texto |
| Errores sin detalle | `R-07` no incluye `error_almacen` ni detalles del almacén |
| Entrada larga | `Cancelar:` seguido de 10.000 caracteres → `R-06`, sin excepciones |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registros y métricas de la rama Cancelar

```yaml
id: S-OBS-1
title: Registros comando_interpretado, CitaCanceladaPorLaDueña, CancelacionNoEncontrada, conflicto y fallo_guardado; FallosGuardado y latencia
layer: observability
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: procesador-cancelar
    type: code
    description: ramas de cancelar()
  - artifact_id: external:observability
    type: docs
    description: § 1.2 registros del Procesador, FalloGuardado por operación, LatenciaRespuestaDueña por comando, D12-4
produce:
  - artifact_id: obs-cancelar
    type: code
    description: líneas de registro de la cancelación con componente procesador y correlacion_id = mensaje_id
estimated_minutes: 20
risk: low
```

- **Acciones:**
  1. `comando_interpretado` `{correlacion_id, salon_id, tipo: 'cancelar'}`.
  2. `CitaCanceladaPorLaDueña` en `INFO` `{correlacion_id, salon_id, cita_id, estado_anterior, resultado: 'cancelada'}`.
  3. `CancelacionNoEncontrada` en `INFO` `{correlacion_id, salon_id, ambigua, coincidencias, resultado: 'no_encontrada'}`. `coincidencias` es un número: no identifica a nadie.
  4. `cancelacion_conflicto` en `WARN` `{correlacion_id, salon_id, cita_id, intento}` cuando `actualizarCita` da `conflicto`.
  5. `fallo_guardado` en `ERROR` con `operacion: 'cancelar'` o `'evento_cita_cancelada'`, y `FallosGuardado = 1` (métrica con alarma de la plantilla; AL-06). La "dimensión por operación" del diseño queda en el campo `operacion` del registro, porque la plantilla no admite dimensiones (OQ-H6-7).
  6. `respuesta_enviada` y `LatenciaRespuestaDueña` / `RespuestaDueñaLenta` ya salen de `responder()`: no hace falta código nuevo.
  7. Ningún registro lleva nombre, teléfono, servicio ni texto (ADR-007).
- **DoD:** S-TEST-1 comprueba `CitaCanceladaPorLaDueña`, `CancelacionNoEncontrada` y la línea EMF de `FallosGuardado`; S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Controles de la cancelación

```yaml
id: S-SEC-1
title: salon_id solo del remitente, búsqueda acotada al salón, respuesta solo a la dueña, validación de entrada y errores sin detalle
layer: security
files:
  create: []
  modify: [src/interprete/cancelar.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: interprete-cancelar
    type: code
    description: lectura de la clienta y el teléfono
  - artifact_id: procesador-cancelar
    type: code
    description: búsqueda y respuesta
  - artifact_id: external:security
    type: docs
    description: § 2 STRIDE (Spoofing, Repudiation, Elevation), § 4.2 matriz, § 6.2, § 6.3
produce:
  - artifact_id: controles-cancelar
    type: code
    description: controles activos de autorización, aislamiento y validación de la cancelación
estimated_minutes: 15
risk: medium
```

- **Acciones:**
  1. **Autorización (§ 4.2):** la rama Cancelar solo se alcanza cuando `buscarSalonPorNumero(telefono_remitente)` devuelve un salón. La rama de no-dueñas (`noDuena`) sigue sin acceso a citas: solo registra `tipo_comando: 'cancelar'`.
  2. **Aislamiento (§ 6.2):** `buscarCitasParaCancelar` y `actualizarCita` reciben solo el `salon_id` del remitente; la `pk` de la búsqueda es `SALON#<ese salón>`. El intérprete no lee ni devuelve identificadores de salón.
  3. **Sin aviso a la clienta (US-01·1.3):** el único destino posible en `cancelar()` es `salon.numero_duena`.
  4. **Validación de entrada:** texto truncado a 4.096 caracteres; nombre de 1 a 80 sin caracteres de control; teléfono normalizado o rechazado.
  5. **Repudio (STRIDE R):** cada cancelación deja su evento con `causado_por = mensaje_id`.
  6. **Errores sin detalle:** `R-06`, `R-07` y `R-09` no incluyen códigos ni detalles internos. `R-09` solo repite lo que escribió la propia dueña.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-DB-1 ─────────────────────┐
S-BE-1 ──┬──────────────────┼──▶ S-BE-3 ──┬──▶ S-OBS-1 ──▶ S-TEST-1
         │                  │             └──▶ S-SEC-1 ──▶ S-TEST-3
S-BE-2 ──┴──────────────────┘
S-BE-1, S-BE-2 ──▶ S-TEST-2
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-DB-1 | — | S-BE-1, S-BE-2 |
| S-BE-1 | — | S-DB-1, S-BE-2 |
| S-BE-2 | — | S-DB-1, S-BE-1 |
| S-BE-3 | S-DB-1, S-BE-1, S-BE-2 | S-TEST-2 |
| S-TEST-2 | S-BE-1, S-BE-2 | S-DB-1, S-BE-3 |
| S-OBS-1 | S-BE-3 | S-SEC-1 |
| S-SEC-1 | S-BE-1, S-BE-3 | S-OBS-1 |
| S-TEST-1 | S-BE-3, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-3, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo van primero S-BE-1 (si la lectura no da el mismo inicio que Registrar, nunca se encuentra la cita) y S-BE-3. Total estimado: 325 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · cita cancelada y confirmación; la clienta no recibe nada | S-TEST-1, S-TEST-3 | Sí, con el canal emulado: `R-08` a la dueña y `mensajes-enviados` del teléfono de la clienta vacío |
| AC-2 · no se encontró la cita | S-TEST-1 | Sí, con el canal emulado |
| AC-3 · dos clientas con el mismo nombre a la misma hora | S-TEST-1 | Sí, con el canal emulado y dos teléfonos de prueba distintos |
| AC-4 · una cita que ya pasó no se puede cancelar | S-TEST-1 (reloj inyectado: registra en el futuro y después adelanta el reloj) | **No:** solo pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar. Hace falta una cita cuya hora ya pasó; el sistema no deja guardar citas en el pasado (Inv-CIT-03) y el reloj no se puede adelantar desde afuera |
| VT · cancelar una cita `confirmada` o `cancelada_clienta` | S-TEST-1 (citas sembradas) | No: necesita una respuesta a un recordatorio (H9) |
| VT · los recordatorios de una cita cancelada no salen | — (los recordatorios no existen todavía) | No: lo cubre H8 con el Emisor (OQ-H6-3) |
| VT · error al guardar → `R-07` | S-TEST-1 | No: hay que forzar el error |
| VT · aislamiento entre salones | S-TEST-3 | No: el canal emulado tiene un solo salón de prueba |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los artefactos de H1 a H5 que se modifican (Procesador, catálogo de respuestas, repositorio y tablas, intérprete de comandos, dominio de la cita) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (AC-4, solo automatizada).
2. `node --test` pasa completo, incluidas las suites de H1 a H5.
3. Las respuestas cumplen api-contract § 3.1.2 y § 3.2, y las rutas del canal emulado § 10.
4. Hay un registro JSON por petición.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H6-1 | Cancelación con datos faltantes, de más o con un teléfono de desempate inválido | Responde `R-06` ("No entendí el mensaje…", que ya trae el ejemplo de Cancelar) y no cambia nada | El contrato no define un rechazo propio para Cancelar, y `R-02`/`R-03` dicen "No pude guardar la cita", que no corresponde. Un texto propio sería un código nuevo en el contrato. Cambiarlo es tocar una función |
| OQ-H6-2 | Hora 7, 8 o 9 sin a. m. ni p. m. en una cancelación | `R-06`, sin preguntar ni suponer | El contrato define la aclaración solo para Registrar. Suponer la hora podría cancelar la cita equivocada; preguntar exigiría una aclaración nueva. **Efecto visible:** la dueña tiene que escribir `8 pm` o `20:00`. Agregar la aclaración después no cambia el resto |
| OQ-H6-3 | Recordatorios pendientes y eventos programados al cancelar | H6 no hace nada con ellos: todavía no existen (H8) | api-contract § 4.3 ya dice que si el borrado falla "no pasa nada grave: el emisor vuelve a verificar el estado". H8 debe (a) verificar el estado antes de enviar (Inv-REC-04) y (b) agregar a `cancelar()` el paso de pasar los pendientes a `omitido` y borrar `rec-…` y `cierre-…`. Queda anotado para el plan de H8 |
| OQ-H6-4 | Cita cuyo inicio ya pasó pero sigue en `guardada` (no hay cierre hasta H8) | Cuenta como no encontrada: el dominio exige `inicio > ahora` además del estado | Cumple domain-model § 6, punto 1, y AC-4 sin depender del cierre. Cuando exista el cierre, la regla sigue valiendo y cubre la carrera entre el inicio y el cierre. No hay costo de cambio |
| OQ-H6-5 | Conflicto de versión al cancelar | Se relee y se reintenta **una vez**; un segundo conflicto responde `R-07` | integration-flows FI-2 pide releer y volver a aplicar. Dos conflictos seguidos en la misma cita son muy raros con la cola ordenada por remitente (ADR-009). Subir el número de intentos es cambiar una constante |
| OQ-H6-6 | Dónde se compara el nombre normalizado | En el Procesador, después de una consulta por inicio exacto del salón; el repositorio solo filtra estados cancelables | El nombre se guarda como lo escribió la dueña (D9-3) y la normalización es una regla del intérprete. La consulta por prefijo `CITA#<inicio>#` devuelve muy pocas citas, así que no hace falta un índice. La firma del puerto queda `buscarCitasParaCancelar({salon_id, inicio})`, sin `nombre_normalizado` ni `telefono` (el contrato los lista como entrada). Si se prefiere la firma exacta del contrato, se mueve el filtro al repositorio sin cambiar el resultado |
| OQ-H6-7 | `FalloGuardado` "por operación" (observability-design) frente a métricas sin dimensiones | Se publica `FallosGuardado = 1` sin dimensión y la operación va en el registro | Solo cinco métricas tienen alarma y `infra/` no se cambia (mismo criterio que OQ-H2-8) |
| OQ-H6-8 | Nombre de la clienta en `R-08` y en `R-09` | `R-08` usa el nombre guardado en la cita; `R-09` repite el que escribió la dueña | En `R-08` confirma exactamente qué cita se canceló. En `R-09` no hay cita de la que sacar el nombre. Es lo que muestran los criterios AC-1 y AC-2 |
| OQ-H6-9 | Teléfono de desempate cuando no hay ambigüedad | Si viene, se usa como filtro siempre | Es más preciso y no cambia nada cuando hay una sola cita con ese nombre y ese teléfono. Si no coincide → `R-09` |
