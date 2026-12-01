# Plan ejecutable · H4 · Aclarar si la hora es de mañana o de noche

**Date:** 2026-12-01
**Story:** docs/stories.md § H4
**Estimación:** 3 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- Hoy (H2 y H3) una cita a las 7, 8 o 9 sin a. m. ni p. m. **no se guarda** y responde `R-06` provisional. La lectura ya detecta la hora ambigua (`leerHora` → `{ambigua}`), pero **pierde los minutos** (`8:30` quedaría como `8:00`) y el intérprete no devuelve los datos ya leídos.
- H4 hace tres cosas:
  1. Ante la hora ambigua, el chat pregunta con `R-13` ("¿A las 8 de la mañana o de la noche?…") y **guarda una aclaración pendiente** con los datos ya validados. La cita todavía no existe.
  2. Si la dueña responde "mañana" o "noche" (o la hora completa, como `8 pm`), se completan las validaciones que faltan (fecha futura, cita repetida) y se responde `R-01`, `R-04` o `R-05`.
  3. La aclaración se descarta sin guardar nada si la dueña envía otro comando o si pasan 30 minutos. Un texto que no es ni mañana ni noche repite `R-13`.
- **Un cambio de datos:** un ítem de aclaración pendiente por salón (`SALON#<salon_id>` / `ACLARACION`). Lleva nombre, teléfono y servicio hasta que se resuelve; al resolverse o descartarse se vacía.
- Las horas sin duda (1 a 6 → p. m., 10 y 11 → a. m., 12 → mediodía) ya funcionan desde H2. AC-3 solo se cubre con pruebas.
- Los tres criterios se comprueban **en el ambiente desplegado** con el canal emulado y también con pruebas automatizadas. El vencimiento a los 30 minutos, el descarte por un comando nuevo y la repetición de `R-13` quedan **solo en pruebas automatizadas**, como dice la historia.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-01, criterio 1.1 (registrar una cita con día y hora) · § 6 Rendimiento (confirmación en menos de 10 s, `[ASUNCIÓN SIN EVIDENCIA]`).
- **RFC:** § 1.2 RF-01 · § 2.1.4 (zona fija America/Bogota).
- **ADRs aplicables:**
  - ADR-008 · el intérprete aplica reglas deterministas con funciones puras, sin IA ni red. La lectura de "mañana" o "noche" también es una regla fija.
  - ADR-009 · los mensajes de un mismo remitente llegan en orden y una sola vez. Por eso la respuesta "noche" siempre se procesa después de la pregunta, y un mensaje repetido no guarda dos veces.
  - ADR-006 · el `salon_id` sale del número del remitente. La aclaración pendiente es del salón del remitente y solo la puede resolver esa dueña.
  - ADR-005 · la aclaración pendiente se lee y se escribe por el puerto `Repositorio` (memoria en pruebas, DynamoDB en Lambda).
  - ADR-007 · los registros no llevan nombre, servicio, teléfono ni texto. La hora ambigua (`8`) y la respuesta interpretada (`manana`/`noche`) sí se registran, porque no son datos personales.
- **Entidades del UL (domain-model):** Cita, `Inicio`, Comando de la dueña (§ 3.3) con `ResultadoComando`. Valor nuevo `pendiente_aclaracion` (api-contract § 8, término declarado). Invariantes Inv-CIT-03 (nunca se guarda una cita pasada), Inv-CIT-04 (única por salón, teléfono e inicio) e Inv-CMD-01 (un mismo `mensaje_id` se procesa una sola vez).
- **Endpoints del contract:**
  - Comando Registrar (§ 3.1.1): validaciones en orden, datos completos → teléfono → hora sin ambigüedad (si no, `R-13`) → fecha y hora futuras → duplicada → guardar.
  - Lectura de la hora sin a. m. ni p. m. (§ 3.1.1.1): la tabla de lectura y las reglas de la aclaración pendiente (respuestas aceptadas, 30 minutos, comando nuevo, repetir `R-13`, los 10 s se miden desde la aclaración).
  - Catálogo (§ 3.2): texto de `R-13` con la variable `{hora}`; `R-01`, `R-04`, `R-05` después de aclarar.
  - `ResultadoComando` (§ 6.1): `pendiente_aclaracion`.
  - Frontera E, § 10.1 y § 10.2, para comprobar los criterios.
- **Eventos:** `CitaRegistrada` (events.md § 2.1) cuando la aclaración termina en cita guardada; `causado_por` es el mensaje de la aclaración. La pregunta y el descarte no son eventos de dominio: la cita no existe (integration-flows, fila "Hora 7, 8 o 9").
- **Controles de security:** security-design § 6.2 (texto truncado a 4.096 caracteres; errores sin detalles internos; aislamiento entre salones; idempotencia por mensaje) · § 6.3 (minimización: los datos personales solo se guardan mientras hacen falta) · § 2.3 (aislamiento entre salones).
- **Observabilidad requerida:** observability-design § 1.2 (el Procesador registra el comando interpretado o rechazado y la respuesta enviada, sin datos personales) · `LatenciaRespuestaDueña` y `RespuestaDueñaLenta` medidas por mensaje: la de la confirmación se mide desde la respuesta de aclaración (api-contract § 3.1.1.1) · D12-1 (SLO de guardado < 10 s) · D12-4 (`correlacion_id` = `mensaje_id`) · D12-6 (el canal emulado se mide igual que el real).
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros. No se toca `infra/`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
  - En las pruebas, los datos y el reloj se inyectan en memoria.
  - Un registro JSON por petición. Métricas por EMF en `METRICAS_ESPACIO`, sin dimensiones; solo cinco métricas tienen alarma.
  - Cada invocación dura como máximo 10 s.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`, así que se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`.

### 1.2 Lo que ya existe (de H1 a H3) y se reutiliza

| Pieza | Estado al empezar H4 |
|---|---|
| `src/interprete/fecha-hora.mjs` | `leerHora` devuelve `{ambigua: h}` para 7, 8 y 9 (también `8:30` y `8h`, decisión de H2), **sin los minutos**. `armarInicio`, `diaTexto`, `horaTexto` ya existen |
| `src/interprete/registrar.mjs` | Devuelve `{ok:false, motivo:'hora_ambigua', hora}` **sin los demás datos** |
| `src/interprete/comando.mjs` | `detectarComando` → `'registrar'` \| `'vista'` \| `null` |
| `src/procesador/procesador.mjs` | `registrar()` trata `hora_ambigua` como un rechazo más: `RegistroRechazado` + `R-06` |
| `src/procesador/respuestas.mjs` | `respuestaDeRechazo('hora_ambigua')` → `R-06` (provisional, OQ-H3-6) |
| `src/datos/claves.mjs`, `repositorio.mjs` | Tabla única con `get`/`put`/`query`; claves `SALON#<id>` para salón y citas |
| `test/h2-registrar.test.mjs`, `test/h3-*.test.mjs` | Casos con hora `8` que esperan `R-06`. H4 los cambia |

### 1.3 Lo que NO entra en H4

- Conocer el horario de cada salón para no preguntar (api-contract § 3.1.1.1: se pregunta en todos los salones).
- Cambiar la lectura de 1 a 6 y de 10 y 11 (`[ASUNCIÓN SIN EVIDENCIA]`; solo se prueba).
- Avisar a la dueña cuando la aclaración vence: se descarta en silencio, como dice el contrato.
- Aclaraciones para Cancelar o Vista: el contrato solo la define para Registrar.
- Un evento de dominio para la pregunta o el descarte (OQ-H4-5).

---

## 2. Subtasks (vertical slice)

Capas que cubre: datos, intérprete, Procesador, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.1 Database

#### S-DB-1 · Ítem de aclaración pendiente por salón

```yaml
id: S-DB-1
title: Clave y operaciones leerAclaracion, guardarAclaracion y cerrarAclaracion en el puerto Repositorio
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.1.1 aclaración pendiente (conserva los datos ya validados; se descarta a los 30 min o con otro comando)
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (puerto Repositorio), ADR-007 (sin datos personales en claves), ADR-006 (salón del remitente)
  - artifact_id: external:security
    type: docs
    description: § 6.3 minimización y borrado
produce:
  - artifact_id: repo-aclaracion
    type: code
    description: repo.leerAclaracion(salon_id) → {ok, valor: aclaracion|null}; repo.guardarAclaracion(aclaracion) → {ok}; repo.cerrarAclaracion(salon_id, motivo) → {ok}
estimated_minutes: 30
risk: medium
```

- **Clave** (en `claves.mjs`): `aclaracion: (salonId) => ({ pk: 'SALON#<salon_id>', sk: 'ACLARACION' })`. Una sola por salón, porque cada salón tiene un solo número de dueña (PRD § 6) y la cola ordena sus mensajes (ADR-009). No interfiere con `listarCitas`, que lee el prefijo `CITA#`.
- **Atributos** del ítem pendiente: `salon_id`, `estado: 'pendiente'`, `nombre_clienta`, `telefono` (ya normalizado), `servicio`, `fecha` (`aaaa-mm-dd`), `hora_ambigua` (7, 8 o 9), `minutos`, `mensaje_origen` (el `mensaje_id` del registro), `creada_en` y `vence_en` (`creada_en` + 30 min, ISO `-05:00`).
- **Acciones:**
  1. `guardarAclaracion`: `put` sin condición. Una aclaración nueva reemplaza a la anterior.
  2. `leerAclaracion`: `get`. Devuelve el ítem solo si `estado = 'pendiente'`; si no, `null`. El vencimiento lo decide el Procesador con su reloj inyectado, no el repositorio.
  3. `cerrarAclaracion(salon_id, motivo)`: `put` del mismo ítem con `estado: 'cerrada'`, `motivo` (`resuelta` | `otro_comando` | `vencida`), `cerrada_en`, y **sin** nombre, teléfono, servicio, fecha ni hora. Se usa `put` y no `DeleteItem` porque el rol de la función no borra ítems (plan-H2, S-DB-1).
  4. Errores del almacén → `error_almacen`, como el resto del repositorio.
  5. Agregar a la batería de contrato del puerto: guardar y leer; guardar una segunda reemplaza a la primera; cerrar deja `null` al leer y el ítem sin datos personales; la aclaración de otro salón no se ve.
- **DoD:** la batería de contrato pasa con el repositorio en memoria; ni teléfono ni nombre en `pk`/`sk`; el ítem cerrado no tiene `nombre_clienta`, `telefono` ni `servicio`.

### 2.2 Backend

#### S-BE-1 · Intérprete: la hora ambigua conserva los minutos y los datos ya leídos

```yaml
id: S-BE-1
title: leerHora devuelve {ambigua, mm}; interpretarRegistrar devuelve los datos validados junto con hora_ambigua
layer: backend
files:
  create: []
  modify: [src/interprete/fecha-hora.mjs, src/interprete/registrar.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.1.1 tabla de lectura (7, 8, 9 no se suponen) y "conserva los datos ya validados (datos completos, teléfono)"; § 3.1.1 orden de validaciones
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (funciones puras)
  - artifact_id: external:story
    type: docs
    description: H4 AC-1 y Verificación técnica (reglas de lectura)
produce:
  - artifact_id: interprete-hora-ambigua
    type: code
    description: leerHora('8:30') → {ambigua:8, mm:30}; interpretarRegistrar(texto, hoy) → {ok:false, motivo:'hora_ambigua', hora:{h, mm}, datos:{nombre_clienta, telefono, servicio, fecha}}
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. `leerHora`: para 7, 8 y 9 sin a. m. ni p. m. devolver `{ ambigua: hh, mm }` (hoy pierde `mm`). Las demás lecturas no cambian.
  2. `interpretarRegistrar`: el resultado `hora_ambigua` sigue saliendo **después** de datos completos y teléfono (si falta un dato → `R-02`; si el teléfono no sirve → `R-03`, aunque la hora sea ambigua). Ahora trae `hora: { h, mm }` y `datos: { nombre_clienta, telefono, servicio, fecha }`, con el teléfono normalizado y la fecha ya leída.
  3. Nueva función pura `textoHoraAmbigua({ h, mm })` → `'8'` si `mm = 0`, `'8:30'` si no. Es el valor de `{hora}` en `R-13` (AC-1: "¿A las 8 de la mañana…").
- **DoD:**
  - `Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 8` → `hora_ambigua` con `hora {h:8, mm:0}` y los cuatro datos.
  - `8:30` y `8h` conservan `mm` (30 y 0).
  - Falta el servicio con hora `8` → `dato_faltante: 'servicio'` (no pregunta).
  - `3`, `10:30`, `12`, `19:00`, `8 pm` no cambian respecto de H2.

#### S-BE-2 · Intérprete de la respuesta de aclaración

```yaml
id: S-BE-2
title: leerAclaracion(texto, h) reconoce mañana, noche o una hora completa sin ambigüedad
layer: backend
files:
  create: [src/interprete/aclaracion.mjs]
  modify: []
consume:
  - artifact_id: interprete-hora-ambigua
    type: code
    description: forma {h, mm} de la hora pendiente; leerHora
  - artifact_id: external:contract
    type: contract
    description: § 3.1.1.1 respuestas aceptadas sin importar mayúsculas ni tildes
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas)
produce:
  - artifact_id: interprete-aclaracion
    type: code
    description: leerAclaracion(texto, {h, mm}) → {hh, mm, respuesta:'manana'|'noche'|'hora_completa'} | null
estimated_minutes: 30
risk: medium
```

- **Acciones:**
  1. Normalizar: primeros 4.096 caracteres, minúsculas, sin tildes, sin puntos, comas, signos de exclamación ni de pregunta, espacios reducidos y recortados (`A. M.` → `am`, `¡Noche!` → `noche`).
  2. **Mañana:** el texto completo es `manana`, `de la manana`, `am` o `a m` → `hh = h`.
  3. **Noche:** el texto completo es `noche`, `de la noche`, `tarde`, `de la tarde`, `pm` o `p m` → `hh = h + 12`.
  4. **Hora completa:** si no es lo anterior, `leerHora(texto)` sobre el texto original; si devuelve `{hh, mm}` (no ambigua ni `null`), vale esa hora y esos minutos (`8 pm`, `20:00`, `20:30`). Ver OQ-H4-2.
  5. Cualquier otra cosa → `null` (el Procesador repite `R-13`). La comparación es por texto completo, no "contiene": `mañana no puedo` no cuenta (OQ-H4-3).
- **DoD:** cada palabra del contrato con y sin tildes, mayúsculas y puntos; `8 pm` → `20:00`; `20:30` → `20:30`; `9` → `null`; `hola` → `null`; `mañana a las 8` → `null`.

#### S-BE-3 · Procesador: preguntar, resolver y descartar la aclaración

```yaml
id: S-BE-3
title: El Procesador guarda la aclaración y responde R-13; con la respuesta completa el registro; descarta con otro comando o a los 30 minutos
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs, src/procesador/respuestas.mjs]
consume:
  - artifact_id: repo-aclaracion
    type: code
    description: leerAclaracion, guardarAclaracion, cerrarAclaracion
  - artifact_id: interprete-hora-ambigua
    type: code
    description: hora_ambigua con datos; textoHoraAmbigua
  - artifact_id: interprete-aclaracion
    type: code
    description: leerAclaracion
  - artifact_id: external:contract
    type: contract
    description: § 3.2 texto exacto de R-13; § 3.1.1.1 reglas de la aclaración; § 6.1 ResultadoComando pendiente_aclaracion
  - artifact_id: external:story
    type: docs
    description: H4 AC-1 a AC-3 y Verificación técnica
produce:
  - artifact_id: procesador-aclaracion
    type: code
    description: procesar(MensajeEntrante) de la dueña → resultado 'pendiente_aclaracion' con R-13 | 'guardada' con R-01 | 'rechazado:fecha_pasada' | 'rechazado:duplicada' | comando nuevo procesado normalmente
estimated_minutes: 60
risk: high
```

- **Acciones:**
  1. **Catálogo:** en `TEXTOS` agregar `R-13`: `¿A las {hora} de la mañana o de la noche? Responde mañana o noche y guardo la cita.` Quitar `hora_ambigua` de `respuestaDeRechazo` (deja de ser un rechazo).
  2. **Extraer `completarRegistro(mensaje, salon, datos, inicio)`** desde la rama `armado.ok` actual de `registrar()`: `registrarCita` → `guardarCita` → `CitaRegistrada` → `R-01`, o `R-04` / `R-05` / `R-07` como hoy. Lo usan el registro normal y la aclaración, para que las dos rutas respondan igual.
  3. **Pregunta** (en `registrar()`, cuando el intérprete devuelve `hora_ambigua`): `guardarAclaracion` con los datos, `hora_ambigua`, `minutos`, `mensaje_origen`, `creada_en = reloj()` y `vence_en = creada_en + 30 min`. Responder `R-13` con `{hora: textoHoraAmbigua(hora)}`. Resultado `pendiente_aclaracion`. No se guarda la cita ni se publica `RegistrosRechazados`.
  4. **Mensaje de la dueña con aclaración pendiente.** En `procesar()`, después de clasificar a la dueña y antes de `detectarComando`, `leerAclaracion(salon_id)`. Si hay una:
     - **Vencida** (`reloj() > vence_en`): `cerrarAclaracion(…, 'vencida')` y seguir como si no hubiera aclaración (un "noche" tardío responde `R-06`).
     - **Otro comando** (`detectarComando` no es `null`): `cerrarAclaracion(…, 'otro_comando')` y procesar el comando normalmente. Un registro nuevo con hora ambigua abre su propia aclaración.
     - **Respuesta reconocida** (`leerAclaracion` del intérprete no es `null`): `armarInicio(fecha, {hh, mm})` → `completarRegistro`. Después, `cerrarAclaracion(…, 'resuelta')`, también si terminó en `R-04` o `R-05`, porque la aclaración ya se usó.
     - **No reconocida:** repetir `R-13` con la misma hora. Resultado `pendiente_aclaracion`. El plazo de 30 minutos **no** se reinicia (OQ-H4-4).
  5. **Orden de escritura:** la cita se guarda antes de cerrar la aclaración. Si falla el cierre, la cita ya quedó guardada; se registra `ERROR` y se responde `R-01` igual. Si después llegara otro "noche", `guardarCita` responde `duplicada` → `R-05`, así que nunca se guardan dos citas (Inv-CIT-04).
  6. **Errores del almacén:** si falla `leerAclaracion` o `guardarAclaracion`, responder `R-07` y registrar `ERROR` con `FallosGuardado = 1`, igual que un fallo al guardar la cita (H2). La dueña sabe que tiene que repetir el mensaje.
  7. **Idempotencia:** sin cambios. `registrarMensajeProcesado` sigue siendo lo primero; el mismo "noche" entregado dos veces se procesa una sola vez (Inv-CMD-01).
- **DoD:**
  - AC-1, AC-2 y AC-3 pasan por el handler (S-TEST-1).
  - El texto de `R-13` coincide carácter por carácter con el catálogo.
  - Mientras la aclaración está pendiente, `listarCitas` no devuelve ninguna cita nueva.
  - Las suites de H1, H2 y H3 siguen en verde, con los casos de hora `8` actualizados (S-TEST-1).

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén del canal emulado y reloj se inyectan con `crearHandler(deps)`, como en H2 y H3. El reloj inyectado es lo que permite probar los 30 minutos sin esperar.

#### S-TEST-1 · Criterios de aceptación por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1 a AC-3 de punta a punta, más los casos solo automatizados, y actualización de los casos de hora 8 de H2 y H3
layer: tests
files:
  create: [test/h4-aclaracion.test.mjs]
  modify: [test/h2-registrar.test.mjs, test/h3-rechazos.test.mjs]
consume:
  - artifact_id: procesador-aclaracion
    type: code
    description: handler con dependencias en memoria y reloj fijo y avanzable
  - artifact_id: obs-aclaracion
    type: code
    description: líneas de registro de la aclaración
  - artifact_id: external:story
    type: docs
    description: AC-1 a AC-3 y Verificación técnica de H4
produce:
  - artifact_id: suite-h4-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 50
risk: low
```

Todos los casos parten del salón de prueba sembrado. La dueña escribe desde `+573000000001` con `POST /prueba/canal-emulado/mensajes`, y la respuesta se lee con `GET /prueba/canal-emulado/mensajes-enviados`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · el chat pregunta antes de guardar | `Cita: Laura Gómez, 3000000101, tinte, 15/03/2105, 8` → exactamente `¿A las 8 de la mañana o de la noche? Responde mañana o noche y guardo la cita.`, con `codigo: 'R-13'` · ninguna cita guardada · `Vista 15/03/2105` → `R-11` (así lo comprueba también la verificación tras el despliegue, como en H3) |
| AC-2 · la respuesta completa el registro | Tras AC-1, `noche` → `Listo ✅ Cita guardada: Laura Gómez · tinte · <diaTexto> · 8:00 p. m. Le enviaremos los recordatorios.`, con `codigo: 'R-01'` · una sola cita con inicio `2105-03-15T20:00:00-05:00` · un `CitaRegistrada` con `causado_por` = el mensaje "noche" |
| AC-3 · las horas sin duda no se preguntan | `Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 3` → `R-01` con `3:00 p. m.` · ningún `R-13` enviado |
| Mañana | Hora `7` y respuesta `De la Mañana` → `R-01` con `7:00 a. m.` |
| Minutos | Hora `8:30` → `R-13` con `8:30` · `pm` → `R-01` con `8:30 p. m.` |
| Hora completa | Hora `9` y respuesta `21:00` → `R-01` con `9:00 p. m.` |
| Respuesta no reconocida (solo automatizado) | Hora `8` y respuesta `hola` → otra vez `R-13` · después `noche` → `R-01` |
| Comando nuevo descarta (solo automatizado) | Hora `8`, luego `Vista 15/03/2105` → `R-11` · después `noche` → `R-06` · ninguna cita guardada |
| Registro nuevo reemplaza | Hora `8` para Laura, luego `Cita: Ana Ruiz, …, 9` → `R-13` con `9` · `noche` → cita de Ana a las 9:00 p. m.; ninguna de Laura |
| Vence a los 30 minutos (solo automatizado) | Hora `8` con reloj `2026-12-01T10:00:00-05:00`; reloj avanza a `10:30:01` · `noche` → `R-06`, ninguna cita. A `10:29:59` → `R-01` |
| Después de aclarar, fecha pasada | `… 10/01/2020, 8` → `R-13` · `noche` → `R-04` con `vie 10/01` y `8:00 p. m.` |
| Después de aclarar, cita repetida | Cita guardada a las `8:00 pm`; otra igual con hora `8` → `R-13` · `noche` → `R-05` · sigue habiendo una sola cita |
| Orden de validaciones | Hora `8` sin servicio → `R-02`; hora `8` con teléfono `12345` → `R-03`. Ninguno pregunta |
| Idempotencia | El mismo "noche" (mismo `mensaje_id`) entregado dos veces → una sola cita y un solo `R-01` |
| Casos de hora `8` de H2 y H3 | Los casos que esperaban `R-06` para la hora ambigua pasan a esperar `R-13` |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1, H2 y H3.

#### S-TEST-2 · Pruebas unitarias de la lectura de la hora y de la respuesta

```yaml
id: S-TEST-2
title: Tabla de casos de leerHora, interpretarRegistrar con hora ambigua, textoHoraAmbigua y leerAclaracion
layer: tests
files:
  create: [test/interprete-aclaracion.test.mjs]
  modify: [test/interprete-registrar.test.mjs]
consume:
  - artifact_id: interprete-hora-ambigua
    type: code
    description: leerHora, interpretarRegistrar, textoHoraAmbigua
  - artifact_id: interprete-aclaracion
    type: code
    description: leerAclaracion
produce:
  - artifact_id: suite-h4-unitaria
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 30
risk: low
```

- **Casos mínimos:**
  - Tabla completa de § 3.1.1.1: `12` → 12:00 m.; `12:30` → 12:30 p. m.; `1` a `6` → p. m.; `10`, `11`, `10:30` → a. m.; `7`, `8`, `9`, `8:30`, `8h` → ambigua con sus minutos; `0` y `13` a `23` tal cual.
  - `7 am`, `9 pm`, `19:00` nunca son ambiguas.
  - `leerAclaracion`: las 10 formas del contrato, con mayúsculas, tildes y puntos; `de la tarde`; `8 pm`; `20:30`; y los `null` de S-BE-2.

#### S-TEST-3 · Pruebas de seguridad de la aclaración

```yaml
id: S-TEST-3
title: Aclaración sin datos personales en registros, aislada por salón, solo de la dueña y vaciada al cerrarse
layer: tests
files:
  create: [test/h4-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-aclaracion
    type: code
    description: handler con dependencias en memoria y logger capturable
  - artifact_id: controles-aclaracion
    type: code
    description: vaciado del ítem al cerrar y límite de largo
  - artifact_id: external:security
    type: docs
    description: § 6.2 aislamiento entre salones e idempotencia; § 6.3 minimización
produce:
  - artifact_id: suite-h4-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 30
risk: medium
```

| Caso | Prueba |
|---|---|
| Registros sin datos personales | Se capturan todas las líneas del logger y de métricas en AC-1 y AC-2. Ninguna contiene `Laura`, `tinte`, `3000000101` ni `+573000000101`. Sí contienen `salon_id`, `hora_ambigua: 8` y `respuesta: 'noche'` |
| Aislada por salón | Dos salones en memoria. La dueña A deja una aclaración pendiente; la dueña B escribe `noche` → B recibe `R-06` y no se guarda ninguna cita en A ni en B |
| Solo la dueña la resuelve | Con la aclaración de A pendiente, un número de clienta y uno desconocido escriben `noche` → ninguna respuesta, ninguna cita. Después la dueña A escribe `noche` → `R-01` |
| Vaciada al cerrarse | Tras resolver, tras descartar por comando y tras vencer, el ítem `ACLARACION` del salón no tiene `nombre_clienta`, `telefono`, `servicio` ni `fecha` |
| Sin eco del texto | Respuesta `<script>` o emojis durante la aclaración → exactamente `R-13`, sin nada de lo escrito |
| Entrada larga | Una respuesta de 4.096 caracteres durante la aclaración se contesta con `R-13` en menos de 100 ms |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registros de la aclaración y latencia desde la respuesta

```yaml
id: S-OBS-1
title: Líneas AclaracionPedida, AclaracionResuelta, AclaracionRepetida y AclaracionDescartada; latencia de la confirmación medida desde la aclaración
layer: observability
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: procesador-aclaracion
    type: code
    description: ramas de pregunta, respuesta y descarte del Procesador
  - artifact_id: external:observability
    type: docs
    description: § 1.2 registros del Procesador sin datos personales; métricas LatenciaRespuestaDueña y RespuestaDueñaLenta; D12-1; D12-4; D12-6
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md, métricas por EMF sin dimensiones y solo cinco con alarma
produce:
  - artifact_id: obs-aclaracion
    type: code
    description: líneas INFO con correlacion_id, salon_id, hora_ambigua, respuesta y motivo; sin métrica nueva
estimated_minutes: 20
risk: low
```

- **Acciones:**
  1. `AclaracionPedida` `{correlacion_id, salon_id, hora_ambigua, resultado:'pendiente_aclaracion'}` al preguntar.
  2. `AclaracionResuelta` `{correlacion_id, salon_id, respuesta:'manana'|'noche'|'hora_completa', mensaje_origen}` al resolver. `mensaje_origen` une la pregunta con la respuesta en los registros (el `mensaje_id` no es dato personal).
  3. `AclaracionRepetida` `{correlacion_id, salon_id}` cuando la respuesta no se reconoce.
  4. `AclaracionDescartada` `{correlacion_id, salon_id, motivo:'otro_comando'|'vencida'}`.
  5. **Latencia:** `responder()` ya mide desde el `recibido_en` del mensaje que se contesta. Así, la confirmación después de aclarar se mide desde la respuesta "noche", como pide el contrato, y la pregunta `R-13` se mide desde el registro. No hace falta código nuevo; S-TEST-1 lo comprueba.
  6. **Sin métrica nueva:** el panel puede contar aclaraciones con los registros. Una aclaración no es una falla, así que no publica `FallosGuardado` ni `RegistrosRechazados` (OQ-H4-6).
- **DoD:** S-TEST-1 comprueba las cuatro líneas y que la `LatenciaRespuestaDueña` de la confirmación usa el `recibido_en` del mensaje "noche". S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Minimización y límites de la aclaración

```yaml
id: S-SEC-1
title: Aclaración solo del salón del remitente, vaciada al cerrarse, con entrada limitada y respuestas sin eco
layer: security
files:
  create: []
  modify: [src/datos/repositorio.mjs, src/interprete/aclaracion.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: repo-aclaracion
    type: code
    description: cerrarAclaracion
  - artifact_id: interprete-aclaracion
    type: code
    description: leerAclaracion
  - artifact_id: external:security
    type: docs
    description: § 6.2 (texto hasta 4.096 caracteres, aislamiento, errores sin detalle), § 6.3 (minimización y borrado), § 2.4 (sin retroceso catastrófico)
produce:
  - artifact_id: controles-aclaracion
    type: code
    description: aclaración leída solo con el salon_id del remitente; ítem cerrado sin datos personales; entrada truncada; R-13 sin texto de la dueña
estimated_minutes: 15
risk: low
```

- **Acciones:**
  1. La aclaración se lee **solo** con el `salon_id` que sale del número del remitente (ADR-006). Nunca se busca por texto ni por teléfono de la clienta.
  2. `cerrarAclaracion` reescribe el ítem sin `nombre_clienta`, `telefono`, `servicio`, `fecha` ni hora. Los datos personales solo viven en el ítem hasta 30 minutos, o hasta el próximo mensaje de la dueña si vence antes (OQ-H4-1).
  3. `leerAclaracion` del intérprete trabaja sobre los primeros 4.096 caracteres y usa comparación de texto exacta, sin expresiones nuevas con repetición anidada.
  4. `R-13` solo usa `textoHoraAmbigua` (dígitos y `:`). Ninguna respuesta repite lo que escribió la dueña ni incluye códigos internos.
  5. **Para H12:** el borrado de datos de una clienta debe vaciar también un ítem `ACLARACION` pendiente con su teléfono. Se deja anotado en § 5 para que H12 lo incluya.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-DB-1 ──────────────┐
                     ├──▶ S-BE-3 ──┬──▶ S-OBS-1 ──▶ S-TEST-1
S-BE-1 ──▶ S-BE-2 ───┘             │
   │                               ├──▶ S-SEC-1 ──▶ S-TEST-3
   └───────────────────────────────┴──▶ S-TEST-2 (también necesita S-BE-2)
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-DB-1 | — | S-BE-1 |
| S-BE-1 | — | S-DB-1 |
| S-BE-2 | S-BE-1 | S-DB-1 |
| S-BE-3 | S-DB-1, S-BE-1, S-BE-2 | — |
| S-OBS-1 | S-BE-3 | S-SEC-1, S-TEST-2 |
| S-SEC-1 | S-DB-1, S-BE-2, S-BE-3 | S-OBS-1, S-TEST-2 |
| S-TEST-2 | S-BE-1, S-BE-2 | S-OBS-1, S-SEC-1 |
| S-TEST-1 | S-BE-3, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-3, S-SEC-1 | S-TEST-1 |

No hay ciclos. Por riesgo va primero S-BE-3 apenas estén sus insumos: es donde la historia puede guardar una cita a la hora equivocada o dos veces. Total estimado: 285 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · el chat pregunta antes de guardar | S-TEST-1 | Sí, con el canal emulado; "no queda guardada" se ve con `Vista <día>` → `R-11` |
| AC-2 · la respuesta completa el registro | S-TEST-1 | Sí, con un día lejano distinto en cada corrida |
| AC-3 · las horas sin duda no se preguntan | S-TEST-1, S-TEST-2 | Sí |
| VT · reglas de lectura (12, 1–6, 10–11, 7–9) | S-TEST-2 | En parte: AC-1 y AC-3 |
| VT · se descarta a los 30 minutos | S-TEST-1 | No: solo automatizada (depende del reloj) |
| VT · un comando nuevo la descarta | S-TEST-1 | No: solo automatizada |
| VT · un texto que no es mañana ni noche repite `R-13` | S-TEST-1 | No: solo automatizada |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los artefactos de H1 a H3 que se modifican (intérprete, Procesador, repositorio, suites) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba.
2. `node --test` pasa completo, incluidas las suites de H1, H2 y H3.
3. Las respuestas de las rutas cumplen api-contract § 10.
4. Hay un registro JSON por petición.
5. No hay ningún secreto en el código.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H4-1 | Dónde se guarda la aclaración y cómo vence | Un ítem por salón en la tabla (`SALON#<id>` / `ACLARACION`). El vencimiento se revisa con el reloj al llegar el siguiente mensaje de la dueña; al cerrarse, el ítem se vacía | No requiere tareas programadas ni cambiar `infra/` (la tabla no tiene vencimiento automático). **Costo:** si la dueña no vuelve a escribir, el nombre, el teléfono y el servicio quedan en ese ítem hasta su próximo mensaje. Limpiarlo con la tarea periódica de cada minuto es agregar una consulta; se puede hacer después sin cambiar el comportamiento |
| OQ-H4-2 | Respuesta con la hora completa distinta de la preguntada (se preguntó por las 8 y responde `9 pm`) | Vale la hora nueva | El contrato dice "también vale reescribir la hora completa" y no pide que coincida. La confirmación `R-01` repite la hora, así que la dueña ve qué se guardó. Exigir que coincida es una comparación más |
| OQ-H4-3 | Cómo se reconoce "mañana" o "noche" | Por texto completo después de normalizar, no por "contiene" | Evita que `mañana no puedo` o `noche no, mejor mañana` se tomen como respuesta. **Costo:** `noche porfa` repite `R-13`. Aceptar palabras de cortesía es ampliar la lista |
| OQ-H4-4 | ¿Una respuesta no reconocida reinicia los 30 minutos? | No: el plazo cuenta desde la pregunta original | Es la lectura literal del contrato ("pasan 30 minutos") y evita una aclaración que no vence nunca. Cambiarlo es actualizar `vence_en` al repetir `R-13` |
| OQ-H4-5 | ¿La pregunta o el descarte son eventos de dominio? | No. Quedan como registros `INFO` | La cita no existe hasta la aclaración (integration-flows) y los eventos del almacén cuelgan de una cita (RF-12). Igual criterio que el rechazo en H3 (OQ-H3-3) |
| OQ-H4-6 | ¿Métrica para las aclaraciones? | Ninguna nueva; solo registros | Las métricas sin alarma nadie las mira (`.build/reglas.md`) y una aclaración no es una falla. El conteo para el panel sale de `AclaracionPedida` |
| OQ-H4-7 | Fecha que ya pasó con hora ambigua (`10/01/2020, 8`) | Primero se pregunta y después se responde `R-04` | Es el orden del contrato (hora sin ambigüedad antes que fecha futura). **Costo:** la dueña responde una pregunta para enterarse de que la fecha ya pasó. Cambiar el orden requiere reabrir Contratos |
| OQ-H4-8 | Borrado de datos de una clienta (H12) con una aclaración pendiente | H4 no lo implementa; queda anotado para H12 | H12 todavía no existe. El ítem vence en 30 minutos y se vacía al cerrarse, así que el riesgo es bajo |
