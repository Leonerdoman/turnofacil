# Plan ejecutable · H9 · La clienta confirma o cancela respondiendo

**Date:** 2026-12-01
**Story:** docs/stories.md § H9
**Estimación:** 5 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H8)** la clienta ya recibe los dos recordatorios, pero lo que responde no cambia nada: el Procesador la reconoce como clienta, no le contesta y solo deja un registro `RespuestaNoEntendida` (OQ-H5-4). La vista ya pone `confirmada` en "Confirmadas" y `guardada`, `cancelada_clienta` y `sin_confirmar` en "Sin confirmar". El emisor ya guarda el identificador del mensaje enviado (`mensaje_salida_id`).
- **Qué construye H9:**
  1. **Clasificador de respuestas** (función pura): `baja` → `cancela` → `confirma` → `no_entendida`, sobre texto normalizado (api-contract § 3.3).
  2. **Transiciones de la cita** `confirmarPorClienta`, `cancelarPorClienta` y `cerrar` (domain-model § 3.2).
  3. **Cita asociada**: la del recordatorio citado con "responder"; si no, la del recordatorio enviado más reciente a ese teléfono; si no hay ninguno, se guarda sin efecto (RFC A7). Para eso el emisor deja dos índices nuevos al enviar.
  4. **Aplicar la respuesta** en el Procesador, sin responder nunca a la clienta. Una respuesta que llega desde la hora de inicio se guarda como no aplicada (Inv-CIT-07).
  5. **Cierre de la cita a la hora de inicio**: una tarea `cierre-<cita_id>` por cita, con el vigilante como respaldo. El estado queda fijo (`sin_confirmar`, `confirmada_cerrada` o `cancelada_clienta_cerrada`).
  6. **Historia de la cita (RF-12)**: cada respuesta, aplicada o no, y el cierre quedan guardados.
- **Se comprueba tras el despliegue:** solo AC-1 (con el canal emulado: la clienta escribe "sí" sin recordatorio y no recibe respuesta; la dueña recibe la vista del día). **AC-1 en la parte "la cita sigue en Sin confirmar", y AC-2 a AC-5, se cubren con pruebas automatizadas** con reloj fijo, que corren en la compuerta de pruebas antes de desplegar.
- **Fuera de H9:** el efecto de la baja (H10) y el aviso a la dueña cuando la clienta cancela o vuelve a confirmar (H11). H9 sí clasifica `baja` para que "no más" nunca se lea como cancelación, pero no la aplica.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-02, criterios 2.3 (confirmar), 2.4 (cancelar), 2.6 (vale la última respuesta; una no entendida no cambia nada), 2.7 (al llegar la hora el estado queda fijo) · palabras reconocidas `[ASUNCIÓN SIN EVIDENCIA]`.
- **RFC:** § 1.2 RF-06 (respuestas de la clienta), RF-10 (estado fijo al inicio), RF-12 (historia de la cita) · supuesto A7 (cita asociada) · flujo F4 (A2c: respuesta tardía; A3: no entendida).
- **ADRs aplicables:**
  - ADR-008 · intérprete determinista con listas de palabras configurables; sin modelo de lenguaje.
  - ADR-009 · respuestas del mismo teléfono en orden de llegada; un `mensaje_id` se aplica una sola vez.
  - ADR-006 · la identidad sale del número remitente, nunca del texto.
  - ADR-007 · registros y eventos sin nombre, teléfono, servicio ni texto del mensaje.
  - ADR-005 · todo pasa por el puerto `Repositorio`, con escritura condicional por versión.
  - ADR-003 · tarea a hora exacta con nombre determinista y vigilante de respaldo (se usa igual para `cierre-<cita_id>`).
- **Entidades del UL (domain-model):** Cita (§ 3.2: estados, `ultima_respuesta_valida`, transiciones, Inv-CIT-05, 06, 07, 08) · Respuesta de clienta (§ 3.6: `mensaje_id`, `cita_id`, `clasificacion`, `recibida_en`, `aplicada`; Inv-RES-01, 02, 03) · Última respuesta válida y Cierre de la cita (§ 2.2) · Recordatorio (§ 3.4, solo lectura del enviado) · Contacto de clienta (§ 3.5, para reconocer a la clienta).
- **Endpoints del contract:**
  - § 3 tabla de remitentes (clienta = número con cita o Contacto de clienta) y § 3.3 respuestas de la clienta (normalización, clasificación, orden, cita asociada, sin respuesta a la clienta, respuestas después del inicio).
  - § 2.2 POST /webhook/meta: `context.id` → `responde_a`; la reacción 👍 se normaliza a texto `👍`.
  - § 6.2 `MensajeEntrante` (`texto` puede ser `null`; `responde_a`).
  - § 4.2 `Repositorio`: `buscarCitaPorId`, `actualizarCita` (`conflicto`), `registrarMensajeProcesado`, `agregarEvento`.
  - § 4.3 carga del cierre `{ "version": 1, "cita_id": "01J…" }`, nombre `cierre-<cita_id>`, hora = `inicio`.
  - § 10.1 `responde_a` en el canal emulado (mensajes `emu.`) y § 10.2 lectura de lo enviado.
- **Eventos (events.md):** § 2.1 `CitaConfirmada` (desde `guardada`), `CitaReconfirmada` (desde `cancelada_clienta`), `CitaCanceladaPorLaClienta` (desde `guardada` o `confirmada`, con `estado_anterior`), `CitaCerrada` (`estado_final`), `CitaQuedoSinConfirmar` (`motivo`) · § 2.2 `RespuestaNoEntendida` (`respuesta_id`, `tipo_contenido`) · § 1.1 sobre común y claves de idempotencia.
- **Controles de security:** § 4.2 Authorization (ABAC: el atributo sale del remitente; la respuesta solo afecta citas del teléfono que escribe) · § 1 tabla de datos (Respuesta de clienta = PII baja) · § 6.3 minimización (RB-13).
- **Observabilidad requerida (observability-design):** D12-4 (`correlacion_id` = `mensaje_id` para respuestas y `cierre-<cita_id>` para el cierre) · § 1.2 `componente` `procesador` y `cierre` · línea 134 (Cierre: `CitaCerrada` / `CitaQuedoSinConfirmar` con motivo) · línea 153 (eventos de negocio `CitaConfirmada`, `CitaCanceladaPorLaClienta`, `CitaCerrada`, `CitaQuedoSinConfirmar`, `RespuestaNoEntendida`) · North Star 70 % a partir de `CitaCerrada`.
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros; SDK de AWS solo con `import()` dinámico. No se toca `infra/`.
  - Una sola función recibe todo; tarea a hora exacta = el cuerpo que puso el código y que no sea `{"opos":"tarea_periodica"}`; máximo 10 s por ejecución; lo que hace una tarea va en una función aparte del `handler`.
  - Métricas con alarma: solo `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`, `FallosGuardado`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`; `package.json` (`"test": "node --test"`) y CLAUDE.md declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H8) y se reutiliza

| Pieza | Estado al empezar H9 |
|---|---|
| `src/procesador/procesador.mjs` | `noDuena()` reconoce clienta por Contacto, no responde y deja un registro `RespuestaNoEntendida` para todo; `procesar()` ya descarta `mensaje_id` repetidos (`registrarMensajeProcesado`) |
| `src/dominio/cita.mjs` | `registrarCita` (estado `guardada`, `ultima_respuesta_valida: null`) y `cancelarPorDuena`; no hay transiciones de la clienta ni cierre |
| `src/dominio/vista.mjs` | Listas de "Confirmadas" y "Sin confirmar" ya incluyen todos los estados de H9 |
| `src/recordatorios/emisor.mjs` | Tras enviar guarda `mensaje_salida_id`, `enviado_en` y estado `enviado`/`enviado_tarde`; ya omite el recordatorio 2 si la cita está `cancelada_clienta` |
| `src/recordatorios/programar.mjs` | `programarRecordatorios` guarda la referencia de la cita **solo si hay recordatorios**; `omitirPendientes` al cancelar la dueña |
| `src/recordatorios/vigilante.mjs`, `programador.mjs` | Vigilante cada minuto; programador AWS / memoria / nulo con `programar`, `borrar`, `disparar` |
| `src/datos/claves.mjs` | `citaRef` (`CITAID#<cita_id>`), `recordatorio`, `agenda`, `contacto` |
| `src/arranque.mjs` | `atenderTarea` distingue tarea periódica y carga de recordatorio |
| `test/apoyo/h8.mjs` | `armarH8({ ahora })`: reloj fijo, programador en memoria, `disparar`, `vigilar`, `en(t)`, `registros`, `eventos` |

### 1.3 Lo que NO entra en H9

- Efecto de la baja (`ClientaDadaDeBaja`, `R-20`, recordatorios `omitido_por_baja`): H10. En H9 una respuesta `baja` se guarda como no aplicada y no cambia nada (Inv-CIT-06).
- Aviso a la dueña por cancelación o reconfirmación (`aviso_a_duena_v1`): H11. H9 deja los eventos `CitaCanceladaPorLaClienta` y `CitaReconfirmada` que H11 consumirá.
- Estados de entrega de Meta (`no_entregado`): no hay adaptador de Meta.

---

## 2. Subtasks (vertical slice)

Capas: dominio, intérprete, datos, Procesador, cierre, entrada de la función, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas; la clienta responde por WhatsApp y la dueña ve el resultado en la vista por chat. **Sin migraciones:** la tabla es DynamoDB sin esquema; se agregan claves nuevas.

### 2.1 Dominio e intérprete

#### S-BE-1 · Clasificador de respuestas de la clienta (función pura)

```yaml
id: S-BE-1
title: normalizarRespuesta y clasificarRespuesta con listas configurables, orden baja → cancela → confirma → no_entendida
layer: backend
files:
  create: [src/interprete/respuesta-clienta.mjs]
  modify: []
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.3 normalización, tabla de clasificación y orden de evaluación; § 2.2 reacción 👍
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas, listas configurables)
produce:
  - artifact_id: clasificador-respuesta
    type: code
    description: clasificarRespuesta(texto) → {clasificacion, tipo_contenido}; PALABRAS (listas exportadas)
estimated_minutes: 35
risk: high
```

- **Acciones:**
  1. `normalizarRespuesta(texto)`: minúsculas, sin tildes ni diéresis (NFD y quitar marcas), sin puntuación ni signos (`¿?¡!.,;:` y similares), espacios reducidos y recortados. Los emojis se conservan (Inv-RES-03).
  2. `PALABRAS = { baja: ['no mas', 'stop'], cancela: ['cancelo', 'cancelar', 'no puedo'], confirma: ['si', 'confirmo', 'listo', 'ok', '👍'] }` en una constante exportada (lista configurable, ADR-008).
  3. `clasificarRespuesta(texto)`:
     - `texto === null` → `{ clasificacion: 'no_entendida', tipo_contenido: 'otro' }`.
     - `baja`: igual a una frase o la frase seguida solo de emojis.
     - `cancela`: igual a una palabra o empieza con ella.
     - `confirma`: igual a una palabra o empieza con ella seguida de un espacio.
     - Lo demás → `no_entendida` con `tipo_contenido: 'texto'`.
  4. El 👍 se reconoce también con modificador de tono de piel (U+1F3FB a U+1F3FF), que se quita antes de comparar (OQ-H9-6).
- **DoD:** S-TEST-2 en verde; el módulo no importa nada de `src/datos`, `src/canal` ni `src/procesador`.

#### S-BE-2 · Transiciones de la Cita por la clienta y cierre (funciones puras)

```yaml
id: S-BE-2
title: confirmarPorClienta, cancelarPorClienta y cerrar en el agregado Cita
layer: backend
files:
  create: []
  modify: [src/dominio/cita.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.2 transiciones, Inv-CIT-05, 06, 07, 08; § 2.2 Última respuesta válida y Cierre de la cita
  - artifact_id: external:story
    type: docs
    description: H9 AC-2 a AC-5
produce:
  - artifact_id: dominio-cita-clienta
    type: code
    description: aplicarRespuesta({cita, clasificacion, recibida_en}) y cerrar({cita, ahora}) con resultado y evento a emitir
estimated_minutes: 35
risk: high
```

- **Acciones:**
  1. `aplicarRespuesta({ cita, clasificacion, recibida_en })` → `{ aplicada: false, motivo }` o `{ aplicada: true, cita, evento, estado_anterior }`:
     - `recibida_en >= inicio` → `{ aplicada: false, motivo: 'despues_del_inicio' }` aunque el cierre todavía no haya corrido (Inv-CIT-07, AC-5).
     - Estado final (`cancelada_duena`, `sin_confirmar`, `confirmada_cerrada`, `cancelada_clienta_cerrada`) → `{ aplicada: false, motivo: 'estado_final' }` (Inv-CIT-05).
     - `no_entendida` o `baja` → `{ aplicada: false, motivo: clasificacion }` (Inv-CIT-06, AC-4).
     - `confirma`: `guardada` → `confirmada` + `CitaConfirmada`; `cancelada_clienta` → `confirmada` + `CitaReconfirmada`; `confirmada` → `{ aplicada: false, motivo: 'sin_cambio' }`.
     - `cancela`: `guardada` o `confirmada` → `cancelada_clienta` + `CitaCanceladaPorLaClienta` con `estado_anterior`; `cancelada_clienta` → `sin_cambio`.
     - Si se aplica: `ultima_respuesta_valida = { clasificacion, recibida_en }`.
  2. `cerrar({ cita, ahora })`: si `ahora < inicio` → `{ ok: false, motivo: 'antes_del_inicio' }`; `guardada` → `sin_confirmar`; `confirmada` → `confirmada_cerrada`; `cancelada_clienta` → `cancelada_clienta_cerrada`; estado final → `{ ok: false, motivo: 'ya_final' }` (incluye `cancelada_duena`).
  3. `motivoSinConfirmar({ recordatorios, clienta_dada_de_baja_al_registrar })` → `baja` si la clienta estaba dada de baja y no salió ninguno; `no_entregable` si todos terminaron `no_entregable`, `no_entregado` o `incumplido`; `sin_respuesta` en los demás casos (events.md § 2.1). Sin recordatorios y sin baja → `sin_respuesta`.
- **DoD:** S-TEST-2 cubre la tabla completa estado × clasificación; ninguna función lee el reloj por su cuenta.

### 2.2 Database

#### S-DB-1 · Índices para la cita asociada, respuestas guardadas y agenda de cierres

```yaml
id: S-DB-1
title: registrarEnvioARespuesta, buscarRecordatorioPorMensaje, buscarUltimoRecordatorioDeTelefono, guardarRespuesta, listarRespuestasDeCita, agenda de cierres
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.3 cita asociada; § 4.2 propiedades del Repositorio; § 4.3 cierre
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (escritura condicional), ADR-007 (sin teléfono en claves: solo seudónimo)
produce:
  - artifact_id: repo-respuestas
    type: code
    description: operaciones nuevas con {ok, valor} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 50
risk: high
```

- **Diseño de claves** (nuevas en `claves.mjs`, OQ-H9-2):

| Ítem | `pk` | `sk` | Contenido |
|---|---|---|---|
| Mensaje enviado → recordatorio | `MSGSAL#<mensaje_salida_id>` | `REC` | `cita_id`, `tipo`, `telefono_seudonimo`, `enviado_en` |
| Recordatorios enviados a un teléfono | `ENVIADOS#<telefono_seudonimo>` | `<enviado_en>#<cita_id>#<tipo>` | `cita_id`, `tipo` |
| Respuesta de clienta con cita | `CITAID#<cita_id>` | `RESP#<recibida_en>#<mensaje_id>` | `mensaje_id`, `cita_id`, `salon_id`, `telefono_seudonimo`, `clasificacion`, `tipo_contenido`, `recibida_en`, `aplicada`, `motivo`, `via_asociacion` |
| Respuesta de clienta sin cita | `CONTACTO#<telefono_seudonimo>` | `RESP#<recibida_en>#<mensaje_id>` | lo mismo con `cita_id: null` |
| Agenda de cierres | `CIERREAGENDA#<AAAA-MM-DD de inicio>` | `<inicio>#<cita_id>` | `cita_id` |

- **Acciones:**
  1. `registrarEnvioARespuesta({ mensaje_salida_id, cita_id, tipo, telefono_seudonimo, enviado_en })`: `put` con `siNoExiste` de los dos primeros ítems.
  2. `buscarRecordatorioPorMensaje(mensaje_salida_id)` → `{ cita_id, tipo, telefono_seudonimo }` o `null`.
  3. `buscarUltimoRecordatorioDeTelefono(telefono_seudonimo)` → query `ENVIADOS#…`, el de `sk` mayor, o `null`.
  4. `guardarRespuesta(respuesta)` con `siNoExiste` (una por `mensaje_id`, Inv-RES-01) y `listarRespuestasDeCita(cita_id)` (query `CITAID#<cita_id>` con `skDesde: 'RESP#'`).
  5. `guardarAgendaCierre({ cita_id, inicio })` con `siNoExiste` y `listarCierresVencidos({ ahora, margen_s = 60 })`: agenda del día de `ahora` y del anterior, entradas con `inicio <= ahora − margen_s`; devuelve solo las de citas que siguen en estado no final (lee cada cita con `buscarCitaPorId`). Las entradas no se borran (el rol no tiene `DeleteItem`).
  6. Ningún ítem nuevo lleva teléfono, nombre, servicio ni texto: solo seudónimo e identificadores.
- **DoD:** batería del puerto en memoria: índice por mensaje, último por teléfono con dos envíos, respuesta repetida no duplica, cierres vencidos respetan el margen y el cambio de día, `tabla.fallar = true` → `error_almacen`.

### 2.3 Backend

#### S-BE-3 · El emisor deja los índices de respuesta y la programación crea el cierre

```yaml
id: S-BE-3
title: Al enviar un recordatorio se registra su mensaje para la respuesta; al registrar una cita se programa cierre-<cita_id>
layer: backend
files:
  create: []
  modify: [src/recordatorios/emisor.mjs, src/recordatorios/programar.mjs, src/recordatorios/programador.mjs]
consume:
  - artifact_id: repo-respuestas
    type: code
    description: registrarEnvioARespuesta, guardarAgendaCierre
  - artifact_id: external:contract
    type: contract
    description: § 4.3 nombre cierre-<cita_id>, carga {version:1, cita_id}, hora = inicio
produce:
  - artifact_id: indices-y-cierre-programado
    type: code
    description: índices de mensaje enviado y tarea de cierre por cada cita registrada
estimated_minutes: 35
risk: medium
```

- **Acciones:**
  1. En el emisor, tras un envío aceptado: `registrarEnvioARespuesta` con `mensaje_salida_id`, `cita_id`, `tipo`, el `telefono_seudonimo` de la referencia de cita y `enviado_en`. Si falla → `ERROR` `fallo_guardado` (`operacion: 'indice_respuesta'`) y `FallosGuardado = 1`; el recordatorio queda enviado igual.
  2. En `programarRecordatorios`: guardar la referencia de la cita **siempre** (hoy solo si hay recordatorios), luego `guardarAgendaCierre` y `programador.programar({ nombre: 'cierre-<cita_id>', hora_programada: cita.inicio, carga: { version: 1, cita_id } })`. Si la tarea falla → `WARN` `programacion_fallida`; el vigilante cierra igual.
  3. `nombreCierre(cita_id)` en `programador.mjs` (33 caracteres con un ULID).
  4. En `omitirPendientes` (la dueña cancela) también se intenta `borrar('cierre-<cita_id>')`; si la tarea corre igual, el cierre no hace nada con `cancelada_duena`.
- **DoD:** S-TEST-1 comprueba los índices tras un envío y la tarea `cierre-<cita_id>` con `at(<inicio>)` en zona `America/Bogota`; suites de H2 a H8 en verde.

#### S-BE-4 · Aplicar la respuesta de la clienta (Procesador)

```yaml
id: S-BE-4
title: noDuena() clasifica, asocia la cita, aplica la transición con escritura condicional y guarda la respuesta, sin responder a la clienta
layer: backend
files:
  create: [src/respuestas/aplicar-respuesta.mjs]
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: clasificador-respuesta
    type: code
    description: clasificarRespuesta
  - artifact_id: dominio-cita-clienta
    type: code
    description: aplicarRespuesta
  - artifact_id: repo-respuestas
    type: code
    description: buscarRecordatorioPorMensaje, buscarUltimoRecordatorioDeTelefono, guardarRespuesta
  - artifact_id: external:contract
    type: contract
    description: § 3 (comando de una no dueña = no entendida), § 3.3 cita asociada y sin respuesta a la clienta
produce:
  - artifact_id: aplicar-respuesta
    type: code
    description: atenderRespuesta(mensaje, telefono_seudonimo) → {clasificacion, cita_id, aplicada, motivo}
estimated_minutes: 60
risk: high
```

- **Acciones:**
  1. En `noDuena()`, si el remitente es `clienta`, llamar a `atenderRespuesta`. Un número desconocido sigue igual (sin efecto, sin respuesta). Un comando (`Cita:`, `Vista`…) escrito por la clienta se clasifica igual con `clasificarRespuesta` y termina como `no_entendida` (api-contract § 3).
  2. **Cita asociada:**
     - Si `responde_a` trae un mensaje: `buscarRecordatorioPorMensaje`. Solo se usa si su `telefono_seudonimo` es el del remitente; si no, se ignora y se registra `WARN` `responde_a_ajeno` (security § 4.2).
     - Si no: `buscarUltimoRecordatorioDeTelefono(telefono_seudonimo)`.
     - Sin ninguno → respuesta con `cita_id: null`, `aplicada: false`, `motivo: 'sin_recordatorio'` (AC-1, RFC A7).
     - `via_asociacion` = `responde_a` | `mas_reciente` | `ninguna`.
  3. Con cita: `buscarCitaPorId`, `aplicarRespuesta` con `recibida_en = mensaje.recibido_en`. Si se aplica: `actualizarCita(cita, { version_esperada, telefono_seudonimo })`; ante `conflicto`, releer y volver a aplicar **una vez** (mismo criterio que OQ-H6-5); si vuelve a chocar → `ERROR` y `FallosGuardado = 1`.
  4. Después de escribir la cita: evento `CitaConfirmada` / `CitaReconfirmada` / `CitaCanceladaPorLaClienta` con `causado_por = mensaje_id`, `datos.respuesta_id = mensaje_id` y su clave de idempotencia (events.md § 2.1). `no_entendida` → evento `RespuestaNoEntendida` (`respuesta_id`, `tipo_contenido`, `cita_id` si la hay); reemplaza el registro suelto de hoy (OQ-H5-4).
  5. Siempre: `guardarRespuesta` con `clasificacion`, `aplicada`, `motivo` (RF-12). **Nunca** se llama a `canal.enviarTexto` ni a `enviarPlantilla` (§ 3.3).
  6. `baja`: se guarda con `aplicada: false`, `motivo: 'baja'` y se registra `INFO` `baja_pendiente_h10`; H10 reemplaza esta rama.
  7. Si leer o guardar falla: `ERROR` `fallo_almacen` y se devuelve `ok: false` para que la cola reintente (el `mensaje_id` todavía no se aplicó, ver OQ-H9-5).
- **DoD:** S-TEST-1 (AC-1 a AC-5) y S-TEST-3 en verde; las suites de H5 sobre clientas y desconocidos siguen en verde (siguen sin recibir respuesta).

#### S-BE-5 · Cierre de la cita a la hora de inicio

```yaml
id: S-BE-5
title: cerrarCita({version, cita_id}, {via}) fija el estado final; el vigilante cierra lo vencido; el handler reconoce la carga del cierre
layer: backend
files:
  create: [src/recordatorios/cierre.mjs]
  modify: [src/recordatorios/vigilante.mjs, src/arranque.mjs]
consume:
  - artifact_id: dominio-cita-clienta
    type: code
    description: cerrar, motivoSinConfirmar
  - artifact_id: repo-respuestas
    type: code
    description: listarCierresVencidos
  - artifact_id: indices-y-cierre-programado
    type: code
    description: tarea cierre-<cita_id> y agenda de cierres
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md (una sola función; tareas reconocidas por su cuerpo; 10 s)
produce:
  - artifact_id: cierre
    type: code
    description: cerrarCita, esCargaCierre, paso de cierres en el vigilante y despacho en atenderTarea
estimated_minutes: 45
risk: medium
```

- **Acciones:**
  1. `esCargaCierre(c)`: `version === 1`, `cita_id` ULID y **sin** `tipo` (así no se confunde con la de recordatorio).
  2. `cerrarCita(carga, { via })`: `buscarCitaPorId`; cita inexistente → `INFO` `cierre_sin_cita`; `cerrar({ cita, ahora })`; `ya_final` → `INFO` `cierre_innecesario`; `antes_del_inicio` → no hace nada (una tarea adelantada no cierra antes de hora). Si cierra: `actualizarCita` con versión (un `conflicto` → releer una vez), luego `CitaCerrada` (`estado_final`, clave `CitaCerrada:<cita_id>`) y, si quedó `sin_confirmar`, `CitaQuedoSinConfirmar` con `motivoSinConfirmar` (lee `listarRecordatoriosDeCita`).
  3. Vigilante: después de los recordatorios, `listarCierresVencidos({ ahora, margen_s: 60 })` y `cerrarCita(..., { via: 'vigilante' })`, con un tope de 20 por ejecución (OQ-H9-4). El registro `latido_vigilante` suma `cierres_tomados`.
  4. `atenderTarea`: `esCargaRecordatorio` → emisor; si no, `esCargaCierre` → `cerrarCita` con `via: 'cierre'` y registro `tarea_cierre` (`correlacion_id = cierre-<cita_id>`, `resultado`, `duracion_ms`); otra cosa → `WARN` `evento_desconocido`. Nunca lanza.
- **DoD:** S-TEST-1 (AC-5 y camino del vigilante) en verde; la suite de H8 sigue en verde.

### 2.4 Frontend

No aplica: TurnoFácil no tiene pantallas. La clienta responde por WhatsApp y la dueña ve el resultado con el comando "Vista" (H7), que no cambia.

### 2.5 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: se reutiliza `armarH8` (reloj fijo, programador en memoria, canal emulado) desde un apoyo nuevo `test/apoyo/h9.mjs` que agrega `responder(texto, { responde_a })` como clienta y `vistaDel(dia)` como dueña. Fechas fijas.

#### S-TEST-1 · Criterios de aceptación

```yaml
id: S-TEST-1
title: AC-1 a AC-5 con reloj fijo y canal emulado, recorriendo el handler completo
layer: tests
files:
  create: [test/h9-respuestas.test.mjs, test/apoyo/h9.mjs]
  modify: []
consume:
  - artifact_id: aplicar-respuesta
    type: code
    description: respuestas de la clienta por el canal emulado
  - artifact_id: cierre
    type: code
    description: tarea de cierre y vigilante
  - artifact_id: obs-respuestas
    type: code
    description: registros y eventos
  - artifact_id: external:story
    type: docs
    description: H9 AC-1 a AC-5 y Verificación técnica
produce:
  - artifact_id: suite-h9-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 80
risk: medium
```

Reloj base: martes 1 de diciembre de 2026. Dueña `+573000000001` del "Salón de Prueba TurnoFácil"; clienta `+573000000150`. Cita base: `Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 3:00 pm`; el recordatorio 1 se dispara con el reloj en `2026-12-04T18:00:00-05:00`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · sin recordatorio no cambia nada | Cita registrada; ningún recordatorio enviado · la clienta escribe `sí` → la clienta tiene 0 mensajes enviados · la cita sigue `guardada` · `Vista 05/12/2026` → `R-10` con la cita en la lista "Sin confirmar" y "Confirmadas" en "— ninguna" · respuesta guardada con `cita_id: null`, `aplicada: false`, `motivo: 'sin_recordatorio'` |
| **AC-2 · confirmar (solo automatizado)** | Tres corridas, una por texto: `Sí`, `ok` y `👍` · tras el recordatorio 1 → la cita queda `confirmada`, `ultima_respuesta_valida.clasificacion = 'confirma'`, evento `CitaConfirmada` con `respuesta_id` · la vista del 05/12/2026 la muestra en "Confirmadas" · la clienta no recibe nada después del recordatorio |
| AC-2 · reacción y variantes | `👍🏽`, `SI!!`, `Sí, gracias`, `Confirmo` → confirman; `Listo.` → confirma |
| AC-2 · responder citando | Dos citas de la misma clienta en dos salones, cada una con su recordatorio enviado · responde `sí` con `responde_a` = mensaje del **primer** recordatorio → se confirma solo la primera aunque la segunda tenga el recordatorio más reciente (`via_asociacion: 'responde_a'`) |
| **AC-3 · cancelar (solo automatizado)** | Tras el recordatorio 1 la clienta responde `no puedo` → `cancelada_clienta`, `CitaCanceladaPorLaClienta` con `estado_anterior: 'guardada'` · la vista la muestra en "Sin confirmar" · la clienta no recibe nada · al disparar el recordatorio 2 queda `omitido` (`cita_cancelada`) |
| AC-3 · variantes | `No puedo ir`, `CANCELO`, `cancelar porfa` → cancelan; `no más` no cancela (es `baja`, sin cambio en H9) |
| **AC-4 · vale la última; no entendida no cambia (solo automatizado)** | Clienta confirmó · escribe `a qué hora era?` → la cita sigue `confirmada`, `ultima_respuesta_valida` sin cambios, evento `RespuestaNoEntendida` (`tipo_contenido: 'texto'`), **nadie** recibe un mensaje (ni la clienta ni la dueña: 0 enviados nuevos a los dos números) |
| AC-4 · la última manda | `sí` → `no puedo` → la vista la muestra en "Sin confirmar" · luego `confirmo` → `confirmada` con evento `CitaReconfirmada` · audio (`texto: null`) después → sin cambio, `tipo_contenido: 'otro'` |
| **AC-5 · estado fijo al inicio (solo automatizado)** | Recordatorio 1 enviado sin respuesta · reloj `2026-12-05T15:00:00-05:00` · se dispara `cierre-<cita_id>` → `sin_confirmar`, `CitaCerrada` (`estado_final: 'sin_confirmar'`) y `CitaQuedoSinConfirmar` (`motivo: 'sin_respuesta'`) · a las 15:10 escribe `confirmo` → sigue `sin_confirmar`, respuesta guardada con `aplicada: false`, `motivo: 'despues_del_inicio'`, sin mensajes |
| AC-5 · antes de que corra el cierre | Reloj 15:00:30, tarea de cierre perdida · la clienta escribe `confirmo` (`recibido_en` 15:00:30) → no aplicada (Inv-CIT-07) · vigilante a 15:01:00 cierra en `sin_confirmar` (`via: 'vigilante'`) |
| AC-5 · los otros estados finales | Confirmada → `confirmada_cerrada`; cancelada por la clienta → `cancelada_clienta_cerrada`; cancelada por la dueña → el cierre no hace nada · tarea disparada dos veces → un solo `CitaCerrada` |
| VT · no entregable | Todos los recordatorios `no_entregable` → `CitaQuedoSinConfirmar` con `motivo: 'no_entregable'` |
| VT · idempotencia | El mismo `mensaje_id` procesado dos veces → un solo evento y una sola respuesta guardada |
| VT · RF-12 | Tras AC-4, `listarRespuestasDeCita` muestra las respuestas en orden con `clasificacion` y `aplicada`; `eventos()` tiene `RecordatorioEnviado`, `CitaConfirmada`, `CitaCanceladaPorLaClienta`, `CitaReconfirmada` y `CitaCerrada` de esa cita |
| VT · desconocido | Un número sin citas escribe `sí` → nada guardado ni enviado (igual que H5) |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H8.

#### S-TEST-2 · Pruebas unitarias

```yaml
id: S-TEST-2
title: Tablas de casos del clasificador, de aplicarRespuesta, de cerrar y de motivoSinConfirmar, y batería del repositorio
layer: tests
files:
  create: [test/interprete-respuesta-clienta.test.mjs]
  modify: [test/dominio-cita.test.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: clasificador-respuesta
    type: code
    description: funciones puras
  - artifact_id: dominio-cita-clienta
    type: code
    description: funciones puras
  - artifact_id: repo-respuestas
    type: code
    description: operaciones nuevas del puerto
produce:
  - artifact_id: suite-h9-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 40
risk: low
```

- Clasificador: cada palabra de las tres listas con mayúsculas, tildes y signos; `no más!!` y `STOP 🙏` → `baja`; `baja` y `para` → `no_entendida`; `no puedo` → `cancela` (nunca `confirma`); `sinceramente` → `no_entendida` (el `si` exige espacio después); `okey` → `no_entendida`; `null` → `no_entendida`/`otro`; cadena vacía → `no_entendida`.
- `aplicarRespuesta`: los 7 estados × 4 clasificaciones, más `recibida_en` igual al inicio (no se aplica).
- `cerrar`: los 7 estados, y antes del inicio.
- `motivoSinConfirmar`: sin recordatorios; uno `enviado`; todos fallidos; clienta dada de baja sin envíos.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad

```yaml
id: S-TEST-3
title: La respuesta solo afecta citas del teléfono que escribe, nunca responde a la clienta y no deja datos personales
layer: tests
files:
  create: [test/h9-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: aplicar-respuesta
    type: code
    description: Procesador con logger capturable
  - artifact_id: controles-respuestas
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 4.2 Authorization, § 6.3 minimización
produce:
  - artifact_id: suite-h9-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 30
risk: medium
```

| Caso | Prueba |
|---|---|
| `responde_a` de otra clienta | La clienta B responde `no puedo` citando el recordatorio de la clienta A → la cita de A no cambia; se usa el recordatorio más reciente de B (o ninguno) y queda `WARN` `responde_a_ajeno` |
| La dueña escribe `sí` | Va por el camino de la dueña (`R-06`), no cambia ninguna cita |
| Número desconocido | `no puedo` desde un número sin citas → ninguna cita cambia, nada guardado |
| Nunca se responde a la clienta | En AC-1 a AC-5, la clienta solo tiene los recordatorios en su lista de enviados |
| Registros y eventos sin datos personales | Ninguna línea capturada ni evento ni respuesta guardada contiene nombre, servicio, teléfono ni el texto escrito (`a qué hora era`, `no puedo`); sí `mensaje_id`, `cita_id`, `salon_id`, `clasificacion`, `telefono_seudonimo` |
| Carga de cierre | `{version:1, cita_id:'x'}`, `{version:2, …}` o con campos extra → no cierra nada; el cierre siempre vuelve a leer la cita |

- **DoD:** `node --test` pasa completo.

### 2.6 Observability

#### S-OBS-1 · Registros y eventos de respuestas y cierre

```yaml
id: S-OBS-1
title: Registros del procesador y del cierre con correlacion_id, eventos de dominio con su clave de idempotencia
layer: observability
files:
  create: []
  modify: [src/respuestas/aplicar-respuesta.mjs, src/recordatorios/cierre.mjs, src/arranque.mjs]
consume:
  - artifact_id: aplicar-respuesta
    type: code
    description: ramas de la respuesta
  - artifact_id: cierre
    type: code
    description: ramas del cierre
  - artifact_id: external:observability
    type: docs
    description: D12-4, § 1.2 componentes procesador y cierre, eventos de negocio, North Star
produce:
  - artifact_id: obs-respuestas
    type: code
    description: líneas de registro JSON y eventos de dominio
estimated_minutes: 25
risk: low
```

- **Acciones:**
  1. Procesador (`componente: 'procesador'`, `correlacion_id = mensaje_id`): `respuesta_clasificada` con `telefono_seudonimo`, `clasificacion`, `tipo_contenido`, `via_asociacion`, `cita_id`, `aplicada`, `motivo`, `duracion_ms`; además una línea con el nombre del evento (`CitaConfirmada`, `CitaReconfirmada`, `CitaCanceladaPorLaClienta`, `RespuestaNoEntendida`).
  2. Cierre (`componente: 'cierre'`, `correlacion_id = cierre-<cita_id>`): `CitaCerrada` con `estado_final` y `via`; `CitaQuedoSinConfirmar` con `motivo`; `cierre_innecesario`; `cierre_conflicto` en `WARN`.
  3. Eventos con `agregarEvento` y las claves de events.md (`CitaConfirmada:<respuesta_id>`, `CitaCerrada:<cita_id>`, etc.).
  4. Métricas: solo `FallosGuardado = 1` cuando no se puede guardar la cita, la respuesta o un índice. No se publican métricas nuevas sin alarma (OQ-H9-7).
- **DoD:** S-TEST-1 comprueba los registros y eventos; S-TEST-3 comprueba que no tienen datos personales.

### 2.7 Security

#### S-SEC-1 · Controles de las respuestas y del cierre

```yaml
id: S-SEC-1
title: Identidad por número, cita asociada solo del mismo teléfono, sin respuesta a la clienta, minimización, carga de cierre validada
layer: security
files:
  create: []
  modify: [src/respuestas/aplicar-respuesta.mjs, src/recordatorios/cierre.mjs]
consume:
  - artifact_id: aplicar-respuesta
    type: code
    description: asociación de la cita
  - artifact_id: cierre
    type: code
    description: validación de la carga
  - artifact_id: external:security
    type: docs
    description: § 4.2 ABAC por remitente; § 1 Respuesta de clienta (PII baja); § 6.3 minimización
produce:
  - artifact_id: controles-respuestas
    type: code
    description: controles activos de autorización, validación y minimización
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. **Authorization (§ 4.2):** la cita solo se busca desde el seudónimo del número remitente; un `responde_a` que apunta a un recordatorio de otro teléfono se ignora. El texto nunca aporta identificadores.
  2. **Spoofing:** la entrada sigue siendo la del webhook firmado o la del canal emulado con clave (H1, H5); no cambia.
  3. **Information disclosure:** a la clienta no se le contesta nada (no revela si la cita existe); la respuesta guardada no guarda el texto, solo la clasificación (ADR-007, OQ-H9-3).
  4. **Validación:** `responde_a` se usa solo como clave de búsqueda (`MSGSAL#…`), con largo máximo 256; la carga de cierre se valida con `esCargaCierre` y el cierre relee la cita.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ─────────────────────────────┐
S-BE-2 ──┬──────────────────────────┼──▶ S-BE-4 (aplicar respuesta) ──┬──▶ S-SEC-1
S-DB-1 ──┼──▶ S-BE-3 (índices/cierre)┘                                ├──▶ S-OBS-1
         └──────────────────────────────▶ S-BE-5 (cierre) ◀── S-BE-3  ┘
S-BE-4, S-BE-5, S-OBS-1 ──▶ S-TEST-1
S-BE-1, S-BE-2, S-DB-1  ──▶ S-TEST-2
S-BE-4, S-SEC-1         ──▶ S-TEST-3
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-BE-1 | — | S-BE-2, S-DB-1 |
| S-BE-2 | — | S-BE-1, S-DB-1 |
| S-DB-1 | — | S-BE-1, S-BE-2 |
| S-BE-3 | S-DB-1 | S-BE-1, S-BE-2 |
| S-BE-4 | S-BE-1, S-BE-2, S-DB-1, S-BE-3 | S-BE-5 |
| S-BE-5 | S-BE-2, S-DB-1, S-BE-3 | S-BE-4 |
| S-SEC-1 | S-BE-4, S-BE-5 | S-OBS-1 |
| S-OBS-1 | S-BE-4, S-BE-5 | S-SEC-1 |
| S-TEST-2 | S-BE-1, S-BE-2, S-DB-1 | S-BE-3 a S-BE-5 |
| S-TEST-1 | S-BE-4, S-BE-5, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-4, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo van primero S-BE-1 (una palabra mal leída confirma o cancela lo que la clienta no quiso) y S-BE-2 (las transiciones y el estado fijo son la regla de negocio). Total estimado: 455 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · responder sin recordatorio no cambia nada | S-TEST-1 (sin respuesta a la clienta; la cita en "Sin confirmar") | **En parte.** Con el canal emulado: la clienta escribe "sí" y su lista de enviados queda vacía; la dueña pide la vista del día y la recibe. Que la cita esté en "Sin confirmar" lo cubren las pruebas automatizadas, porque la vista llega como un solo texto con el día de la semana, que cambia con la fecha de cada corrida |
| AC-2 · confirmar con "Sí", "ok" o 👍 | S-TEST-1 (las tres palabras, reloj fijo para enviar el recordatorio) | **No.** Hace falta que la clienta haya recibido un recordatorio, y desde afuera no se puede adelantar el reloj ni hay una entrada de prueba que lo envíe en el momento. Lo cubren las pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar |
| AC-3 · cancelar con "no puedo" | S-TEST-1 | **No.** Mismo motivo que AC-2. Lo cubren las pruebas automatizadas |
| AC-4 · vale la última y una no entendida no cambia | S-TEST-1 (confirmada, luego "a qué hora era?") | **No.** Parte de una cita ya confirmada, y confirmarla necesita un recordatorio enviado, que desde afuera no se puede provocar. Lo cubren las pruebas automatizadas |
| AC-5 · al llegar la hora el estado queda fijo | S-TEST-1 (reloj en el inicio, cierre por tarea y por vigilante) | **No.** Hace falta que llegue la hora de la cita, y desde afuera no se puede adelantar el reloj ni registrar citas en el pasado. Lo cubren las pruebas automatizadas |
| VT · cita asociada, idempotencia, RF-12 | S-TEST-1 | No |
| VT · solo citas del teléfono que escribe, sin datos personales | S-TEST-3 | No |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los archivos de H1 a H8 que se modifican (Procesador, Cita, emisor, programación, vigilante, repositorio, claves, arranque) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (AC-2 a AC-5, y la parte de la lista en AC-1, solo con pruebas automatizadas).
2. `node --test` pasa completo, incluidas las suites de H1 a H8.
3. Las respuestas de la clienta cumplen api-contract § 3.3 (clasificación, cita asociada, sin respuesta) y la carga del cierre § 4.3.
4. Hay un registro JSON por mensaje procesado y por tarea.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H9-1 | Cierre de la cita | Entra en H9: tarea `cierre-<cita_id>` a la hora de inicio, creada al registrar, con el vigilante como respaldo | AC-5 pide que la cita "quede sin confirmar"; ninguna otra historia la construye (H8 la dejó para H9). Usa el mismo programador y vigilante de H8 |
| OQ-H9-2 | Encontrar la cita asociada | Dos índices nuevos que deja el emisor al enviar: mensaje enviado → recordatorio, y recordatorios enviados por teléfono (seudónimo) | No hay índices secundarios y no se toca `infra/`. Si el índice no se alcanza a guardar, la respuesta cae al "más reciente" o queda sin cita; se alerta con `FallosGuardado` |
| OQ-H9-3 | Guardar el texto de la respuesta | No se guarda: solo la clasificación y el tipo de contenido | ADR-007 y minimización (security § 6.3). La medición del piloto sobre palabras no reconocidas pierde el texto; guardarlo exige reabrir Seguridad |
| OQ-H9-4 | Tope de cierres por ejecución del vigilante | 20, además de los 20 recordatorios | Cabe en 10 s con el volumen del piloto. Subirlo es una constante |
| OQ-H9-5 | Falla del almacén a mitad de una respuesta | Se devuelve error para que la cola reintente | Hoy el `mensaje_id` se marca procesado al empezar, así que un reintento se descartaría como repetido. Se acepta ese riesgo (raro, y la clienta puede volver a escribir); corregirlo es mover la marca al final, un cambio acotado al Procesador que afecta a todas las historias |
| OQ-H9-6 | 👍 con tono de piel | Se reconoce como confirmación | Es la forma más común de la misma reacción. Es una línea del normalizador |
| OQ-H9-7 | Métricas de negocio (confirmadas, canceladas, cerradas) | Solo registros y eventos; ninguna métrica nueva | En este ambiente solo 5 métricas tienen alarma y el panel de negocio se arma desde los eventos. Agregar una métrica es una línea |
| OQ-H9-8 | Confirmar una cita ya confirmada (o cancelar una ya cancelada) | No se escribe la cita; la respuesta se guarda con `aplicada: false`, `motivo: 'sin_cambio'` | domain-model § 3.6 define `aplicada` falso cuando no cambia el estado. El estado resultante es el mismo |
| OQ-H9-9 | Respuesta que llega después del inicio pero antes de que corra el cierre | No se aplica (se compara `recibido_en` con `inicio`) | Inv-CIT-07 habla del inicio, no del cierre; así el resultado no depende de cuándo corre la tarea |
| OQ-H9-10 | Riesgo de las palabras reconocidas | Listas de api-contract § 3.3 tal cual, `[ASUNCIÓN SIN EVIDENCIA]` (PRD § 5) | Son configuración (ADR-008); cada cambio debe registrarse con fecha para la medición del piloto |
