# Plan ejecutable · H8 · Enviar los dos recordatorios a la clienta

**Date:** 2026-12-01
**Story:** docs/stories.md § H8
**Estimación:** 8 puntos (no se parte: ver OQ-H8-10)
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H7) no existe nada de recordatorios.** La confirmación `R-01` ya termina con "Le enviaremos los recordatorios." (AC-1 ya se cumple), el evento `CitaRegistrada` sale con `recordatorios_programados: []` y la plantilla de los dos recordatorios ya está en `src/canal/plantillas.mjs`. El canal emulado ya sabe `enviarPlantilla`.
- **Qué construye H8:**
  1. **Cálculo de horas** (función pura): recordatorio 1 a las 18:00 de Colombia del día anterior; recordatorio 2 al inicio menos 2 h; si una hora ya pasó al registrar, ese recordatorio no se crea (Inv-REC-02, AC-4).
  2. **Recordatorio guardado** en la tabla, con estado, intentos y retraso (RF-12), y **reserva atómica** `reservarEnvio` para que nunca salga dos veces (Inv-REC-03).
  3. **Tarea a hora exacta** por recordatorio (`rec-<cita_id>-<tipo>`, carga solo con identificadores) creada al registrar, con el programador de AWS que ya trae el ambiente.
  4. **Emisor:** recibe esa tarea, verifica la cita justo antes de enviar (cancelada → `omitido`, AC-5; confirmada → el 2 sale igual, AC-3), envía la plantilla y mide el retraso.
  5. **Vigilante** en la tarea periódica de cada minuto: envía lo vencido, reintenta lo que falló de forma pasajera (AC-6) y marca `incumplido` lo que pasó de 5 minutos.
  6. **Cancelar por la dueña** deja los recordatorios pendientes en `omitido` e intenta borrar sus tareas.
  7. **Métricas con alarma** del ambiente: `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`.
- **AC-2 a AC-6 se cubren solo con pruebas automatizadas** con reloj fijo y canal falso, que corren en la compuerta de pruebas antes de desplegar. Desde afuera no se puede adelantar el reloj ni provocar una falla del canal. **AC-1 se comprueba tras el despliegue** con el canal emulado.
- **Dos ajustes al diseño por el ambiente fijo** (ver § 5): los reintentos de 10 s y 30 s pasan al vigilante (cada ejecución dura como máximo 10 s, OQ-H8-1), y las métricas usan los nombres que tienen alarma en el ambiente (OQ-H8-2).

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-02, criterios 2.1 (recordatorio del día antes), 2.2 (2 horas antes, aunque haya confirmado), 2.8 (si un momento ya pasó, sale solo el que falta) · § 6 Rendimiento (retraso máximo 5 min, `[ASUNCIÓN SIN EVIDENCIA]`) y avisos al equipo cuando un recordatorio no sale, sale tarde o no se entrega · § 7 (costo por mensaje sin validar).
- **RFC:** § 1.2 RF-04, RF-05 (y RF-12: cada envío queda en la historia de la cita) · § 2.1.4 (tres capas: hora exacta, vigilante, alarmas; verificaciones justo antes de enviar; tabla "Qué pasa si un envío falla") · § 5 Decisión 5.3 (evento exacto con vigilante) y 5.4 (reintentos acotados) · supuesto A1 (plantillas aprobadas por Meta) · § 6.2 (validar puntualidad, camino del vigilante y fallas simuladas).
- **ADRs aplicables:**
  - ADR-002 · se envía por el puerto `CanalWhatsApp` con `enviarPlantilla`; hoy el adaptador es el emulado.
  - ADR-003 · una tarea de una sola vez por recordatorio con nombre determinista `rec-<cita>-<tipo>`, carga con identificadores opacos, vigilante cada minuto y `reservarEnvio` atómica.
  - ADR-004 · transitorio → reintentos mientras el retraso sea < 300 s; luego el 2 queda `incumplido` y el 1 se reintenta cada 5 min hasta la hora del 2; permanente → `no_entregable` sin reintento; una alarma por cada falla.
  - ADR-005 · todo pasa por el puerto `Repositorio` (memoria en pruebas, DynamoDB en Lambda); la reserva depende de la escritura condicional.
  - ADR-007 · registros, eventos y cargas de tareas sin nombre, teléfono, servicio ni texto.
- **Entidades del UL (domain-model):** Recordatorio (§ 3.4: `cita_id + tipo`, `TipoRecordatorio` `dia_antes` | `dos_horas_antes`, `hora_programada`, `EstadoRecordatorio`, `intentos`, `enviado_en`, `retraso_s`; Inv-REC-01 a Inv-REC-06) · Recordatorio 1, Recordatorio 2, Hora programada, Retraso, Reserva de envío, Omitido, Incumplido, No entregable (§ 2.2) · Cita (§ 3.2, estados) · Salón (`nombre_salon`, `envio_activo`) · Contacto de clienta (condición) · RB-03, RB-06, RB-07, RB-13.
- **Endpoints del contract:**
  - § 3.4 plantillas `recordatorio_dia_antes_v1` y `recordatorio_dos_horas_v1`, variables en orden `clienta`, `servicio`, `nombre_salon`, `hora_texto`.
  - § 4.1 puerto `CanalWhatsApp.enviarPlantilla` y la clasificación `transitorio` | `permanente` de `ErrorCanal`.
  - § 4.2 puerto `Repositorio`: `guardarRecordatorio`, `reservarEnvio`, `listarRecordatoriosVencidos`, `buscarCitaPorId`, `agregarEvento`.
  - § 4.3 cargas: `{ "version": 1, "cita_id": "01J…", "tipo": "dia_antes" }`; crear con un nombre que ya existe = éxito; al cancelar se intenta borrar y, si falla, el emisor deja `omitido`.
  - § 10.2 y § 10.3: el canal emulado guarda las plantillas enviadas y nunca devuelve `ErrorCanal` (por eso AC-6 es solo automatizado).
- **Eventos (events.md § 2.1 y § 2.2):** `CitaRegistrada.datos.recordatorios_programados` · `CitaCanceladaPorLaDueña` (pasa los pendientes a `omitido`) · `RecordatorioEnviado` (`tipo`, `retraso_s`, `via`, `intentos`, `tarde`; clave `RecordatorioEnviado:<cita_id>:<tipo>`) · `RecordatorioOmitido` (`motivo: cita_cancelada | clienta_dada_de_baja | envio_apagado`) · `RecordatorioIncumplido` (`intentos`, `ultimo_error`) · `MensajeNoEntregado` (`origen: rechazo_envio`).
- **Controles de security:** § 2.5 Emisor (Spoofing: solo el rol del programador invoca, el emisor vuelve a leer la cita y no confía en la carga; Tampering: tareas solo en el grupo propio, carga con identificadores opacos; Information disclosure: carga sin nombre ni teléfono) · § 2.6 Vigilante (solo la regla programada lo invoca) · § 6.3 minimización (RB-13).
- **Observabilidad requerida (observability-design):** D12-3 (avisos P1) · D12-4 (`correlacion_id` de la cadena programada = `rec-<cita>-<tipo>`) · § 1.2 registros del Emisor (reserva ganada o perdida, verificación previa, cada intento, `RecordatorioEnviado` con `retraso_s` y `via`, `RecordatorioIncumplido` y `MensajeNoEntregado` en `ERROR`) y del Vigilante (latido con vencidos encontrados y tomados) · alarmas AL-01 a AL-04 · SLO de recordatorios (≤ 300 s al 99 %).
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros; el SDK de AWS solo con `import()` dinámico en Lambda. No se toca `infra/`.
  - Una sola función recibe todo: tarea periódica = `{"opos":"tarea_periodica"}`; tarea a hora exacta = el cuerpo que puso el código. Máximo 10 s por ejecución. Lo que hace una tarea va en una función aparte del `handler`, con sus pruebas.
  - Tareas a hora exacta solo con `CreateScheduleCommand` en `PROGRAMADOR_GRUPO`, rol `PROGRAMADOR_ROL`, destino `FUNCION_ARN`, `at(AAAA-MM-DDThh:mm:ss)` con zona, `FlexibleTimeWindow OFF`, `ActionAfterCompletion DELETE`, `Name` de hasta 64 caracteres.
  - Métricas con alarma: `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`, `FallosGuardado`, por EMF sin dimensiones en `METRICAS_ESPACIO`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`, así que se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H7) y se reutiliza

| Pieza | Estado al empezar H8 |
|---|---|
| `src/procesador/respuestas.mjs` | `R-01` termina con "Le enviaremos los recordatorios." · `R-08` con "No le enviaremos más recordatorios." |
| `src/procesador/procesador.mjs` | `completarRegistro` guarda la cita, asegura el contacto y registra `CitaRegistrada` con `recordatorios_programados: []` · `cancelada()` registra `CitaCanceladaPorLaDueña` |
| `src/canal/plantillas.mjs` | Textos de `recordatorio_dia_antes_v1` y `recordatorio_dos_horas_v1`; no repite el punto tras `3:00 p. m.` |
| `src/canal/canal-emulado.mjs` | `enviarPlantilla` guarda el envío con `forma: 'plantilla'`, `tipo_mensaje` y `cita_id`; nunca falla |
| `src/datos/repositorio.mjs` + tablas | `put` con `siNoExiste` y `siVersion` (memoria y DynamoDB); `query` por `pk` y `skDesde`; sin borrado (el rol no tiene `DeleteItem`) |
| `src/datos/claves.mjs` | Cita en `SALON#<salon_id>` / `CITA#<inicio>#<seudónimo>`: **no hay búsqueda por `cita_id`** |
| `src/interprete/fecha-hora.mjs` | `horaTexto(inicio)` → `3:00 p. m.` · `diaTexto` |
| `src/comun/hora.mjs`, `metricas.mjs`, `log.mjs` | `ahoraColombia`, métricas EMF sin dimensiones, registros JSON con `componente` |
| `src/arranque.mjs` | `crearHandler(deps)` solo atiende peticiones HTTP |

### 1.3 Lo que NO entra en H8

- Respuestas de la clienta y cierre de la cita al llegar el inicio (`cierre-<cita_id>`): H9.
- Baja de la clienta y cita registrada con la clienta ya dada de baja (sin recordatorios, aviso en `R-01b`): H10. H8 solo **verifica** la condición del contacto justo antes de enviar (RF-05), que hoy siempre es `activa`.
- Estados de entrega de Meta (`no_entregado` por webhook): no hay adaptador de Meta; el emulado no genera estados (§ 10.3).
- Adaptador real de Meta y su tabla de códigos de error (ADR-002, cuando exista la cuenta).
- Reprogramar pendientes desde soporte (H12).

---

## 2. Subtasks (vertical slice)

Capas: dominio, datos, programador, emisor, vigilante, Procesador, entrada de la función, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas; la clienta recibe los recordatorios por WhatsApp. **Sin migraciones:** la tabla es DynamoDB sin esquema; se agregan claves nuevas.

### 2.1 Dominio

#### S-BE-1 · Cálculo de horas y reglas del recordatorio (funciones puras)

```yaml
id: S-BE-1
title: horasDeRecordatorio, verificación previa al envío y decisión tras un error, sin red ni almacén
layer: backend
files:
  create: [src/dominio/recordatorio.mjs]
  modify: []
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.4 Recordatorio (estados, Inv-REC-01 a 06), § 2.2 glosario, RB-03, RB-06, RB-07
  - artifact_id: external:adrs
    type: docs
    description: ADR-003 (18:00 del día anterior; inicio − 2 h), ADR-004 (5 min; el 1 cada 5 min hasta la hora del 2)
produce:
  - artifact_id: dominio-recordatorio
    type: code
    description: horasDeRecordatorio, decidirEnvio, decidirTrasError, TIPOS, LIMITE_RETRASO_S
estimated_minutes: 40
risk: high
```

- **Acciones:**
  1. `horasDeRecordatorio({ inicio, ahora })` → lista de `{ tipo, hora_programada }`:
     - `dia_antes`: el día de calendario anterior al día local de `inicio`, a las `18:00:00-05:00` (aritmética de fecha, no restar 24 h; cambio de mes y de año).
     - `dos_horas_antes`: `inicio − 2 h`, en formato `-05:00`.
     - Se omite el que tenga `hora_programada <= ahora` (Inv-REC-02). Puede devolver 0, 1 o 2.
  2. `decidirEnvio({ recordatorio, cita, salon, contacto })` → `enviar` | `{ omitir: 'cita_cancelada' | 'clienta_dada_de_baja' | 'envio_apagado' }`:
     - cita en `cancelada_duena`, `cancelada_clienta` o `cancelada_clienta_cerrada` → `cita_cancelada`;
     - contacto `dada_de_baja` → `clienta_dada_de_baja`;
     - `salon.envio_activo === false` → `envio_apagado` (interruptor general, RFC rollback);
     - `confirmada`: el 2 **se envía** (RB-06, AC-3); el 1 también, porque al registrarse nunca llega confirmado antes de recibirlo (OQ-H8-6);
     - cita que no existe o sin teléfono (`datos_borrados`) → `cita_cancelada` (OQ-H8-7).
  3. `decidirTrasError({ recordatorio, error, ahora })`:
     - `permanente` → `no_entregable`;
     - `transitorio` y retraso < 300 s → `reintentar` con `proximo_intento_en = ahora` (lo toma el vigilante en el minuto siguiente, OQ-H8-1);
     - `transitorio` y retraso ≥ 300 s → el 2 queda `incumplido`; el 1 queda `reintentar` con `proximo_intento_en = ahora + 300 s` salvo que ya llegó la hora del 2 (`inicio − 2 h`), y entonces `incumplido`.
  4. Exporta `TIPOS = ['dia_antes', 'dos_horas_antes']`, `PLANTILLA_DE_TIPO` y `LIMITE_RETRASO_S = 300`.
- **DoD:** S-TEST-2 en verde; el módulo no importa nada de `src/datos`, `src/canal` ni `src/procesador`.

### 2.2 Database

#### S-DB-1 · Recordatorios en el puerto Repositorio

```yaml
id: S-DB-1
title: guardarRecordatorio, buscarCitaPorId, leerRecordatorio, reservarEnvio, actualizarRecordatorio, listarRecordatoriosVencidos y listarRecordatoriosDeCita
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 4.2 guardarRecordatorio (uno por cita y tipo), reservarEnvio (programado/reintentar → enviando), listarRecordatoriosVencidos(ahora, margen_s = 60), buscarCitaPorId
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (escritura condicional), ADR-007 (sin teléfono en claves ni en el recordatorio)
produce:
  - artifact_id: repo-recordatorios
    type: code
    description: operaciones de recordatorio con {ok, valor} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 60
risk: high
```

- **Diseño de claves** (nuevas en `claves.mjs`, OQ-H8-3):

| Ítem | `pk` | `sk` | Contenido |
|---|---|---|---|
| Referencia de cita | `CITAID#<cita_id>` | `CITA` | `salon_id`, `inicio`, `telefono_seudonimo` (para llegar a la cita solo con su id) |
| Recordatorio | `CITAID#<cita_id>` | `REC#<tipo>` | `cita_id`, `salon_id`, `tipo`, `hora_programada`, `estado`, `version`, `intentos[]`, `proximo_intento_en`, `enviado_en`, `retraso_s`, `via` |
| Agenda del vigilante | `RECAGENDA#<AAAA-MM-DD de hora_programada>` | `<hora_programada>#<cita_id>#<tipo>` | solo `cita_id` y `tipo` |

- **Acciones:**
  1. `guardarRecordatorio(rec)`: `put` con `siNoExiste` del recordatorio (estado `programado`, `version: 1`, `intentos: []`) y de su entrada de agenda. Si ya existe → `ok` sin pisar (un registro reintentado no duplica, Inv-REC-01).
  2. `guardarReferenciaCita({ cita_id, salon_id, inicio, telefono_seudonimo })` con `siNoExiste`, y `buscarCitaPorId(cita_id)` → lee la referencia y luego `claves.cita(...)` → `{ cita, telefono_seudonimo }` o `null`.
  3. `leerRecordatorio(cita_id, tipo)` y `listarRecordatoriosDeCita(cita_id)` (query `CITAID#<cita_id>` con `skDesde: 'REC#'`).
  4. `reservarEnvio(cita_id, tipo)`: lee; si `estado` ∉ {`programado`, `reintentar`} → `perdida`; si no, `put` con `estado: 'enviando'` y `siVersion` → `ganada` o `perdida` (Inv-REC-03).
  5. `actualizarRecordatorio(rec, { version_esperada })` → `ok` | `conflicto` (para `enviado`, `enviado_tarde`, `omitido`, `reintentar`, `incumplido`, `no_entregable`).
  6. `listarRecordatoriosVencidos({ ahora, margen_s = 60 })`: consulta la agenda del día de `ahora` y del día anterior (en Colombia), toma las entradas con hora ≤ `ahora`, lee cada recordatorio y devuelve los que están en `programado` con hora ≤ `ahora − margen_s`, o en `reintentar` con `proximo_intento_en` ≤ `ahora`, o en `enviando` con más de 60 s sin cambio (ejecución cortada a mitad, OQ-H8-8). Las entradas de agenda no se borran (el rol no tiene `DeleteItem`); el volumen es de unos 340 por mes.
  7. Batería del puerto: uno por (cita, tipo); dos reservas seguidas → `ganada` y `perdida`; reservar `enviado` u `omitido` → `perdida`; vencidos respeta el margen de 60 s, el cambio de día y `proximo_intento_en`; `tabla.fallar = true` → `error_almacen`.
- **DoD:** la batería pasa con el repositorio en memoria; ninguna clave ni atributo nuevo lleva teléfono, nombre ni servicio.

### 2.3 Backend

#### S-BE-2 · Puerto Programador (tareas a hora exacta)

```yaml
id: S-BE-2
title: Programador con adaptador de AWS Scheduler (import dinámico), adaptador en memoria para pruebas y adaptador nulo sin configuración
layer: backend
files:
  create: [src/recordatorios/programador.mjs, src/recordatorios/programador-aws.mjs]
  modify: []
consume:
  - artifact_id: external:contract
    type: contract
    description: § 4.3 nombre rec-<cita_id>-<tipo>, carga {version:1, cita_id, tipo}, nombre repetido = éxito, borrar al cancelar
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md "Tareas a hora exacta" (CreateScheduleCommand, PROGRAMADOR_GRUPO, PROGRAMADOR_ROL, FUNCION_ARN, at(), DELETE)
produce:
  - artifact_id: programador
    type: code
    description: programar({nombre, hora_programada, carga}) y borrar(nombre) → {ok} | {ok:false, error}; crearProgramadorMemoria() con lista inspeccionable
estimated_minutes: 40
risk: medium
```

- **Acciones:**
  1. `crearProgramadorAws(env)`: `import('@aws-sdk/client-scheduler')` dentro de la función. `CreateScheduleCommand` con `Name`, `GroupName = PROGRAMADOR_GRUPO`, `ScheduleExpression = at(AAAA-MM-DDThh:mm:ss)` (hora local), `ScheduleExpressionTimezone = 'America/Bogota'`, `FlexibleTimeWindow: { Mode: 'OFF' }`, `ActionAfterCompletion: 'DELETE'`, `Target: { Arn: FUNCION_ARN, RoleArn: PROGRAMADOR_ROL, Input: JSON.stringify(carga) }`. `ConflictException` → `ok` (nombre repetido = éxito).
  2. `borrar(nombre)`: `DeleteScheduleCommand`; `ResourceNotFoundException` → `ok` (ya corrió o no existía).
  3. Sin `PROGRAMADOR_GRUPO`, `PROGRAMADOR_ROL` o `FUNCION_ARN` → programador nulo que devuelve `{ ok:false, error:{ codigo:'programador_no_configurado' } }`: el vigilante cubre el envío (OQ-H8-4).
  4. `nombreTarea(cita_id, tipo)` → `rec-<cita_id>-<tipo>` (46 caracteres con un ULID: cabe en 64).
  5. `crearProgramadorMemoria()` para pruebas: guarda las tareas, permite forzar fallas y `disparar(nombre)` para simular la ejecución.
- **DoD:** S-TEST-2 cubre nombre, expresión `at()`, carga sin datos personales, nombre repetido y programador nulo; ninguna prueba importa el SDK.

#### S-BE-3 · Programar al registrar y omitir al cancelar (Procesador)

```yaml
id: S-BE-3
title: completarRegistro crea 0 a 2 recordatorios y sus tareas; cancelada() deja los pendientes en omitido y borra sus tareas
layer: backend
files:
  create: [src/recordatorios/programar.mjs]
  modify: [src/procesador/procesador.mjs, src/arranque.mjs]
consume:
  - artifact_id: dominio-recordatorio
    type: code
    description: horasDeRecordatorio
  - artifact_id: repo-recordatorios
    type: code
    description: guardarReferenciaCita, guardarRecordatorio, listarRecordatoriosDeCita, actualizarRecordatorio
  - artifact_id: programador
    type: code
    description: programar, borrar, nombreTarea
  - artifact_id: external:story
    type: docs
    description: H8 AC-1, AC-4, AC-5; Verificación técnica
produce:
  - artifact_id: programacion-recordatorios
    type: code
    description: programarRecordatorios(cita, telefono_seudonimo) y omitirPendientes(cita) usados por el Procesador
estimated_minutes: 45
risk: medium
```

- **Acciones:**
  1. `programarRecordatorios({ cita, telefono_seudonimo, ahora })`: guarda la referencia de la cita; por cada hora de `horasDeRecordatorio` guarda el recordatorio y luego crea la tarea. Si la tarea falla → `WARN` `programacion_fallida` y sigue (el recordatorio queda `programado` y el vigilante lo envía, RFC § 2.1.4 capa 2). Devuelve los tipos guardados.
  2. En `completarRegistro`, después de `asegurarContactoClienta` y **antes** de `CitaRegistrada`: llamar a `programarRecordatorios` y poner los tipos en `datos.recordatorios_programados`. Si guardar un recordatorio falla → `ERROR` `fallo_guardado` con `operacion: 'recordatorio'` y `FallosGuardado = 1`; la dueña recibe `R-01` igual porque la cita ya está guardada (mismo criterio que OQ-H2-7).
  3. `R-01` no cambia (AC-1 ya pasa). Con 0 recordatorios también dice "Le enviaremos los recordatorios." (OQ-H8-5).
  4. En `cancelada()`: `omitirPendientes(cita)` pasa a `omitido` los recordatorios en `programado` o `reintentar`, registra `RecordatorioOmitido` (`motivo: 'cita_cancelada'`) por cada uno y llama a `programador.borrar`. Cualquier falla aquí solo se registra: el emisor vuelve a verificar la cita (§ 4.3).
  5. `crearProcesador` y `crearHandler` reciben `programador` inyectado; en Lambda, `crearHandlerReal` crea el de AWS.
- **DoD:** S-TEST-1 (AC-1, AC-4, AC-5) en verde; suites de H2 a H7 en verde sin cambiar sus aserciones, salvo `recordatorios_programados` donde se compruebe.

#### S-BE-4 · Emisor de recordatorios

```yaml
id: S-BE-4
title: emitirRecordatorio({cita_id, tipo}, via) reserva, verifica, envía la plantilla y registra el resultado
layer: backend
files:
  create: [src/recordatorios/emisor.mjs]
  modify: []
consume:
  - artifact_id: dominio-recordatorio
    type: code
    description: decidirEnvio, decidirTrasError, PLANTILLA_DE_TIPO
  - artifact_id: repo-recordatorios
    type: code
    description: reservarEnvio, leerRecordatorio, buscarCitaPorId, actualizarRecordatorio, agregarEvento
  - artifact_id: external:contract
    type: contract
    description: § 3.4 variables en orden; § 4.1 enviarPlantilla y ErrorCanal
produce:
  - artifact_id: emisor
    type: code
    description: emitirRecordatorio(carga, {via}) → {resultado: enviado|enviado_tarde|omitido|omitido_por_baja|reintentar|incumplido|no_entregable|perdida|carga_invalida}
estimated_minutes: 60
risk: high
```

- **Acciones:**
  1. Validar la carga: `version === 1`, `cita_id` con formato ULID, `tipo` ∈ `TIPOS`. Otra cosa → `carga_invalida`, `WARN`, sin tocar nada.
  2. `reservarEnvio`. `perdida` → `INFO` `reserva_perdida` y termina (otro emisor o el vigilante ya lo tomó).
  3. Leer la cita (`buscarCitaPorId`), el salón (`nombre_salon`, `envio_activo`) y el contacto. `decidirEnvio`; si es omitir → estado `omitido` (o `omitido_por_baja`) y `RecordatorioOmitido`.
  4. `canal.enviarPlantilla({ destino: cita.telefono, plantilla, variables: [nombre_clienta, servicio, nombre_salon, horaTexto(inicio)], referencia: { salon_id, cita_id, tipo_mensaje: 'recordatorio_' + tipo } })`. **Una sola llamada por ejecución** (OQ-H8-1).
  5. Éxito → `retraso_s = max(0, enviado_en − hora_programada)`, estado `enviado` (o `enviado_tarde` si `retraso_s > 300`), agrega el intento y `RecordatorioEnviado` con `via`, `intentos` y `tarde`.
  6. Error → `decidirTrasError`; agrega el intento con `error_tipo` y `codigo_proveedor` (sin `detalle`); `no_entregable` → `MensajeNoEntregado` (`origen: 'rechazo_envio'`); `incumplido` → `RecordatorioIncumplido`.
  7. Si la escritura del estado final falla, el recordatorio queda en `enviando` y el vigilante lo libera tras 60 s (OQ-H8-8): puede repetirse un envío solo en ese caso raro, y se registra `ERROR`.
- **DoD:** S-TEST-1 (AC-2, AC-3, AC-5, AC-6) y S-TEST-3 en verde.

#### S-BE-5 · Vigilante

```yaml
id: S-BE-5
title: ejecutarVigilante() en la tarea periódica envía los vencidos por el emisor y cuenta lo que sigue vencido
layer: backend
files:
  create: [src/recordatorios/vigilante.mjs]
  modify: []
consume:
  - artifact_id: emisor
    type: code
    description: emitirRecordatorio con via 'vigilante'
  - artifact_id: repo-recordatorios
    type: code
    description: listarRecordatoriosVencidos
produce:
  - artifact_id: vigilante
    type: code
    description: ejecutarVigilante() → {encontrados, tomados, siguen_vencidos}
estimated_minutes: 35
risk: medium
```

- **Acciones:**
  1. `listarRecordatoriosVencidos({ ahora, margen_s: 60 })`; los `enviando` con más de 60 s vuelven primero a `reintentar` (con `siVersion`).
  2. Para cada uno, `emitirRecordatorio({ version: 1, cita_id, tipo }, { via: 'vigilante' })`, en orden de `hora_programada`, hasta un tope de 20 por ejecución para no pasar de 10 s (OQ-H8-9). Los que no alcanzan quedan para el minuto siguiente.
  3. Un `reintentar` del 2 que ya pasó de 300 s se marca `incumplido` sin volver a enviar (Inv-REC-05).
  4. Si `listarRecordatoriosVencidos` falla → `ERROR` y termina sin lanzar excepción (la respuesta de la tarea no la lee nadie).
- **DoD:** S-TEST-1 (AC-6 y camino del vigilante) en verde.

#### S-BE-6 · Entrada de la función: tarea periódica y tarea a hora exacta

```yaml
id: S-BE-6
title: El handler reconoce {"opos":"tarea_periodica"} y la carga del recordatorio antes de las rutas HTTP
layer: backend
files:
  create: []
  modify: [src/arranque.mjs]
consume:
  - artifact_id: emisor
    type: code
    description: emitirRecordatorio
  - artifact_id: vigilante
    type: code
    description: ejecutarVigilante
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md "Lo que trae este ambiente además de la API"
produce:
  - artifact_id: entrada-tareas
    type: code
    description: handler que despacha tarea periódica → vigilante y carga de recordatorio → emisor
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. Si el evento no trae `requestContext.http`: `{ opos: 'tarea_periodica' }` exacto → vigilante; objeto con `version`, `cita_id` y `tipo` → emisor con `via: 'emisor'`; otra cosa → `WARN` `evento_desconocido`.
  2. Una línea de registro por invocación (`tarea_periodica` o `tarea_recordatorio`) con `correlacion_id`, `resultado` y `duracion_ms`. Nunca lanza: los errores quedan en `ERROR` (`error_interno`).
  3. Las peticiones HTTP siguen exactamente igual.
- **DoD:** S-TEST-1 llama al handler con los dos eventos; las suites de H1 a H7 siguen en verde.

### 2.4 Frontend

No aplica: TurnoFácil no tiene pantallas. La clienta recibe los recordatorios por WhatsApp (el canal emulado en el piloto de prueba).

### 2.5 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén emulado, programador y reloj se inyectan con `crearHandler(deps)`. Para AC-6 se envuelve el canal emulado en un **canal falso** que devuelve `ErrorCanal` transitorio o permanente las veces que la prueba pida. Se usan fechas fijas.

#### S-TEST-1 · Criterios de aceptación

```yaml
id: S-TEST-1
title: AC-1 por el canal emulado; AC-2 a AC-6 con reloj fijo, programador en memoria y canal falso
layer: tests
files:
  create: [test/h8-recordatorios.test.mjs, test/apoyo/h8.mjs]
  modify: []
consume:
  - artifact_id: programacion-recordatorios
    type: code
    description: registro y cancelación con programador en memoria
  - artifact_id: entrada-tareas
    type: code
    description: handler con tarea periódica y carga de recordatorio
  - artifact_id: obs-recordatorios
    type: code
    description: registros, eventos y métricas
  - artifact_id: external:story
    type: docs
    description: H8 AC-1 a AC-6 y Verificación técnica
produce:
  - artifact_id: suite-h8-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 90
risk: medium
```

Reloj base: martes 1 de diciembre de 2026. Dueña `+573000000001` del "Salón de Prueba TurnoFácil"; clienta `+573000000150`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · la dueña sabe que saldrán | La dueña registra `Cita: Laura Gómez, 3000000150, tinte, 16/03/2105, 3:00 pm` → `R-01` termina exactamente en "Le enviaremos los recordatorios." · se guardaron 2 recordatorios `programado` y 2 tareas `rec-<cita_id>-dia_antes` (`at(2105-03-15T18:00:00)`) y `rec-<cita_id>-dos_horas_antes` (`at(2105-03-16T13:00:00)`) con zona `America/Bogota` · `CitaRegistrada.datos.recordatorios_programados = ['dia_antes','dos_horas_antes']` |
| **AC-2 · día antes (solo automatizado)** | Cita para el sábado `05/12/2026, 3:00 pm` registrada el martes · reloj en `2026-12-04T18:00:00-05:00` · se dispara la tarea `rec-…-dia_antes` → la clienta recibe una plantilla `recordatorio_dia_antes_v1` con texto exacto `Hola Laura Gómez, te recordamos tu cita de tinte en Salón de Prueba TurnoFácil mañana a las 3:00 p. m. Responde SÍ para confirmar o CANCELO si no puedes ir. Si no quieres recibir más recordatorios, escribe STOP.` · estado `enviado`, `retraso_s = 0`, `via: 'emisor'` · `RecordatorioEnviado` · `RetrasoEnvio = 0` |
| AC-2 · cambio de mes y año | Cita `01/01/2027, 9:00 am` → `dia_antes` a `2026-12-31T18:00:00-05:00` · cita `01/03/2028` → `2028-02-29T18:00` |
| **AC-3 · 2 horas antes aunque confirmó (solo automatizado)** | Cita para hoy `01/12/2026, 3:00 pm` registrada a las 8:00 am; se siembra `estado: 'confirmada'` · reloj `13:00` · se dispara `rec-…-dos_horas_antes` → la clienta recibe exactamente `Hola Laura Gómez, tu cita de tinte en Salón de Prueba TurnoFácil es hoy a las 3:00 p. m. Si no puedes ir, responde CANCELO. Para no recibir más recordatorios, escribe STOP.` · estado `enviado` |
| **AC-4 · sale solo el que falta (solo automatizado)** | Reloj `2026-12-01T20:00:00-05:00` · la dueña registra para `02/12/2026, 3:00 pm` → un solo recordatorio (`dos_horas_antes`) y una sola tarea; `recordatorios_programados = ['dos_horas_antes']` · reloj `2026-12-02T13:00` → se dispara y la clienta tiene **un solo** mensaje enviado · el vigilante a las 13:02 no envía nada más |
| AC-4 · ninguno a tiempo | Registro a las 14:30 para hoy a las 3:00 pm → 0 recordatorios, ninguna tarea, `R-01` igual (OQ-H8-5) |
| **AC-5 · cancelada no recibe (solo automatizado)** | Cita del sábado 05/12/2026 3:00 pm · `Cancelar: Laura Gómez, 05/12/2026, 3:00 pm` → `R-08` · los 2 recordatorios en `omitido`, 2 `RecordatorioOmitido` (`cita_cancelada`), tareas borradas del programador en memoria · aun así se disparan las dos cargas a su hora y corre el vigilante → la clienta no tiene **ningún** mensaje enviado |
| AC-5 · borrado de tareas que falla | El programador en memoria falla al borrar · la carga llega igual → el recordatorio ya está `omitido`, así que la reserva da `perdida` · si la marca de `omitido` también falló, el emisor verifica la cita `cancelada_duena` y deja `omitido` · sin mensajes a la clienta |
| AC-5 · cancelada por la clienta | Cita sembrada en `cancelada_clienta` → el 2 queda `omitido` y no sale |
| **AC-6 · falla pasajera (solo automatizado)** | Canal falso con 2 errores `transitorio` y luego éxito · reloj `18:00:00` → emisor: `reintentar` · vigilante a `18:01:00` → otro error, `reintentar` · vigilante a `18:02:00` → enviado · la clienta tiene **exactamente un** mensaje · estado `enviado`, `retraso_s = 120`, `via: 'vigilante'`, 3 intentos · `RetrasoEnvio = 120` (< 300) |
| AC-6 · emisor y vigilante a la vez | Emisor y vigilante sobre el mismo recordatorio en paralelo (`Promise.all`) → una sola reserva `ganada`, un solo mensaje |
| AC-6 · no se recupera (2 h antes) | Errores transitorios durante 5 min → a `13:05` el recordatorio 2 queda `incumplido`, `RecordatorioIncumplido`, `RetrasoEnvio ≥ 300`; ningún envío después |
| AC-6 · no se recupera (día antes) | Recordatorio 1 con errores hasta `18:05` → `reintentar` cada 5 min; éxito a `18:10` → `enviado_tarde`, `RetrasoEnvio = 600`; si sigue fallando hasta la hora del 2 → `incumplido` |
| VT · error permanente | Canal falso `permanente` → `no_entregable`, `MensajeNoEntregado`, `MensajesNoEntregados = 1`, sin reintento en el vigilante |
| VT · tarea perdida | El programador "pierde" la tarea (no se dispara) · vigilante a `18:00:59` no la toma (margen 60 s); a `18:01:00` sí → `enviado`, `via: 'vigilante'` |
| VT · sin programador configurado | Programador nulo → la cita se guarda, `WARN` `programacion_fallida`, y el vigilante la envía |
| VT · envío apagado | Salón con `envio_activo: false` → `omitido` con `envio_apagado` |
| VT · RF-12 | Tras AC-6, `listarRecordatoriosDeCita` muestra `intentos` con hora y resultado, `enviado_en`, `retraso_s`; `listarEventos` tiene `CitaRegistrada` y `RecordatorioEnviado` de esa cita |
| Idempotencia | La misma carga disparada dos veces → un solo mensaje; el mismo registro de la dueña procesado dos veces → un solo par de recordatorios |
| Handler | `{"opos":"tarea_periodica"}` → corre el vigilante y publica `Latido = 1` · carga `{version:1, cita_id, tipo}` → emisor · `{"otro":1}` → `WARN`, sin excepción |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H7.

#### S-TEST-2 · Pruebas unitarias

```yaml
id: S-TEST-2
title: Tablas de casos de horasDeRecordatorio, decidirEnvio, decidirTrasError y del programador
layer: tests
files:
  create: [test/dominio-recordatorio.test.mjs, test/programador.test.mjs]
  modify: [test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: dominio-recordatorio
    type: code
    description: funciones puras
  - artifact_id: programador
    type: code
    description: programador en memoria y armado de la petición a AWS con un cliente falso
  - artifact_id: repo-recordatorios
    type: code
    description: batería del puerto
produce:
  - artifact_id: suite-h8-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 40
risk: low
```

- Horas: cita a las 15:00 → `18:00` del día anterior y `13:00`; cita a las 00:30 → `dia_antes` a las `18:00` del día anterior y `dos_horas_antes` a las `22:30` del día anterior; cita a las 19:00 registrada a las 18:30 del día anterior → solo `dos_horas_antes`; ahora exactamente igual a la hora → se omite; 1 de enero y 29 de febrero.
- `decidirEnvio`: los 8 estados de la cita × los 2 tipos; contacto `dada_de_baja`; `envio_activo: false`; cita inexistente.
- `decidirTrasError`: permanente; transitorio a 0, 299 y 300 s para cada tipo; el 1 al llegar la hora del 2.
- Programador: `crearProgramadorAws` con un cliente inyectado que registra los comandos (sin SDK): nombre, `at()`, zona, `OFF`, `DELETE`, `Input` solo con `version`, `cita_id`, `tipo`; `ConflictException` → `ok`; `ResourceNotFoundException` al borrar → `ok`; sin variables → nulo.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad

```yaml
id: S-TEST-3
title: Carga sin datos personales, el emisor no confía en la carga, registros sin datos personales, aislamiento del contenido
layer: tests
files:
  create: [test/h8-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: emisor
    type: code
    description: emisor con logger capturable
  - artifact_id: controles-recordatorios
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 2.5 Emisor, § 2.6 Vigilante, § 6.3 minimización
produce:
  - artifact_id: suite-h8-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 30
risk: medium
```

| Caso | Prueba |
|---|---|
| Carga sin datos personales | Las tareas creadas tienen `Input` con solo `version`, `cita_id`, `tipo`; ninguna contiene `Laura`, `tinte`, `3000000150` ni `+57` |
| El emisor no confía en la carga | Carga con `cita_id` inexistente → `perdida`/sin envío; carga con `tipo: 'otro'` o campos extra (`telefono`, `texto`) → `carga_invalida` o se ignoran: el destino sale siempre de la cita guardada |
| Contenido solo de la propia cita (Inv-REC-06) | Dos citas en dos salones distintos a la misma hora → cada clienta recibe solo su nombre, su servicio y el nombre de **su** salón |
| Registros y eventos sin datos personales | Ninguna línea capturada (registros y EMF) ni ningún evento guardado de AC-1 a AC-6 contiene nombre, servicio, teléfono ni el texto de la plantilla; sí `cita_id`, `salon_id`, `tipo` |
| Errores sin detalle | El intento guardado tiene `error_tipo` y `codigo_proveedor`, nunca `detalle` |
| Recordatorio sin teléfono | El ítem del recordatorio y la entrada de agenda no tienen teléfono ni seudónimo (solo la referencia de cita lleva el seudónimo) |

- **DoD:** `node --test` pasa completo.

### 2.6 Observability

#### S-OBS-1 · Registros, eventos y métricas de los recordatorios

```yaml
id: S-OBS-1
title: Registros del emisor y del vigilante con correlacion_id = rec-<cita>-<tipo>, eventos de dominio y métricas con alarma
layer: observability
files:
  create: []
  modify: [src/recordatorios/emisor.mjs, src/recordatorios/vigilante.mjs, src/recordatorios/programar.mjs]
consume:
  - artifact_id: emisor
    type: code
    description: ramas del emisor
  - artifact_id: vigilante
    type: code
    description: ejecución del vigilante
  - artifact_id: external:observability
    type: docs
    description: § 1.2 registros del Emisor y del Vigilante, D12-4, AL-01 a AL-04, SLO de recordatorios
produce:
  - artifact_id: obs-recordatorios
    type: code
    description: líneas de registro con componente emisor | vigilante, eventos de dominio y métricas EMF
estimated_minutes: 30
risk: medium
```

- **Acciones:**
  1. Registros con `componente: 'emisor' | 'vigilante'` y `correlacion_id = rec-<cita_id>-<tipo>`: `reserva_ganada` / `reserva_perdida`, `RecordatorioOmitido` (motivo), `reintento_envio` (`intento`, `error_tipo`, `codigo_proveedor`), `RecordatorioEnviado` (`retraso_s`, `via`, `intentos`, `tarde`), `RecordatorioIncumplido` y `MensajeNoEntregado` en `ERROR`, `programacion_fallida` en `WARN`.
  2. Eventos de dominio con `agregarEvento` y sus claves de idempotencia de events.md § 2.2 (`RecordatorioEnviado:<cita_id>:<tipo>`, etc.).
  3. Métricas con alarma (OQ-H8-2):
     - `RetrasoEnvio` (segundos) en cada envío exitoso y en cada `incumplido` (con los segundos transcurridos, para que AL-01 avise).
     - `RecordatoriosVencidos`: al final de cada vigilante, cuántos siguen vencidos hace más de 120 s sin enviar (0 si ninguno).
     - `Latido = 1` en cada ejecución del vigilante.
     - `MensajesNoEntregados = 1` por cada `no_entregable`.
  4. Registro `latido_vigilante` con `encontrados`, `tomados`, `siguen_vencidos`.
- **DoD:** S-TEST-1 comprueba las líneas EMF y los eventos; S-TEST-3 comprueba que no hay datos personales.

### 2.7 Security

#### S-SEC-1 · Controles de los recordatorios

```yaml
id: S-SEC-1
title: Cargas opacas validadas, verificación contra lo guardado, destino solo de la cita, tareas solo en el grupo propio
layer: security
files:
  create: []
  modify: [src/recordatorios/emisor.mjs, src/recordatorios/programador-aws.mjs, src/arranque.mjs]
consume:
  - artifact_id: emisor
    type: code
    description: validación de la carga y envío
  - artifact_id: programador
    type: code
    description: creación de tareas
  - artifact_id: external:security
    type: docs
    description: § 2.5 STRIDE del Emisor, § 2.6 Vigilante, § 6.3 minimización (RB-13)
produce:
  - artifact_id: controles-recordatorios
    type: code
    description: controles activos de validación, verificación y minimización
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. **Spoofing (§ 2.5):** solo el rol del programador puede invocar la función por tareas (lo da la infraestructura). Además el emisor nunca confía en la carga: valida formato y vuelve a leer cita, salón y contacto antes de enviar.
  2. **Tampering:** las tareas solo se crean en `PROGRAMADOR_GRUPO` con `PROGRAMADOR_ROL` y destino `FUNCION_ARN`; nombre determinista; una carga repetida no duplica gracias a `reservarEnvio`.
  3. **Information disclosure:** la carga lleva solo `version`, `cita_id`, `tipo`; el destino y las variables salen de la cita guardada; registros sin datos personales (ADR-007).
  4. **Validación de entrada:** `cita_id` con formato ULID antes de armar claves; `tipo` de una lista cerrada.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ──┬──────────────────────────────┐
S-DB-1 ──┼──▶ S-BE-3 (programar/omitir) │
S-BE-2 ──┘                              ▼
S-BE-1, S-DB-1 ─────────────────▶ S-BE-4 (emisor) ──▶ S-BE-5 (vigilante) ──▶ S-BE-6 (entrada)
                                        │                    │
                                        ├──▶ S-SEC-1 ◀── S-BE-2
                                        └──▶ S-OBS-1 ◀───────┘
S-BE-3, S-BE-6, S-OBS-1 ──▶ S-TEST-1
S-BE-1, S-BE-2, S-DB-1 ──▶ S-TEST-2
S-BE-4, S-SEC-1 ──▶ S-TEST-3
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-BE-1 | — | S-DB-1, S-BE-2 |
| S-DB-1 | — | S-BE-1, S-BE-2 |
| S-BE-2 | — | S-BE-1, S-DB-1 |
| S-BE-3 | S-BE-1, S-DB-1, S-BE-2 | S-BE-4 |
| S-BE-4 | S-BE-1, S-DB-1 | S-BE-3 |
| S-BE-5 | S-BE-4 | S-SEC-1 |
| S-BE-6 | S-BE-4, S-BE-5 | S-OBS-1 |
| S-SEC-1 | S-BE-4, S-BE-2 | S-BE-5 |
| S-OBS-1 | S-BE-4, S-BE-5 | S-BE-6 |
| S-TEST-2 | S-BE-1, S-BE-2, S-DB-1 | S-BE-3 a S-BE-6 |
| S-TEST-1 | S-BE-3, S-BE-6, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-4, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo van primero S-BE-1 (una hora mal calculada manda el recordatorio otro día) y S-DB-1 (la reserva atómica es la que evita duplicados). Total estimado: 510 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · al guardar, la dueña sabe que saldrán | S-TEST-1 | Sí, con el canal emulado: registrar una cita en un día lejano con año y leer `R-01` |
| AC-2 · recordatorio del día antes | S-TEST-1 (reloj fijo en el viernes 18:00; cambio de mes y de año) | **No.** Sale a una hora fija del día anterior y desde afuera no se puede adelantar el reloj ni disparar la tarea. Lo cubren las pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar |
| AC-3 · 2 horas antes, aunque ya confirmó | S-TEST-1 (cita de hoy sembrada como confirmada, reloj a las 13:00) | **No.** Hace falta una cita de hoy ya confirmada y llegar a la hora; desde afuera no se puede adelantar el reloj. Lo cubren las pruebas automatizadas |
| AC-4 · si un momento ya pasó, sale solo el que falta | S-TEST-1 (registro a las 20:00, reloj al día siguiente 13:00) | **No.** Habría que registrar a las 20:00 y esperar al día siguiente; desde afuera no se fija la hora. Lo cubren las pruebas automatizadas |
| AC-5 · una cita cancelada no recibe recordatorios | S-TEST-1 (cancelar, disparar las tareas y el vigilante) | **No.** Habría que esperar a la hora de los recordatorios para ver que no salen. Lo cubren las pruebas automatizadas |
| AC-6 · retraso máximo de 5 minutos si el canal falla | S-TEST-1 (canal falso con fallas pasajeras, reloj por minuto) | **No.** El canal emulado nunca falla y no se puede provocar una falla desde afuera. Lo cubren las pruebas automatizadas |
| VT · error permanente, tarea perdida, incumplido, RF-12 | S-TEST-1 | No: requieren fallas o el reloj |
| VT · cargas y registros sin datos personales | S-TEST-3 | No |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los archivos de H1 a H7 que se modifican (Procesador, repositorio, claves, arranque) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (AC-2 a AC-6 solo con pruebas automatizadas).
2. `node --test` pasa completo, incluidas las suites de H1 a H7.
3. Las plantillas cumplen api-contract § 3.4 y las cargas § 4.3.
4. Hay un registro JSON por petición y por tarea.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H8-1 | Reintentos a los 10 s y 30 s (ADR-004) | No se espera dentro de una ejecución: un error pasajero deja `reintentar` y el vigilante reintenta cada minuto mientras el retraso sea < 300 s (hasta 4 reintentos más) | Cada ejecución dura como máximo 10 s (`.build/reglas.md`): esperar 30 s no cabe. Sigue cumpliendo AC-6 (sale una vez y antes de 5 min). Volver a 10 s y 30 s exigiría tareas de reintento a hora exacta; es un cambio acotado al emisor |
| OQ-H8-2 | Nombres de métricas | Se usan los del ambiente, que son los que tienen alarma: `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`. `RecordatorioIncumplido` no tiene alarma propia: se publica como `RetrasoEnvio` con los segundos transcurridos (≥ 300) para que AL-01 avise | observability-design usa `RecordatoriosVencidosSinEnviar`, `LatidoVigilante` y `RecordatorioIncumplido`, que en este ambiente no tendrían alarma. Cambiar el nombre es una línea |
| OQ-H8-3 | Llegar a la cita solo con `cita_id` | Ítem de referencia `CITAID#<cita_id>` con `salon_id`, `inicio` y seudónimo; recordatorios en la misma partición; agenda por día para el vigilante | La clave de la cita no tiene el `cita_id` y no hay índices nuevos (no se toca `infra/`). Sirve también a H9 (`buscarCitaPorId`) |
| OQ-H8-4 | Ambiente sin programador configurado | Se guarda el recordatorio igual y el vigilante lo envía dentro del minuto siguiente | No hay que adivinar si el ambiente tiene tareas a hora exacta; el retraso queda en ~60 s |
| OQ-H8-5 | `R-01` cuando no se programó ningún recordatorio (cita en menos de 2 h) | Se mantiene "Le enviaremos los recordatorios." | El contrato no tiene otro texto. Un texto propio exige reabrir Contratos |
| OQ-H8-6 | Recordatorio 1 con la cita confirmada | Se envía | En la práctica no ocurre (la confirmación llega después del 1). Es la regla más simple y no contradice el RFC |
| OQ-H8-7 | Cita borrada o inexistente al enviar | `omitido` con `cita_cancelada` | El evento tiene una lista cerrada de motivos; agregar `datos_borrados` es reabrir Eventos |
| OQ-H8-8 | Ejecución cortada después de reservar | Un `enviando` sin cambio por más de 60 s vuelve a `reintentar` en el vigilante | Sin esto quedaría trabado para siempre. Riesgo aceptado: si el envío salió y no se alcanzó a guardar, puede repetirse una vez |
| OQ-H8-9 | Muchos vencidos a la vez | Tope de 20 por ejecución del vigilante | Cabe en 10 s; con ~340 recordatorios al mes no se llega al tope. Subirlo es una constante |
| OQ-H8-10 | Partir la historia (las Notas sugieren separar AC-6) | No se parte: 8 puntos | AC-6 reutiliza la reserva y el vigilante, que hacen falta igual para el resto. Separarlo dejaría una historia sin valor propio |
| OQ-H8-11 | Riesgos externos | Plantillas sin aprobación de Meta (RFC A1) y costo por mensaje sin validar (PRD § 7) | No bloquean el piloto con el canal emulado; sí la salida con Meta |
