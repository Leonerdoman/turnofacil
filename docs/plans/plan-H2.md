# Plan ejecutable · H2 · Registrar una cita por chat

**Date:** 2026-12-01
**Story:** docs/stories.md § H2
**Estimación:** 5 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- H2 reemplaza la rama "dueña → siempre `R-06`" del Procesador de H1 por el **intérprete determinista** (ADR-008) del comando Registrar (api-contract § 3.1.1). Una cita válida queda guardada en estado `guardada`, se registra `CitaRegistrada` y la dueña recibe `R-01` en menos de 10 s.
- Se prueba igual que H1: por el **canal emulado** (api-contract § 10) con la dueña de prueba `+573000000001`. Entra al mismo Procesador que usará el webhook de Meta.
- **Límite con H3 y H4.** El intérprete de H2 ya detecta todos los motivos de rechazo (dato faltante, teléfono inválido, hora ambigua, fecha pasada, duplicada) y **nunca guarda** una cita inválida (Inv-CIT-01 a 04). Pero los mensajes propios de cada rechazo (`R-02` a `R-05`, `R-13`) son de H3 y H4. Mientras tanto, todo rechazo responde `R-06`, en una sola función que H3 reemplaza (OQ-H2-1).
- **El webhook de Meta (`POST /webhook/meta`) no se construye en H2.** No hay cuenta de Meta ni secreto para verificar la firma, y la firma es el criterio AC-3 de H5. Se construye en H5 (OQ-H2-2).
- AC-1, AC-2 y AC-3 se comprueban **en el ambiente desplegado** y también con pruebas automatizadas. Los dos puntos de la verificación técnica que dependen del reloj o de forzar un error (año siguiente en `dd/mm` y `R-07`) quedan **solo en pruebas automatizadas**, como dice la historia.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-01 (criterios 1.1 y 1.2) · § 6 Rendimiento (confirmación en menos de 10 s, `[ASUNCIÓN SIN EVIDENCIA]`) · § 6 Observabilidad (alerta 3: fallo al guardar).
- **RFC:** § 1.2 RF-01 · § 5.1 y § 5.8 · § 2.1.4 (zona fija America/Bogota; error al guardar → aviso a la dueña).
- **ADRs aplicables:**
  - ADR-006 · el `salon_id` sale del número del remitente, nunca del texto.
  - ADR-007 · registros sin nombre ni teléfono; solo `salon_id`, `cita_id` y, si hace falta, `telefono_seudonimo`.
  - ADR-008 · intérprete con reglas deterministas: funciones puras, sin IA ni red.
  - ADR-009 · un mensaje se procesa una sola vez (`registrarMensajeProcesado`). Se mantiene la cola en proceso de H1 (OQ-H2-6).
  - ADR-005 · toda escritura pasa por el puerto `Repositorio` (memoria en pruebas, DynamoDB en Lambda).
  - ADR-001 · reemplazado en la práctica por la plantilla fija (`.mjs` sin compilar), como en H1 (plan-H1, OQ-H1-1).
- **Entidades del UL (domain-model § 3.1–3.3):** Salón (`salon_id`, `numero_duena`), Cita (`cita_id`, `salon_id`, `nombre_clienta`, `telefono`, `servicio`, `inicio`, `estado = guardada`, `registrada_en`, `clienta_dada_de_baja_al_registrar`, `datos_borrados`), Comando de la dueña (`tipo = registrar`, `resultado`), value objects `NombreClienta`, `Telefono`, `Servicio`, `Inicio`. Evento `CitaRegistrada` (domain-model § 4; events.md § 2.1).
- **Endpoints del contract:** comando Registrar § 3.1.1 (normalización previa § 3.1, formatos de día y hora, regla de la hora § 3.1.1.1, orden de validaciones) · catálogo § 3.2 (`R-01`, `R-06`, `R-07`; `dia_texto` y `hora_texto`) · puerto `Repositorio` § 4.2 (`guardarCita` → `ok` | `duplicada`, `agregarEvento`) · puerto `CanalWhatsApp.enviarTexto` § 4.1 · `MensajeEntrante` § 6.2 · `ResultadoComando` y `MotivoRechazo` § 6.1 · `error_almacen` § 6.4 · Frontera E § 10.1 y § 10.2 para las comprobaciones.
- **Controles de security:** security-design § 4.2 (matriz: solo la dueña de su salón registra; ABAC por `salon_id` tomado del remitente) · § 6.2 (validación de entrada, nombre y servicio sin saltos de línea ni caracteres de control, aislamiento entre salones, idempotencia, errores sin detalles internos) · § 6.3 (minimización).
- **Observabilidad requerida:** observability-design § 1.2 (campos obligatorios; Procesador registra clasificación, comando interpretado o rechazado con `motivo`, cada evento de dominio, respuesta enviada y fallo de guardado en `ERROR`) · métricas `FalloGuardado` (alerta 3 del PRD, AL-06), `LatenciaRespuestaDueña` y `RespuestaDueñaLenta` (AL-10) · D12-4 (`correlacion_id` = `mensaje_id`) · D12-6 (canal emulado medido igual).
- **CLAUDE.md y `.build/reglas.md`:** código en `src/**/*.mjs` sin dependencias de terceros · pruebas `test/**/*.test.mjs` con `node:test` y `node:assert`, comando `node --test` · datos inyectados y en memoria en las pruebas · un registro JSON por petición · métricas por EMF en `METRICAS_ESPACIO`, sin dimensiones; la métrica con alarma se llama `FallosGuardado` · ningún secreto en el código.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml` → `package.json` (`"test": "node --test"`) y CLAUDE.md declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1) y se reutiliza

`src/procesador/procesador.mjs` (clasificación por número, idempotencia), `src/procesador/respuestas.mjs` (catálogo de textos), `src/datos/repositorio.mjs` y `claves.mjs` (tabla única), `src/comun/{hora,telefono,seudonimo,ulid,log}.mjs`, `src/cola/cola-en-proceso.mjs`, rutas del canal emulado y `test/apoyo/eventos-api.mjs`.

### 1.3 Lo que NO entra en H2

- Textos de rechazo `R-02`, `R-03`, `R-04`, `R-05` (H3) y la aclaración de hora `R-13` con `pendiente_aclaracion` (H4).
- `R-01b` y la consulta del Contacto de clienta (H10): en H2 `clienta_dada_de_baja` siempre es `false`.
- Creación de recordatorios y eventos programados al registrar (H8): `recordatorios_programados: []`.
- Webhook de Meta, Frontera A (H5).
- Editar una cita y varias citas en un mismo mensaje (fuera de alcance de la historia).

---

## 2. Subtasks (vertical slice)

Capas: **sin frontend** (TurnoFácil no tiene pantallas; la dueña usa solo WhatsApp). **Sin migraciones SQL**: la tabla es DynamoDB sin esquema; la subtarea de datos agrega las claves de la cita.

### 2.1 Database

#### S-DB-1 · Clave de la cita y operación `guardarCita`

```yaml
id: S-DB-1
title: Ítem de la cita en la tabla única con unicidad por (salón, teléfono, inicio) y operación guardarCita
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: api-contract § 4.2 guardarCita (ok | duplicada, unicidad por salon_id, telefono, inicio)
  - artifact_id: external:domain
    type: docs
    description: atributos de Cita e Inv-CIT-04 (domain-model § 3.2)
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (puerto Repositorio), ADR-007 (sin datos personales en claves ni registros)
produce:
  - artifact_id: repo-cita
    type: code
    description: repo.guardarCita(cita, {telefono_seudonimo}) → {ok:true, valor:'ok'|'duplicada'} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 40
risk: medium
```

- **Clave** (en `claves.mjs`): `cita: (salonId, inicio, seudonimo) => ({ pk: 'SALON#<salon_id>', sk: 'CITA#<inicio>#<telefono_seudonimo>' })`.
  - El `inicio` va primero en `sk` para que H7 liste las citas de un día por prefijo `CITA#<aaaa-mm-dd>`.
  - Se usa el **seudónimo** del teléfono, no el teléfono: así la clave no lleva datos personales y el borrado de H12 puede vaciar `nombre_clienta` y `telefono` sin tocar la clave (el rol no tiene `DeleteItem`).
- **Atributos:** los de domain-model § 3.2: `cita_id` (ULID), `salon_id`, `nombre_clienta`, `telefono`, `servicio`, `inicio`, `estado: 'guardada'`, `ultima_respuesta_valida: null`, `registrada_en`, `clienta_dada_de_baja_al_registrar`, `datos_borrados: false`, más `version: 1` para `actualizarCita` (H6).
- **Acciones:**
  1. `guardarCita`: un solo `put` con `{ siNoExiste: true }`. Si gana, `'ok'`; si la clave ya existe, `'duplicada'` (Inv-CIT-04). Es atómico: no hay segundo ítem que pueda quedar a medias.
  2. Errores del almacén → `error_almacen`, como el resto del repositorio.
  3. Agregar a la batería de contrato del puerto: guardar, guardar de nuevo la misma (salón, teléfono, inicio) → `duplicada`; mismo teléfono e inicio en **otro** salón → `ok`; mismo teléfono en otro inicio → `ok`.
- **DoD:** la batería de contrato pasa con el repositorio en memoria; ningún teléfono ni nombre en `pk`/`sk`.

### 2.2 Backend

#### S-BE-1 · Lectura de día y hora, y formato de `dia_texto` / `hora_texto`

```yaml
id: S-BE-1
title: Funciones puras para leer el día y la hora del contrato y escribirlos como los pide el catálogo
layer: backend
files:
  create: [src/interprete/fecha-hora.mjs]
  modify: []
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.1 formatos de día y de hora, regla dd/mm sin año (60 días), § 3.1.1.1 lectura sin a. m./p. m., § 3.2 dia_texto y hora_texto, § 1 ISO 8601 con -05:00
produce:
  - artifact_id: fecha-hora
    type: code
    description: leerDia(texto, hoy) → {fecha:'aaaa-mm-dd'} | null; leerHora(texto) → {hh, mm} | {ambigua:h} | null; armarInicio(fecha, hora) → ISO -05:00; diaTexto(inicio); horaTexto(inicio)
estimated_minutes: 60
risk: high
```

- **Acciones:**
  1. `leerDia(texto, hoy)` sobre texto normalizado: `dd/mm`, `d/m`, `dd/mm/aaaa`, `dd-mm`, `dd-mm-aaaa`, `hoy`, `mañana`, `pasado mañana` y días de la semana (`viernes` = el próximo; si hoy es viernes, el de la semana siguiente). Valida que la fecha exista (31/02 → `null`). **`dd/mm` sin año:** año en curso; si ya pasó y en el año siguiente cae dentro de los próximos 60 días, año siguiente.
  2. `leerHora(texto)`: `3:00 pm`, `3pm`, `3 p. m.`, `3:30pm`, `11:00 am`, `15:00`, `15h`, `15:30`. Sin a. m. ni p. m. aplica § 3.1.1.1: 12 → mediodía, 1–6 → p. m., 10–11 → a. m., 0 y 13–23 → tal cual, **7, 8 y 9 → `{ambigua}`** (nunca se supone). Minutos 00–59; si no, `null`.
  3. `hoy` llega como parámetro (reloj inyectado), calculado en America/Bogota con desfase fijo `-05:00` (sin depender de `TZ`).
  4. `diaTexto`: día de la semana abreviado y `dd/mm` (`vie 28/11`), con las abreviaturas `lun, mar, mié, jue, vie, sáb, dom` (OQ-H2-4). `horaTexto`: 12 horas con `a. m.` / `p. m.` (`3:00 p. m.`, `11:00 a. m.`); las 12:00 en punto se escriben `12:00 m.` (§ 3.1.1.1).
- **DoD:** pruebas unitarias (S-TEST-2) con cada formato de la tabla del contrato, la regla de 60 días con un "hoy" fijo en diciembre, fechas imposibles y los años después de 2100 que usan las comprobaciones.

#### S-BE-2 · Intérprete del comando Registrar

```yaml
id: S-BE-2
title: Detección del comando y lectura de los cinco datos por su forma, con resultado tipado
layer: backend
files:
  create: [src/interprete/normalizar.mjs, src/interprete/comando.mjs, src/interprete/registrar.mjs]
  modify: []
consume:
  - artifact_id: fecha-hora
    type: code
    description: leerDia, leerHora, armarInicio
  - artifact_id: external:contract
    type: contract
    description: § 3.1 normalización previa y sinónimos, § 3.1.1 tabla de datos y orden de validaciones, § 6.1 MotivoRechazo
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas, funciones puras)
produce:
  - artifact_id: interprete-registrar
    type: code
    description: detectarComando(texto) → 'registrar' | null; interpretarRegistrar(texto, hoy) → {ok:true, datos:{nombre_clienta, telefono, servicio, inicio}} | {ok:false, motivo, dato_faltante?} | {ok:false, motivo:'hora_ambigua', hora}
estimated_minutes: 75
risk: high
```

- **Acciones:**
  1. `normalizar(texto)`: minúsculas, sin tildes ni diéresis, espacios múltiples reducidos a uno. Se usa **solo para reconocer** la palabra clave, el día y la hora. El nombre y el servicio se guardan con sus mayúsculas y tildes originales (D9-3).
  2. `detectarComando`: la palabra clave `cita`, `registrar` o `agendar` como **palabra completa** al inicio, seguida de `:`, `-`, espacio o salto de línea. `citas` no cuenta (es sinónimo de Vista, H7). En H2, `cancelar` y `vista` todavía devuelven `null` (→ `R-06`).
  3. Lo que sigue a la palabra clave se parte por comas y saltos de línea; se recortan los espacios y se descartan los trozos vacíos. Así valen AC-1, AC-2 (`CITA - …`) y AC-3 (un dato por renglón).
  4. Cada trozo se clasifica **por su forma**, en este orden: día (`leerDia`) → hora (`leerHora`) → teléfono (solo dígitos y `+ - . ( )` y espacios, con al menos 5 dígitos) → texto. El primer texto es la clienta y el segundo el servicio. Leer por forma y no por posición deja a H3 saber qué dato falta ("falta el servicio").
  5. Validaciones en el orden del contrato: datos completos (falta alguno o sobra un texto → `dato_faltante` con el nombre del dato) → teléfono (`normalizarTelefono` de `src/comun/telefono.mjs`: quita separadores y acepta `3XXXXXXXXX`, `573XXXXXXXXX`, `+573XXXXXXXXX` → `+573XXXXXXXXX`; si no, `telefono_invalido`) → hora sin ambigüedad (`hora_ambigua`). La fecha futura y la duplicada las valida la Cita (S-BE-3) y el repositorio.
  6. Nombre de 1 a 80 caracteres y servicio de 1 a 60 (api-contract § 3.1.1), sin caracteres de control (security-design § 6.2). Fuera de eso → `dato_faltante` de ese dato (OQ-H2-5).
- **DoD:** las tres formas de los criterios (AC-1, AC-2, AC-3) dan `ok:true` con los datos esperados; cada motivo de rechazo tiene un caso; el módulo no importa nada de `src/datos` ni `src/canal` (función pura).

#### S-BE-3 · Agregado Cita: `registrar`

```yaml
id: S-BE-3
title: Cita.registrar(datos, ahora) arma la cita en estado guardada y aplica Inv-CIT-01 a Inv-CIT-03
layer: backend
files:
  create: [src/dominio/cita.mjs]
  modify: []
consume:
  - artifact_id: interprete-registrar
    type: code
    description: datos interpretados
  - artifact_id: external:domain
    type: docs
    description: domain-model § 3.2 atributos, invariantes y operación registrar(datos, condicionClienta)
produce:
  - artifact_id: dominio-cita
    type: code
    description: registrarCita({datos, salon_id, ahora, clienta_dada_de_baja}) → {ok:true, cita} | {ok:false, motivo:'fecha_pasada'}
estimated_minutes: 25
risk: medium
```

- **Acciones:** vuelve a exigir los cinco datos y el teléfono normalizado (defensa en el dominio, no solo en el intérprete); `inicio <= ahora` → `fecha_pasada` (Inv-CIT-03); si pasa, crea la cita con `cita_id` ULID, `estado: 'guardada'`, `registrada_en: ahora`, `clienta_dada_de_baja_al_registrar` del parámetro (en H2 siempre `false`).
- **DoD:** una cita con inicio un minuto antes de `ahora` no se crea; una con datos completos nace en `guardada`.

#### S-BE-4 · Procesador: rama Registrar con respuestas `R-01`, `R-06` y `R-07`

```yaml
id: S-BE-4
title: El Procesador interpreta el texto de la dueña, guarda la cita, registra CitaRegistrada y responde
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs, src/procesador/respuestas.mjs, src/arranque.mjs]
consume:
  - artifact_id: interprete-registrar
    type: code
    description: detectarComando, interpretarRegistrar
  - artifact_id: dominio-cita
    type: code
    description: registrarCita
  - artifact_id: repo-cita
    type: code
    description: guardarCita
  - artifact_id: fecha-hora
    type: code
    description: diaTexto, horaTexto
  - artifact_id: metricas
    type: code
    description: publicarMetrica
  - artifact_id: external:contract
    type: contract
    description: § 3.2 textos R-01, R-06, R-07; events.md § 2.1 CitaRegistrada
produce:
  - artifact_id: procesador-registrar
    type: code
    description: procesar(MensajeEntrante) de la dueña → {clasificacion:'duena', resultado:'guardada'|'rechazado:<motivo>'|'no_entendido'|'error_al_guardar', cita_id?}
estimated_minutes: 60
risk: high
```

- **Acciones** (después de la idempotencia y la clasificación por número que ya hace H1):
  1. Reloj inyectado en `crearProcesador({ repo, canal, log, reloj, metricas, seudonimo })`; `arranque.mjs` pasa el real.
  2. `detectarComando(texto)`; si no es `registrar` (o `texto` es `null`) → `R-06` como en H1.
  3. `interpretarRegistrar` → `registrarCita` con el `salon_id` **del salón del remitente** (ADR-006) → `guardarCita`.
  4. **Guardada:** `agregarEvento({ tipo: 'CitaRegistrada', version: 1, salon_id, cita_id, causado_por: mensaje_id, clave_idempotencia: 'CitaRegistrada:<mensaje_id>', datos: { inicio, clienta_dada_de_baja: false, recordatorios_programados: [] } })` → `enviarTexto` `R-01` con `{clienta, servicio, dia_texto, hora_texto}` y `referencia { salon_id, cita_id, tipo_mensaje: 'respuesta_duena' }`. Si falla solo el evento, la cita ya existe: se responde `R-01` igual y se registra `ERROR` con `FallosGuardado` (OQ-H2-7).
  5. **Rechazo** (cualquier motivo, incluida `duplicada` y `hora_ambigua`): no se guarda nada; responde con `respuestaDeRechazo(motivo)`, que en H2 devuelve `R-06` (OQ-H2-1). H3 y H4 cambian solo esa función. Resultado `rechazado:<motivo>`.
  6. **Error del almacén al guardar:** responde `R-07`, registra `ERROR` `fallo_guardado` con `operacion: 'registrar'` y publica `FallosGuardado = 1`. Resultado `error_al_guardar`. El Procesador devuelve `ok:true`, porque la dueña ya fue avisada: la ruta del canal emulado responde 202 y no 500.
  7. `respuestas.mjs`: agrega `R-01` y `R-07` del catálogo y una función `armarRespuesta(codigo, variables)`.
- **DoD:** AC-1, AC-2 y AC-3 pasan por el handler (S-TEST-1); el texto de `R-01` es exactamente el del catálogo; las pruebas de H1 siguen en verde ("Hola" sigue dando `R-06`).

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas; la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` + `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén y reloj inyectados con `crearHandler(deps)`.

#### S-TEST-1 · Criterios de aceptación por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1, AC-2 y AC-3 de punta a punta, más los dos puntos solo automatizados de la verificación técnica
layer: tests
files:
  create: [test/h2-registrar.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-registrar
    type: code
    description: handler con dependencias en memoria y reloj fijo
  - artifact_id: external:story
    type: docs
    description: AC-1 a AC-3 y Verificación técnica de H2
produce:
  - artifact_id: suite-h2-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 60
risk: low
```

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 | Salón de prueba sembrado · `POST /prueba/canal-emulado/mensajes` como dueña `+573000000001` con `Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 3:00 pm` · `GET mensajes-enviados` trae exactamente `Listo ✅ Cita guardada: Laura Gómez · tinte · dom 15/03 · 3:00 p. m. Le enviaremos los recordatorios.` con `codigo: 'R-01'` · la cita está guardada con `estado: 'guardada'`, teléfono `+573000000101` e inicio `2105-03-15T15:00:00-05:00` · hay un `CitaRegistrada` · `enviado_en − recibido_en` < 10 s |
| AC-2 | `CITA - Ana Ruiz, +57 300 000 0102, corte, <día lejano con año>, 15:30` → `R-01` con `Ana Ruiz`, `corte`, ese día y `3:30 p. m.`; teléfono guardado `+573000000102` |
| AC-3 | `Cita:` y en renglones separados clienta, `3000000103`, servicio, día lejano con año y `11:00 am` → `R-01` con ese día y `11:00 a. m.` |
| Teléfonos (verificación técnica) | `3001234567`, `+573001234567` y `573001234567` se guardan como `+573001234567` |
| Año siguiente (solo automatizado) | Reloj fijo 20/12/2026 · `… 05/01, 3:00 pm` → inicio `2027-01-05T15:00:00-05:00`; con `05/03` (fuera de 60 días) → rechazo `fecha_pasada` y respuesta provisional `R-06` |
| `R-07` (solo automatizado) | Repositorio en memoria cuyo `guardarCita` falla · cita válida → respuesta `R-07`, ninguna cita guardada, una línea `ERROR` `fallo_guardado`, una línea EMF con `FallosGuardado: 1`, ruta responde 202 |
| Rechazos provisionales | Un caso por motivo (falta servicio, teléfono `12345`, fecha 10/01/2020, misma cita dos veces, hora `8`) → no se guarda nada nuevo y la respuesta es `R-06`. H3 y H4 cambian la respuesta esperada |
| Idempotencia | Mismo `MensajeEntrante` procesado dos veces → una cita, un evento y una respuesta |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1.

#### S-TEST-2 · Pruebas unitarias del intérprete y de día/hora

```yaml
id: S-TEST-2
title: Tabla de casos de leerDia, leerHora, diaTexto, horaTexto, detectarComando e interpretarRegistrar
layer: tests
files:
  create: [test/interprete-fecha-hora.test.mjs, test/interprete-registrar.test.mjs, test/dominio-cita.test.mjs]
  modify: []
consume:
  - artifact_id: fecha-hora
    type: code
    description: funciones puras de día y hora
  - artifact_id: interprete-registrar
    type: code
    description: detectarComando, interpretarRegistrar
  - artifact_id: dominio-cita
    type: code
    description: registrarCita
produce:
  - artifact_id: suite-h2-interprete
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 45
risk: low
```

- Casos mínimos: cada formato de día y de hora del contrato; 12, 12:30, 1–6, 10, 11, 0:30 y 7/8/9 (ambigua); 31/02 y 25:00 → `null`; `diaTexto` de un sábado y un miércoles (con tilde); `citas 28/11` no es Registrar; `Registrar` y `agendar` sí; `cita` en medio del texto no es comando.

#### S-TEST-3 · Pruebas de seguridad del registro

```yaml
id: S-TEST-3
title: Solo la dueña registra, aislamiento entre salones y registros sin datos personales
layer: tests
files:
  create: [test/h2-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-registrar
    type: code
    description: handler con dependencias en memoria y logger capturable
  - artifact_id: controles-registro
    type: code
    description: límites de largo y limpieza de caracteres de control
  - artifact_id: external:security
    type: docs
    description: § 4.2 matriz de permisos, § 6.2 aislamiento entre salones
produce:
  - artifact_id: suite-h2-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 40
risk: medium
```

| Caso | Prueba |
|---|---|
| Número que no es dueña | `Cita: …` válida desde `+573000000901` → ninguna cita guardada, ningún envío |
| Aislamiento entre salones | Dos salones (A y B) en memoria · la dueña B registra la misma clienta, teléfono e inicio que A → `R-01` y la cita queda en el salón B; la de A no cambia. La dueña A escribe en el texto un nombre de salón o un `salon_id` de B → la cita queda en A |
| Registros sin datos personales | Capturar todas las líneas del logger y de métricas en AC-1: ninguna contiene `Laura`, `tinte`, `3000000101` ni `+573000000101`; sí contienen `salon_id` y `cita_id` |
| Evento sin datos personales | `CitaRegistrada` guardado no tiene nombre, servicio ni teléfono |
| Entrada con caracteres de control | Nombre con `\u0000` o servicio de 61 caracteres → no se guarda |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registros del comando y métricas por EMF

```yaml
id: S-OBS-1
title: Registros del comando Registrar y métricas FallosGuardado, LatenciaRespuestaDueña y RespuestaDueñaLenta
layer: observability
files:
  create: [src/comun/metricas.mjs]
  modify: [src/procesador/procesador.mjs, src/arranque.mjs]
consume:
  - artifact_id: external:observability
    type: docs
    description: § 1.2 campos y registros del Procesador, métricas propias, D12-4, D12-6
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md · métricas con alarma por EMF en METRICAS_ESPACIO sin dimensiones
produce:
  - artifact_id: metricas
    type: code
    description: crearMetricas({espacio, salida}).publicar(nombre, valor, unidad) que escribe una línea EMF propia
estimated_minutes: 35
risk: low
```

- **Acciones:**
  1. `metricas.mjs`: escribe `{"_aws":{"Timestamp":…,"CloudWatchMetrics":[{"Namespace":"<METRICAS_ESPACIO>","Dimensions":[[]],"Metrics":[{"Name":…,"Unit":…}]}]},"<Nombre>":<valor>}` en una línea aparte. Sin `METRICAS_ESPACIO` no publica nada (las pruebas inyectan la salida).
  2. Registros del Procesador (componente `procesador`, `correlacion_id` = `mensaje_id`): `comando_interpretado` con `tipo: 'registrar'`; `RegistroRechazado` (`INFO`) con `motivo`; `CitaRegistrada` con `salon_id` y `cita_id`; `respuesta_enviada` con `codigo` y `duracion_ms`; `fallo_guardado` (`ERROR`) con `operacion` y `error_tipo`. Nunca nombre, servicio, teléfono ni texto.
  3. Métricas: `FallosGuardado` = 1 en cada fallo al guardar (alarma de la plantilla; AL-06 y alerta 3 del PRD). `LatenciaRespuestaDueña` (ms, desde `recibido_en` hasta `aceptado_en` del envío) y `RespuestaDueñaLenta` = 1 si supera 10 000 ms, en cada respuesta a un comando. Estas dos no tienen alarma en la plantilla (OQ-H2-8).
  4. La línea por petición de la ruta del canal emulado (H1) no cambia.
- **DoD:** S-TEST-1 comprueba la línea EMF de `FallosGuardado`; S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Controles del registro

```yaml
id: S-SEC-1
title: salon_id solo del remitente, validación de entrada y respuestas sin detalles internos
layer: security
files:
  create: []
  modify: [src/interprete/registrar.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: interprete-registrar
    type: code
    description: lectura de nombre y servicio
  - artifact_id: external:security
    type: docs
    description: § 4.2 ABAC por salon_id del remitente, § 6.2 validación de entrada y errores sin detalle, § 6.3 minimización
produce:
  - artifact_id: controles-registro
    type: code
    description: validación de largo y caracteres de control en nombre y servicio; salon_id tomado solo de buscarSalonPorNumero; R-07 sin detalle técnico
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. El Procesador pasa a `registrarCita` y a `guardarCita` **solo** el `salon_id` devuelto por `buscarSalonPorNumero(telefono_remitente)`. El intérprete no lee ni devuelve ningún identificador de salón.
  2. Nombre y servicio: se recortan; se rechazan caracteres de control (`\p{Cc}`) y largos fuera de 1–80 / 1–60. No hay salto de línea posible dentro de un dato, porque el salto separa datos.
  3. `R-07` y `R-06` no incluyen el código de error ni el detalle del almacén.
  4. El texto del mensaje no se registra en ningún nivel.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-DB-1 ───────────────────────────────┐
S-BE-1 ──▶ S-BE-2 ──┬──▶ S-BE-3 ──────┼──▶ S-BE-4 ──┬──▶ S-TEST-1
                    └──▶ S-SEC-1 ─────┤             └──▶ S-TEST-3
S-OBS-1 (metricas) ───────────────────┘
S-BE-1, S-BE-2, S-BE-3 ──▶ S-TEST-2
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-DB-1 | — | S-BE-1, S-OBS-1 |
| S-BE-1 | — | S-DB-1, S-OBS-1 |
| S-OBS-1 | — (la parte de registros del Procesador se hace junto con S-BE-4) | S-DB-1, S-BE-1 |
| S-BE-2 | S-BE-1 | S-DB-1, S-OBS-1 |
| S-BE-3 | S-BE-2 | S-SEC-1 |
| S-SEC-1 | S-BE-2 | S-BE-3 |
| S-BE-4 | S-DB-1, S-BE-3, S-SEC-1, S-OBS-1 | — |
| S-TEST-2 | S-BE-1, S-BE-2, S-BE-3 | S-BE-4 |
| S-TEST-1 | S-BE-4 | S-TEST-3 |
| S-TEST-3 | S-BE-4, S-SEC-1 | S-TEST-1 |

Sin ciclos. Orden por riesgo: S-BE-1 y S-BE-2 (alto: la lectura de día y hora es donde más puede fallar la historia) primero; S-BE-4 en cuanto tenga sus insumos. Total estimado: 460 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · cita guardada y confirmación en < 10 s | S-TEST-1 | Sí (ambiente de prueba, canal emulado) |
| AC-2 · variaciones de escritura | S-TEST-1 | Sí |
| AC-3 · un dato por renglón | S-TEST-1 | Sí |
| VT · normalización del teléfono | S-TEST-1, S-TEST-2 | No: solo automatizada |
| VT · `dd/mm` sin año del año siguiente | S-TEST-1, S-TEST-2 | No: solo automatizada (depende del reloj) |
| VT · error al guardar → `R-07` y alerta | S-TEST-1 | No: solo automatizada (hay que forzar el error) |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume`/`produce` con `artifact_id` únicos y `estimated_minutes`/`risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`): cada AC con al menos una prueba, `node --test` en verde (incluidas las suites de H1), respuestas de las rutas según api-contract § 10, un registro JSON por petición, ningún secreto en el código.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. Cada punto toma la opción más simple y se puede revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H2-1 | Qué responde H2 a un registro rechazado (`R-02` a `R-05` son de H3; `R-13` es de H4) | El intérprete y el dominio detectan todos los motivos y **nunca guardan** una cita inválida. La respuesta es `R-06` provisional, en una sola función `respuestaDeRechazo(motivo)` | Respeta el corte entre historias y deja a H3 y H4 cambiar una sola función. **Efecto visible mientras H3 no esté:** una cita repetida o con dato faltante recibe "No entendí el mensaje…". Si una comprobación tras el despliegue repite exactamente la misma cita (mismo teléfono, día y hora) en dos corridas, la segunda recibirá `R-06` y no `R-01` |
| OQ-H2-2 | `POST /webhook/meta` (Frontera A) | No se construye en H2; se construye en H5, que tiene la firma como criterio | No hay cuenta de Meta ni secreto para verificar firmas. El Procesador que se prueba es el mismo que usará el webhook. Agregarlo después no cambia nada de H2 |
| OQ-H2-3 | Clave de la cita con el seudónimo del teléfono | `sk = CITA#<inicio>#<telefono_seudonimo>`. Si la clave HMAC no está configurada, el seudónimo usa el SHA-256 del número, como en H1 (OQ-H1-8) | Un solo `put` condicional garantiza la unicidad. **Riesgo:** si después se configura la clave HMAC, las citas ya guardadas tienen otro seudónimo y la unicidad no las reconoce. Solo afecta datos de prueba; en producción la clave debe existir antes de la primera cita |
| OQ-H2-4 | Abreviaturas de `dia_texto` y año en fechas lejanas | `lun, mar, mié, jue, vie, sáb, dom` + `dd/mm`, **sin año**, exactamente como el catálogo (`vie 28/11`) | Es el formato aprobado del contrato. Para fechas de otro año la confirmación no lo muestra; agregarlo sería un cambio del contrato (versión menor) |
| OQ-H2-5 | Largo del nombre: contrato 1–80, security-design § 6.2 "máximo de 60" | Se sigue el contrato: nombre 1–80, servicio 1–60 | El contrato es la fuente de los value objects (§ 6.1). Fuera de rango → `dato_faltante` del dato; H3 decide el texto |
| OQ-H2-6 | Cola FIFO real (`COLA_URL` ya existe en el ambiente) frente a la cola en proceso de H1 | Se mantiene la cola en proceso de H1 | H2 no cambia la entrada y la respuesta sale dentro de la misma invocación, lo que ayuda a los 10 s. Pasar a SQS es cambiar solo `cola-en-proceso.mjs` y agregar el manejo de `Records` en el handler; conviene hacerlo con H5 (webhook) |
| OQ-H2-7 | Falla al guardar el evento `CitaRegistrada` después de guardar la cita | Se responde `R-01` igual, con registro `ERROR` y `FallosGuardado = 1` | La cita existe: decir "repite el mensaje" la haría ver como duplicada. **Costo:** esa cita queda sin su primer evento en la historia (RF-12); el runbook RB-04 ya revisa por registros |
| OQ-H2-8 | Métricas `LatenciaRespuestaDueña` y `RespuestaDueñaLenta` (AL-10) sin alarma en la plantilla | Se publican por EMF igual; la alarma queda pendiente | La plantilla solo tiene alarma para cinco métricas y `infra/` no se cambia. El nombre con alarma es `FallosGuardado` (plantilla), no `FalloGuardado` (observability-design) |
| OQ-H2-9 | Resultado del Comando de la dueña | No se guarda como ítem propio en H2: queda en el registro y en el evento | H2 no lo necesita para nada. H4 sí (`pendiente_aclaracion`) y lo agregará |
| OQ-H2-10 | Búsqueda de una cita por `cita_id` (`buscarCitaPorId`) | No se crea el índice en H2 | Lo necesitan H6 y H8. Agregarlo después exige reescribir las citas ya guardadas, que en el ambiente de prueba son solo datos sintéticos |
