# Plan ejecutable · H11 · Avisar a la dueña cuando una clienta cancela

**Date:** 2026-12-01
**Story:** docs/stories.md § H11
**Estimación:** 3 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H10)** la clienta ya confirma, cancela o se da de baja respondiendo a un recordatorio. El Procesador (`src/respuestas/aplicar-respuesta.mjs`) aplica la transición y deja los eventos `CitaCanceladaPorLaClienta` y `CitaReconfirmada`, pero **la dueña no se entera**. La plantilla `aviso_a_duena_v1` ya está en `src/canal/plantillas.mjs` y el canal emulado ya la sabe enviar.
- **Qué construye H11:**
  1. **Aviso a la dueña** (domain-model § 3.7): una entidad por cada cancelación o reconfirmación aplicada, con `tipo`, `secuencia` y `estado_entrega`.
  2. **Envío en la misma transición** (ADR-009, RFC § 5.9): justo después de guardar la cita y su evento, el Procesador envía `aviso_a_duena_v1` al número de la dueña del salón de la cita, con nombre de la clienta, acción (`canceló` o `volvió a confirmar`), servicio, día y hora.
  3. **Reintentos acotados** (ADR-004, integration-flows FI-5): un error transitorio se reintenta a los 10 s y 30 s por el vigilante, mientras no pasen 300 s; un error permanente o el plazo vencido dejan el aviso `no_entregado`, con `MensajeNoEntregado` y la métrica con alarma `MensajesNoEntregados`. La cita queda cancelada o confirmada igual.
  4. **Historia de la cita (RF-12):** `AvisoDeCancelacionEnviado` con `tipo`, `secuencia` y `mensaje_id`.
- **Se comprueba tras el despliegue:** solo AC-1 (con el canal emulado: la clienta escribe "cancelo" sin recordatorio y la dueña no recibe ningún aviso). **AC-2 y AC-3 se cubren con pruebas automatizadas** con reloj fijo, que corren en la compuerta de pruebas antes de desplegar: los dos necesitan un recordatorio ya enviado, que sale el día anterior a la cita, y desde afuera no se puede adelantar el reloj ni disparar un recordatorio en el momento.
- **Fuera de H11:** ofrecer el hueco a otras clientas o a una lista de espera (PRD § 4); avisar a la dueña cuando una clienta se da de baja (domain-model § 6, punto 5); estados de entrega de Meta (`fallido` después de aceptado): no hay adaptador de Meta.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-04, criterio 4.1 (aviso con nombre, servicio, día y hora, sin anticipación mínima) · § 4 (US-04 es la única función que depende de una hipótesis no probada; prioridad baja, es lo primero que se corta) · § 6 alerta 2 (mensaje no entregado) · § 7 (medición de utilidad del aviso).
- **RFC:** § 1.2 RF-09 (aviso de cancelación y de reconfirmación por el mismo mecanismo, se cortan juntos) y RF-12 (historia de la cita) · § 5.9 (el aviso se genera en la misma transición que cancela) · flujo F4 A2b.
- **ADRs aplicables:**
  - ADR-002 · envío por el puerto `CanalWhatsApp` con la plantilla `aviso_a_duena_v1`; el canal emulado se enchufa en el mismo puerto.
  - ADR-004 · reintentos a los 10 s y 30 s para errores transitorios, tope de 300 s, sin reintento para permanentes, alerta por cada mensaje no entregado.
  - ADR-009 · el aviso sale en la misma transición que cancela o reconfirma; un `mensaje_id` se aplica una sola vez.
  - ADR-006 · el salón sale de la cita, y la cita del número remitente; el texto nunca aporta identificadores.
  - ADR-007 · registros y eventos sin nombre, teléfono, servicio ni texto.
  - ADR-005 · todo pasa por el puerto `Repositorio`, con escritura condicional.
- **Entidades del UL (domain-model):** Aviso a la dueña (§ 3.7: `cita_id + secuencia`, `TipoAviso` `cancelacion` | `reconfirmacion`, `estado_entrega` `enviado` | `no_entregado`, `enviado_en`; Inv-AVI-01, 02, 03) · RB-11 (toda cancelación por la clienta y toda reconfirmación avisan; la cancelación por la dueña no) · Cita (§ 3.2, solo lectura: `nombre_clienta`, `servicio`, `inicio`, `salon_id`) · Salón (`numero_duena`, `envio_activo`).
- **Endpoints del contract:**
  - § 3.4 plantilla `aviso_a_duena_v1`: variables 1 `clienta`, 2 `accion` (`canceló` | `volvió a confirmar`), 3 `servicio`, 4 `dia_texto`, 5 `hora_texto`; se envía como plantilla aunque la ventana de 24 h esté abierta.
  - § 4.1 puerto `CanalWhatsApp.enviarPlantilla` (`destino`, `plantilla`, `variables`, `referencia` con `tipo_mensaje: 'aviso_a_duena'`) y clasificación de errores `transitorio` | `permanente`.
  - § 4.2 `Repositorio` (`agregarEvento`, escritura con `siNoExiste`).
  - § 6 `TipoMensaje` incluye `aviso_a_duena`.
  - § 10.2 `GET /prueba/canal-emulado/mensajes-enviados` para leer lo que recibió la dueña.
- **Eventos (events.md):** § 2.1 `CitaCanceladaPorLaClienta` y `CitaReconfirmada` (los consume el aviso) · § 2.2 `AvisoDeCancelacionEnviado` (`tipo`, `secuencia`, `mensaje_id`; clave `AvisoDeCancelacionEnviado:<cita_id>:<secuencia>`) y `MensajeNoEntregado` (`tipo_mensaje: 'aviso_a_duena'`, `origen: 'rechazo_envio'`).
- **Integration flows:** FI-5 (el Procesador envía el aviso tras `cancelarPorClienta` y tras `CitaReconfirmada`; sin aviso si no hay transición; si el aviso falla, reintentos de FI-4 y `no_entregado` con alerta 2, y el cambio de estado se mantiene).
- **Controles de security:** § 4.2 Authorization (ABAC por `salon_id`: el aviso va solo al `numero_duena` del salón de la cita) · § 1 tabla de datos (Aviso a la dueña = PII: nombre de la clienta en la plantilla) · § 6.3 minimización.
- **Observabilidad requerida (observability-design):** D12-4 (`correlacion_id` = `mensaje_id` de la respuesta que causó el aviso) · § 1.2 componente `procesador` y `vigilante` · eventos de negocio "Avisos de cancelación enviados" (línea 214) · alarma de `MensajesNoEntregados` (alerta 2).
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros; SDK de AWS solo con `import()` dinámico. No se toca `infra/`.
  - Una sola función recibe todo; máximo 10 s por ejecución; lo que hace una tarea va en una función aparte del `handler`. Un mensaje de la cola puede llegar dos veces y no puede duplicar nada.
  - Métricas con alarma: solo `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`, `FallosGuardado`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`; `package.json` (`"test": "node --test"`) y CLAUDE.md declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H10) y se reutiliza

| Pieza | Estado al empezar H11 |
|---|---|
| `src/respuestas/aplicar-respuesta.mjs` | `atenderRespuesta` aplica la transición con versión y, si se aplicó, guarda el evento (`CitaCanceladaPorLaClienta`, `CitaReconfirmada`, `CitaConfirmada`) con clave `<tipo>:<mensaje_id>`. No envía nada a la dueña |
| `src/dominio/cita.mjs` | `aplicarRespuesta` devuelve `{ aplicada, cita, evento, estado_anterior }`; `sin_cambio` cuando no hay transición (no se repite el aviso) |
| `src/canal/plantillas.mjs` | `aviso_a_duena_v1` con su texto y `renderizarPlantilla` (no repite el punto final tras "p. m.") |
| `src/interprete/fecha-hora.mjs` | `diaTexto(inicio)` → `sáb 05/12`; `horaTexto(inicio)` → `3:00 p. m.` |
| `src/recordatorios/emisor.mjs` | Modelo del envío por plantilla, de la clasificación de errores y de `MensajeNoEntregado` + `MensajesNoEntregados` |
| `src/dominio/recordatorio.mjs` | `decidirTrasError` (10 s, 30 s, tope de 300 s) e `isoColombia` |
| `src/recordatorios/vigilante.mjs` | Pasos de recordatorios vencidos y cierres vencidos, tope de 20 por paso, registro `latido_vigilante` |
| `src/datos/claves.mjs`, `repositorio.mjs` | `CITAID#<cita_id>` como partición de la cita; `buscarSalonPorId` devuelve `numero_duena` y `envio_activo` |
| `test/apoyo/h9.mjs` | `armarH9`: reloj fijo, `registrar`, `enviarRecordatorio`, `responder`, `vistaDel`, `enviados(telefono)`, `fallas` del canal, `eventos`, `registros`, `metrica` |

### 1.3 Lo que NO entra en H11

- Ofrecer el hueco a otras clientas o a una lista de espera (PRD § 4).
- Aviso a la dueña cuando la clienta se da de baja (domain-model § 6, punto 5: no se modela).
- Estado de entrega `fallido` informado por Meta después de aceptar el mensaje: no hay adaptador de Meta (mismo criterio que H8 y H9).
- Aviso cuando la clienta confirma por primera vez (`CitaConfirmada` desde `guardada`): RB-11 solo pide cancelación y reconfirmación.

---

## 2. Subtasks (vertical slice)

Capas: dominio, datos, Procesador, vigilante, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas; la dueña recibe el aviso por WhatsApp. **Sin migraciones:** la tabla es DynamoDB sin esquema; se agregan claves nuevas.

### 2.1 Dominio

#### S-BE-1 · Armar el aviso y decidir qué hacer tras un error (funciones puras)

```yaml
id: S-BE-1
title: tipoDeAviso, variablesDelAviso y decidirAvisoTrasError en el agregado Aviso a la dueña
layer: backend
files:
  create: [src/dominio/aviso.mjs]
  modify: []
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.7 Aviso a la dueña (TipoAviso, estado_entrega, Inv-AVI-01, 02, 03) y RB-11
  - artifact_id: external:contract
    type: contract
    description: § 3.4 orden y valores de las variables de aviso_a_duena_v1; § 4.1 clases de error
  - artifact_id: external:adrs
    type: docs
    description: ADR-004 (10 s, 30 s, tope de 300 s, permanente sin reintento)
produce:
  - artifact_id: dominio-aviso
    type: code
    description: tipoDeAviso(evento), variablesDelAviso({cita, tipo}), decidirAvisoTrasError({aviso, error, ahora})
estimated_minutes: 30
risk: high
```

- **Acciones:**
  1. `tipoDeAviso(evento)`: `CitaCanceladaPorLaClienta` → `cancelacion`; `CitaReconfirmada` → `reconfirmacion`; cualquier otro (incluido `CitaConfirmada` y la cancelación de la dueña) → `null` (Inv-AVI-01).
  2. `ACCION = { cancelacion: 'canceló', reconfirmacion: 'volvió a confirmar' }`.
  3. `variablesDelAviso({ cita, tipo })` → `[cita.nombre_clienta, ACCION[tipo], cita.servicio, diaTexto(cita.inicio), horaTexto(cita.inicio)]` en el orden de § 3.4 (Inv-AVI-02).
  4. `decidirAvisoTrasError({ aviso, error, ahora })`: `permanente` → `{ estado: 'no_entregado' }`; `transitorio` con menos de 3 intentos y `ahora − creado_en < 300 s` → `{ estado: 'reintentar', proximo_intento_en }` (10 s tras el primer intento, 30 s tras el segundo); en otro caso → `{ estado: 'no_entregado' }`. Reutiliza `isoColombia` de `recordatorio.mjs`.
- **DoD:** S-TEST-2 cubre los tres tipos de evento, el orden de variables y la tabla de errores; ninguna función lee el reloj por su cuenta.

### 2.2 Database

#### S-DB-1 · Guardar el aviso, contar avisos de la cita y agenda de reintentos

```yaml
id: S-DB-1
title: crearAviso (idempotente por respuesta), actualizarAviso, listarAvisosDeCita, agenda de avisos por reintentar
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, src/datos/repositorio-memoria.mjs, src/datos/repositorio-dynamo.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.7 identificador cita_id + secuencia y atributos
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (escritura condicional), ADR-007 (sin teléfono en claves ni en el ítem)
produce:
  - artifact_id: repo-avisos
    type: code
    description: operaciones nuevas con {ok, valor} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 40
risk: medium
```

- **Diseño de claves** (nuevas en `claves.mjs`):

| Ítem | `pk` | `sk` | Contenido |
|---|---|---|---|
| Aviso a la dueña | `CITAID#<cita_id>` | `AVISO#<respuesta_id>` | `cita_id`, `salon_id`, `respuesta_id`, `tipo`, `secuencia`, `estado` (`pendiente` \| `reintentar` \| `enviado` \| `no_entregado`), `intentos[]`, `creado_en`, `proximo_intento_en`, `enviado_en`, `mensaje_salida_id`, `version` |
| Agenda de reintentos | `AVISOAGENDA#<AAAA-MM-DD de proximo_intento_en>` | `<proximo_intento_en>#<cita_id>#<respuesta_id>` | `cita_id`, `respuesta_id` |

- **Acciones:**
  1. `crearAviso(aviso)` con `siNoExiste` sobre `CITAID#<cita_id>` / `AVISO#<respuesta_id>`: devuelve `{ creado: true, aviso }` o `{ creado: false, aviso }` si ya existía (un mensaje repetido de la cola no crea otro aviso).
  2. `listarAvisosDeCita(cita_id)` (query `CITAID#<cita_id>` con `skDesde: 'AVISO#'`), ordenados por `creado_en`. La `secuencia` es la cantidad de avisos previos + 1.
  3. `actualizarAviso(aviso, { version_esperada })` → `'ok'` | `'conflicto'`.
  4. `guardarAgendaAviso({ cita_id, respuesta_id, proximo_intento_en })` con `siNoExiste` y `listarAvisosPorReintentar({ ahora })`: agenda del día de `ahora` y del anterior, entradas con `proximo_intento_en <= ahora`; devuelve solo los avisos que siguen en `reintentar` (lee cada uno). Las entradas no se borran (el rol no tiene `DeleteItem`, igual que la agenda de cierres).
  5. Ningún ítem nuevo lleva el nombre, el servicio ni un teléfono: el destino se lee del salón al enviar.
- **DoD:** batería del puerto en memoria: `crearAviso` dos veces con la misma respuesta → un solo ítem; secuencia 1 y 2 para cancelar y reconfirmar; agenda respeta la hora y el cambio de día; `tabla.fallar = true` → `error_almacen`.

### 2.3 Backend

#### S-BE-2 · Enviar el aviso a la dueña (servicio reutilizable)

```yaml
id: S-BE-2
title: crearAvisarDuena → avisar({cita, evento, respuesta_id}) y reintentarAviso({cita_id, respuesta_id})
layer: backend
files:
  create: [src/respuestas/avisar-duena.mjs]
  modify: []
consume:
  - artifact_id: dominio-aviso
    type: code
    description: tipoDeAviso, variablesDelAviso, decidirAvisoTrasError
  - artifact_id: repo-avisos
    type: code
    description: crearAviso, listarAvisosDeCita, actualizarAviso, guardarAgendaAviso
  - artifact_id: external:contract
    type: contract
    description: § 3.4 aviso_a_duena_v1; § 4.1 enviarPlantilla y ReferenciaEnvio
produce:
  - artifact_id: avisar-duena
    type: code
    description: avisar() y reintentarAviso() que nunca lanzan y devuelven {resultado}
estimated_minutes: 50
risk: high
```

- **Acciones:**
  1. `avisar({ cita, evento, respuesta_id })`: `tipoDeAviso(evento)`; si es `null` → `{ resultado: 'sin_aviso' }`.
  2. `buscarSalonPorId(cita.salon_id)`. Salón inexistente o sin `numero_duena` → `WARN` `aviso_sin_destino` y `{ resultado: 'sin_destino' }`. **No** se mira `envio_activo`: el aviso es para la dueña, no un recordatorio a la clienta (OQ-H11-4).
  3. `crearAviso` en estado `pendiente` con `secuencia`. Si ya existía y no está `pendiente` → `{ resultado: 'repetido' }` sin volver a enviar.
  4. `canal.enviarPlantilla({ destino: salon.numero_duena, plantilla: 'aviso_a_duena_v1', variables: variablesDelAviso({ cita, tipo }), referencia: { salon_id, cita_id, tipo_mensaje: 'aviso_a_duena' } })`. **El destino sale siempre del salón de la cita**, nunca del mensaje (Inv-AVI-02, security § 4.2).
  5. Aceptado → `enviado`, `enviado_en`, `mensaje_salida_id`; evento `AvisoDeCancelacionEnviado` (`tipo`, `secuencia`, `mensaje_id`; clave `AvisoDeCancelacionEnviado:<cita_id>:<secuencia>`).
  6. Error → `decidirAvisoTrasError`: `reintentar` → guarda el aviso y la agenda; `no_entregado` → guarda, evento `MensajeNoEntregado` (`tipo_mensaje: 'aviso_a_duena'`, `origen: 'rechazo_envio'`, `codigo_proveedor`), `ERROR` en el registro y `MensajesNoEntregados = 1`. Se lee la clase del error con el mismo campo que ya usa el emisor.
  7. `reintentarAviso({ cita_id, respuesta_id })`: relee el aviso y la cita; si el aviso ya no está en `reintentar` → `{ resultado: 'innecesario' }`; si no, repite los pasos 4 a 6. Se reenvía aunque la cita haya cambiado de estado después: el aviso cuenta lo que pasó en su momento, y si después hubo otra transición ya existe un aviso propio para ella (OQ-H11-5).
  8. Si falla el almacén al crear o guardar el aviso → `ERROR` `fallo_guardado` (`operacion: 'aviso'`) y `FallosGuardado = 1`; nunca lanza.
- **DoD:** S-TEST-1 (AC-2, AC-3, fallas) y S-TEST-2 en verde.

#### S-BE-3 · El Procesador avisa en la misma transición

```yaml
id: S-BE-3
title: atenderRespuesta llama a avisar() después de guardar CitaCanceladaPorLaClienta o CitaReconfirmada
layer: backend
files:
  create: []
  modify: [src/respuestas/aplicar-respuesta.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: avisar-duena
    type: code
    description: avisar()
  - artifact_id: external:rfc
    type: docs
    description: § 5.9 el aviso se genera en la misma transición que cancela
produce:
  - artifact_id: aviso-en-transicion
    type: code
    description: aviso enviado al aplicar una cancelación o reconfirmación; nada en los demás casos
estimated_minutes: 25
risk: medium
```

- **Acciones:**
  1. En `crearAtenderRespuesta` recibir `avisarDuena` (inyectado desde `procesador.mjs`, con el mismo `repo`, `canal`, `log`, `metricas` y `reloj`).
  2. Dentro de `if (resultado.aplicada)`, después de `evento(...)`: `await avisarDuena.avisar({ cita, evento: resultado.evento, respuesta_id: mensaje.mensaje_id })`. Su resultado **no** cambia lo que devuelve `atenderRespuesta`: una falla del aviso no hace reintentar el mensaje de la cola ni deshace el cambio de estado (FI-5).
  3. Sin aviso cuando no hay transición: respuesta sin recordatorio (AC-1), `sin_cambio` (cancelar una ya cancelada), estado final, después del inicio, `no_entendida` y `baja` (FI-5, Inv-CIT-07).
  4. A la clienta se le sigue sin responder (api-contract § 3.3): el aviso solo va a la dueña.
- **DoD:** S-TEST-1 en verde; las suites de H9 y H10 siguen en verde (en ellas la dueña ahora recibe avisos: ajustar las aserciones que cuentan mensajes enviados a la dueña, sin cambiar lo que comprueban).

#### S-BE-4 · El vigilante reintenta los avisos pendientes

```yaml
id: S-BE-4
title: Paso de avisos por reintentar en el vigilante, con tope por ejecución
layer: backend
files:
  create: []
  modify: [src/recordatorios/vigilante.mjs, src/arranque.mjs]
consume:
  - artifact_id: avisar-duena
    type: code
    description: reintentarAviso()
  - artifact_id: repo-avisos
    type: code
    description: listarAvisosPorReintentar
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md (tarea periódica cada minuto; 10 s por ejecución)
produce:
  - artifact_id: reintento-avisos
    type: code
    description: avisos en reintentar se reenvían o terminan no_entregado
estimated_minutes: 25
risk: medium
```

- **Acciones:**
  1. Después de recordatorios y cierres: `listarAvisosPorReintentar({ ahora })` y `reintentarAviso(...)` para cada uno, con un tope de 10 por ejecución (OQ-H11-3).
  2. El registro `latido_vigilante` suma `avisos_tomados`.
  3. El vigilante corre cada minuto: el reintento de "10 s" sale en la siguiente vuelta (hasta 60 s después). Dentro del tope de 300 s caben dos reintentos (OQ-H11-2).
- **DoD:** S-TEST-1 (falla transitoria y vencimiento del plazo) en verde; la suite de H8 y H9 sobre el vigilante sigue en verde.

### 2.4 Frontend

No aplica: TurnoFácil no tiene pantallas. La dueña recibe el aviso en su WhatsApp; en el ambiente de prueba se lee con `GET /prueba/canal-emulado/mensajes-enviados`.

### 2.5 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: se reutiliza `armarH9` (reloj fijo, programador en memoria, canal emulado, `fallas` del canal) desde un apoyo nuevo `test/apoyo/h11.mjs` que agrega `avisosA(DUENA)` (mensajes enviados a la dueña que empiezan con "Aviso TurnoFácil:"). Fechas fijas.

#### S-TEST-1 · Criterios de aceptación

```yaml
id: S-TEST-1
title: AC-1 a AC-3 con reloj fijo y canal emulado, recorriendo el handler completo
layer: tests
files:
  create: [test/h11-aviso-duena.test.mjs, test/apoyo/h11.mjs]
  modify: [test/h9-respuestas.test.mjs, test/h10-baja.test.mjs]
consume:
  - artifact_id: aviso-en-transicion
    type: code
    description: aviso al cancelar y al reconfirmar
  - artifact_id: reintento-avisos
    type: code
    description: reintentos del vigilante
  - artifact_id: obs-avisos
    type: code
    description: registros, eventos y métricas
  - artifact_id: external:story
    type: docs
    description: H11 AC-1 a AC-3 y Verificación técnica
produce:
  - artifact_id: suite-h11-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 60
risk: medium
```

Reloj base: martes 1 de diciembre de 2026. Dueña `+573000000001` del "Salón de Prueba TurnoFácil"; clienta `+573000000150`. Cita base: `Cita: Laura Gómez, 3000000150, tinte, 05/12/2026, 3:00 pm`; el recordatorio 1 se dispara con el reloj en `2026-12-04T18:00:00-05:00`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · "cancelo" sin recordatorio no avisa | Cita registrada; ningún recordatorio enviado · la clienta escribe `cancelo` → la dueña no tiene ningún mensaje que empiece con "Aviso TurnoFácil:" · la cita sigue `guardada` y la vista del 05/12/2026 la muestra en "Sin confirmar" · no hay avisos guardados ni `AvisoDeCancelacionEnviado` |
| **AC-2 · la dueña recibe el aviso de cancelación (solo automatizado)** | Recordatorio 1 enviado · la clienta responde `cancelo` → la dueña recibe exactamente `Aviso TurnoFácil: Laura Gómez canceló su cita de tinte del sáb 05/12 a las 3:00 p. m.` · aviso `enviado` con `tipo: 'cancelacion'`, `secuencia: 1` · evento `AvisoDeCancelacionEnviado` · la clienta no recibe nada después del recordatorio |
| AC-2 · desde confirmada | `sí` y después `no puedo` → un aviso de cancelación (desde `confirmada`); la confirmación inicial no avisa |
| AC-2 · sin anticipación mínima | Recordatorio 2 enviado; reloj a las 14:59 del 05/12 · `cancelo` → aviso enviado (RF-09) |
| **AC-3 · la dueña recibe el aviso si la clienta vuelve a confirmar (solo automatizado)** | Recordatorio 1 enviado · `cancelo` y después `sí` antes de las 15:00 del 05/12 → la dueña recibe, en este orden, el aviso de cancelación y `Aviso TurnoFácil: Laura Gómez volvió a confirmar su cita de tinte del sáb 05/12 a las 3:00 p. m.` · segundo aviso con `tipo: 'reconfirmacion'`, `secuencia: 2` · la cita queda `confirmada` |
| VT · sin aviso cuando no hay transición | `cancelo` dos veces → un solo aviso · `cancelo` a las 15:00 del 05/12 o después → sin aviso · la dueña cancela la cita con su comando → sin aviso · `a qué hora era?` y `stop` → sin aviso |
| VT · mensaje repetido | El mismo `mensaje_id` de `cancelo` procesado dos veces → un solo aviso enviado y un solo evento |
| VT · falla transitoria | `fallas = ['transitorio']` · `cancelo` → la cita queda `cancelada_clienta`, aviso en `reintentar`, la dueña sin aviso todavía · vigilante 60 s después → aviso `enviado` |
| VT · falla permanente | `fallas = ['permanente']` · `cancelo` → aviso `no_entregado`, evento `MensajeNoEntregado` con `tipo_mensaje: 'aviso_a_duena'`, `metrica('MensajesNoEntregados')` = `[1]`, la cita sigue `cancelada_clienta` · el vigilante no lo reintenta |
| VT · plazo vencido | Tres fallas transitorias seguidas → tras el segundo reintento del vigilante el aviso queda `no_entregado` con la métrica |
| VT · RF-12 | `eventos()` de la cita tiene `RecordatorioEnviado`, `CitaCanceladaPorLaClienta`, `AvisoDeCancelacionEnviado`, `CitaReconfirmada`, `AvisoDeCancelacionEnviado` en ese orden |

- **Ajuste a suites previas:** en H9 y H10, las aserciones del tipo "nadie recibe un mensaje" sobre la dueña pasan a excluir los mensajes "Aviso TurnoFácil:" solo en los casos donde ahora corresponde un aviso (cancelar o reconfirmar). AC-4 de H9 (una respuesta no entendida no genera mensajes) se mantiene tal cual.
- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H10.

#### S-TEST-2 · Pruebas unitarias

```yaml
id: S-TEST-2
title: Tablas de casos de tipoDeAviso, variablesDelAviso, decidirAvisoTrasError y batería del repositorio
layer: tests
files:
  create: [test/dominio-aviso.test.mjs]
  modify: [test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: dominio-aviso
    type: code
    description: funciones puras
  - artifact_id: repo-avisos
    type: code
    description: operaciones nuevas del puerto
produce:
  - artifact_id: suite-h11-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 25
risk: low
```

- `tipoDeAviso`: `CitaCanceladaPorLaClienta`, `CitaReconfirmada`, `CitaConfirmada`, `CitaCanceladaPorLaDuena`, `CitaCerrada`.
- `variablesDelAviso`: orden de las 5 variables; hora a las 12:00 (`12:00 m.`), a la mañana y a la noche; texto renderizado con `renderizarPlantilla` sin punto doble.
- `decidirAvisoTrasError`: permanente en el primer intento; transitorio en el intento 1, 2 y 3; transitorio con 300 s vencidos.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad

```yaml
id: S-TEST-3
title: El aviso va solo a la dueña del salón de la cita y no deja datos personales en registros ni eventos
layer: tests
files:
  create: [test/h11-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: aviso-en-transicion
    type: code
    description: Procesador con logger capturable
  - artifact_id: controles-avisos
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 4.2 Authorization, § 1 tabla de datos, § 6.3 minimización
produce:
  - artifact_id: suite-h11-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 25
risk: medium
```

| Caso | Prueba |
|---|---|
| Dos salones | La clienta tiene citas en el salón A y el salón B (dos dueñas); cancela la del B citando su recordatorio → el aviso llega solo a la dueña del B; la del A no recibe nada |
| Clienta sin cita no avisa | Un número desconocido escribe `cancelo` → ninguna dueña recibe aviso |
| `responde_a` ajeno | La clienta B cita el recordatorio de la clienta A y escribe `cancelo` → no se cancela la cita de A ni se avisa a su dueña |
| Registros y eventos sin datos personales | Ninguna línea capturada, evento ni aviso guardado contiene `Laura Gómez`, `tinte`, un teléfono ni el texto escrito; sí `cita_id`, `salon_id`, `tipo`, `secuencia`, `mensaje_id` |
| La clienta no recibe el aviso | Tras AC-2 y AC-3, la lista de enviados de la clienta solo tiene el recordatorio |

- **DoD:** `node --test` pasa completo.

### 2.6 Observability

#### S-OBS-1 · Registros, eventos y métrica del aviso

```yaml
id: S-OBS-1
title: Registros del aviso con correlacion_id, AvisoDeCancelacionEnviado y MensajeNoEntregado, métrica MensajesNoEntregados
layer: observability
files:
  create: []
  modify: [src/respuestas/avisar-duena.mjs, src/recordatorios/vigilante.mjs]
consume:
  - artifact_id: avisar-duena
    type: code
    description: ramas del envío
  - artifact_id: reintento-avisos
    type: code
    description: paso del vigilante
  - artifact_id: external:observability
    type: docs
    description: D12-4, § 1.2 componentes procesador y vigilante, eventos de negocio (avisos de cancelación enviados), alerta 2
produce:
  - artifact_id: obs-avisos
    type: code
    description: líneas de registro JSON, eventos de dominio y métrica con alarma
estimated_minutes: 20
risk: low
```

- **Acciones:**
  1. `componente: 'procesador'` (o `'vigilante'` en el reintento), `correlacion_id = respuesta_id`: `AvisoDeCancelacionEnviado` (`INFO`, con `salon_id`, `cita_id`, `tipo`, `secuencia`, `intentos`, `via`), `aviso_reintento` (`WARN`, con `error_tipo`, `codigo_proveedor`), `MensajeNoEntregado` (`ERROR`, `tipo_mensaje: 'aviso_a_duena'`), `aviso_sin_destino` (`WARN`).
  2. Eventos con `agregarEvento` y las claves de events.md (`AvisoDeCancelacionEnviado:<cita_id>:<secuencia>`, `MensajeNoEntregado:<cita_id>:aviso_a_duena:<secuencia>`).
  3. Métricas: `MensajesNoEntregados = 1` por aviso no entregado (alerta 2) y `FallosGuardado = 1` si no se puede guardar el aviso. Ninguna métrica nueva: el conteo de avisos para la medición del PRD § 7 sale de los eventos (OQ-H11-6).
- **DoD:** S-TEST-1 comprueba registros, eventos y métrica; S-TEST-3 comprueba que no tienen datos personales.

### 2.7 Security

#### S-SEC-1 · Controles del aviso

```yaml
id: S-SEC-1
title: Destino solo desde el salón de la cita, minimización en registros e ítems, aviso solo tras una transición aplicada
layer: security
files:
  create: []
  modify: [src/respuestas/avisar-duena.mjs]
consume:
  - artifact_id: avisar-duena
    type: code
    description: armado del destino y del registro
  - artifact_id: external:security
    type: docs
    description: § 4.2 ABAC por salon_id; § 1 Aviso a la dueña (PII); § 6.3 minimización
produce:
  - artifact_id: controles-avisos
    type: code
    description: controles activos de autorización y minimización
estimated_minutes: 15
risk: medium
```

- **Acciones:**
  1. **Authorization (§ 4.2):** el destino es siempre `numero_duena` del salón `cita.salon_id`, leído del repositorio; nunca un número del mensaje ni del aviso guardado. La cita llega solo por la asociación de H9, que ya se limita al teléfono que escribe.
  2. **Information disclosure:** el nombre y el servicio viajan solo como variables de la plantilla; no se guardan en el aviso, no van en `referencia` ni en registros ni eventos (ADR-007).
  3. **Repudiation / RF-12:** cada aviso queda guardado con su `respuesta_id`, que enlaza con la respuesta de la clienta que lo causó.
  4. **Abuso por repetición:** un aviso por respuesta aplicada; repetir "cancelo" o reenviar el mismo mensaje no genera más avisos (`sin_cambio` y `crearAviso` idempotente). Alternar "cancelo" y "sí" sí genera un aviso por cada cambio, como pide RB-11 (OQ-H11-7).
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ──┐
         ├──▶ S-BE-2 (avisar) ──┬──▶ S-BE-3 (en la transición) ──┐
S-DB-1 ──┘                      └──▶ S-BE-4 (vigilante) ◀─ S-DB-1 ┤
                                                                   ├──▶ S-OBS-1, S-SEC-1
S-BE-3, S-BE-4, S-OBS-1 ──▶ S-TEST-1
S-BE-1, S-DB-1          ──▶ S-TEST-2
S-BE-3, S-SEC-1         ──▶ S-TEST-3
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-BE-1 | — | S-DB-1 |
| S-DB-1 | — | S-BE-1 |
| S-BE-2 | S-BE-1, S-DB-1 | S-TEST-2 |
| S-BE-3 | S-BE-2 | S-BE-4 |
| S-BE-4 | S-BE-2, S-DB-1 | S-BE-3 |
| S-OBS-1 | S-BE-2, S-BE-4 | S-SEC-1 |
| S-SEC-1 | S-BE-2 | S-OBS-1 |
| S-TEST-2 | S-BE-1, S-DB-1 | S-BE-2 a S-BE-4 |
| S-TEST-1 | S-BE-3, S-BE-4, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-3, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo van primero S-BE-1 (un aviso con la acción o los datos equivocados confunde a la dueña) y S-BE-2 (el destino y la idempotencia del envío). Total estimado: 315 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · "cancelo" sin recordatorio no genera aviso | S-TEST-1 | **Sí, en parte.** Con el canal emulado: la dueña registra una cita para un día lejano con año, la clienta escribe "cancelo" y la lista de enviados de la dueña no tiene ningún mensaje que empiece con "Aviso TurnoFácil:". Que la cita siga en "Sin confirmar" lo cubren las pruebas automatizadas, por el mismo motivo que en H9 (la vista llega como un solo texto con el día de la semana) |
| AC-2 · la dueña recibe el aviso de cancelación | S-TEST-1 (texto exacto, reloj fijo para enviar el recordatorio) | **No.** Hace falta que la clienta ya haya recibido un recordatorio, y los recordatorios salen el día anterior a la cita. Desde afuera no hay forma de adelantar el reloj ni de disparar un recordatorio en el momento. Lo cubren las pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar |
| AC-3 · la dueña recibe el aviso si la clienta vuelve a confirmar | S-TEST-1 (cancelar y reconfirmar tras el recordatorio) | **No.** Parte de una cancelación hecha respondiendo a un recordatorio, y desde afuera no se puede hacer que llegue un recordatorio sin esperar al día anterior a la cita. Lo cubren las pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar |
| VT · sin aviso sin transición, idempotencia, reintentos, RF-12 | S-TEST-1, S-TEST-2 | No |
| VT · solo la dueña del salón de la cita, sin datos personales | S-TEST-3 | No |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:rfc`, `external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los archivos de H1 a H10 que se modifican (respuesta de la clienta, Procesador, vigilante, arranque, repositorio, claves y suites de H9 y H10) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (AC-2 y AC-3, y la parte de la vista en AC-1, solo con pruebas automatizadas).
2. `node --test` pasa completo, incluidas las suites de H1 a H10.
3. El aviso cumple api-contract § 3.4 (plantilla y orden de variables) y § 4.1 (puerto y clases de error).
4. Hay un registro JSON por mensaje procesado y por tarea.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H11-1 | Dónde se envía el aviso | En el mismo Procesador, justo después de guardar la cita y su evento; no por una cola ni una tarea aparte | RFC § 5.9 y ADR-009 piden generarlo en la misma transición; un envío cabe de sobra en los 10 s. Moverlo a una tarea aparte es un cambio acotado a `aplicar-respuesta.mjs` |
| OQ-H11-2 | Cómo se reintenta | Primer intento en línea; los reintentos los hace el vigilante (cada minuto), máximo 3 intentos y 300 s desde el primero | ADR-004 fija 10 s, 30 s y 300 s; esperar dentro del mensaje de la cola gastaría el límite de 10 s. Con el vigilante el reintento llega hasta 60 s más tarde. Programar tareas a hora exacta por aviso es más preciso pero agrega más piezas |
| OQ-H11-3 | Tope de avisos por ejecución del vigilante | 10, además de los 20 recordatorios y 20 cierres | Cabe en 10 s con el volumen del piloto. Subirlo es una constante |
| OQ-H11-4 | Salón con el envío desactivado | El aviso a la dueña se envía igual; solo se omite si el salón no tiene número de dueña | `envio_activo` controla los recordatorios a las clientas; la dueña sigue usando el chat. Cambiarlo es una condición en `avisar()` |
| OQ-H11-5 | Reintento de un aviso cuando la cita volvió a cambiar | Se reenvía igual: cada aviso cuenta su propio cambio y la dueña recibe los dos en el orden en que salen | Inv-AVI-01 pide un aviso por cada cambio. Si un aviso de cancelación se reintenta después del de reconfirmación, la dueña los recibe desordenados; se acepta porque es raro y cada texto dice qué pasó |
| OQ-H11-6 | Métrica de avisos enviados | Solo el evento `AvisoDeCancelacionEnviado`; ninguna métrica nueva | Solo 5 métricas tienen alarma y la medición del PRD § 7 se arma desde los eventos. Agregar una métrica es una línea |
| OQ-H11-7 | Clienta que alterna "cancelo" y "sí" muchas veces | Un aviso por cada cambio, sin límite | RB-11 pide aviso en toda cancelación y reconfirmación. Si el piloto muestra abuso, se agrega un límite en `avisar()` |
| OQ-H11-8 | Estados internos del aviso | Se suman `pendiente` y `reintentar` a los de domain-model § 3.7 (`enviado`, `no_entregado`) | Hacen falta para reintentar y para no enviar dos veces el mismo aviso. Los estados finales siguen siendo los del modelo |
| OQ-H11-9 | Riesgo de la hipótesis | Se construye tal cual el PRD, con `[ASUNCIÓN]` de que el aviso es útil (PRD § 4) y la plantilla sujeta a aprobación de Meta | Inv-AVI-03: si se corta US-04, se quita la llamada en `aplicar-respuesta.mjs` y se cortan juntos los dos avisos |
