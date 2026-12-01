# Plan ejecutable · H5 · Solo la dueña da órdenes al chat

**Date:** 2026-12-01
**Story:** docs/stories.md § H5
**Estimación:** 2 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Lo que ya funciona (H1 a H4):** el Procesador clasifica al remitente solo por su número. Cualquier número que no sea la dueña de un salón termina en `sin_efecto` y no recibe nada. AC-1 y AC-2 ya se cumplen por el canal emulado. H5 los deja **fijados con pruebas** para que ninguna historia posterior los rompa.
- **Lo que falta y construye H5:**
  1. **La entrada real de WhatsApp (Frontera A):** `GET /webhook/meta` (verificación de la suscripción) y `POST /webhook/meta` (mensajes entrantes). Antes de leer el contenido, verifica la firma `X-Hub-Signature-256`. Sin firma o con una firma falsa responde 401, no encola nada y no responde a nadie (AC-3). H2 la dejó para esta historia (OQ-H2-2).
  2. **Distinguir clienta de número desconocido** (api-contract § 3). Las dos siguen sin recibir respuesta. A la clienta que escribe una orden se le registra `RespuestaNoEntendida`, sin cambiar ninguna cita (Inv-CIT-06). Para eso se guarda un **Contacto de clienta** por teléfono seudonimizado al registrar cada cita.
  3. **Registro de seguridad** de las órdenes que llegan de un número que no es la dueña, con seudónimo y tipo de comando (security-design § 7).
- **AC-3 en dos partes:** un mensaje **sin firma** se comprueba en el ambiente desplegado (401, y después `Vista <día>` responde que no hay citas). Un mensaje con **firma falsa o mal hecha** se cubre solo con pruebas automatizadas, porque firmar requiere el secreto de Meta y la comprobación no lo tiene. Las pruebas firman con un secreto de prueba inyectado.
- **Un cambio de datos:** el ítem Contacto de clienta `CONTACTO#<seudónimo>` / `CONTACTO`, sin nombre ni teléfono.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-01, criterios 1.4 (solo la dueña registra, cancela y pide la vista) y 1.9 (un número no registrado no recibe respuesta) · § 6 Seguridad (un solo número por salón).
- **RFC:** § 1.2 RF-03 · § 2.1.2 (el Receptor verifica, descarta duplicados y encola; no interpreta).
- **ADRs aplicables:**
  - ADR-006 · la identidad es el número remitente; el `salon_id` sale del remitente y nunca del texto. Sin códigos ni contraseñas.
  - ADR-007 · los registros no llevan nombre, teléfono, servicio ni texto; los teléfonos van como seudónimo HMAC. El cuerpo del webhook no se registra.
  - ADR-009 · cola agrupada por remitente e idempotencia por `mensaje_id` de Meta: una reentrega de Meta no duplica.
  - ADR-002 · el envío sale por el puerto `CanalWhatsApp`. H5 no construye el adaptador de Meta: en el ambiente de prueba las respuestas a mensajes firmados salen por el canal emulado.
  - ADR-005 · el Contacto de clienta se lee y se escribe por el puerto `Repositorio`.
- **Entidades del UL (domain-model):** Salón (`numero_duena`), Contacto de clienta (§ 3.5, D9-3: uno por teléfono, compartido entre salones y sin nombre), Cita. Invariante Inv-CIT-06 (una respuesta no entendida no cambia la cita). Regla RB-13 (datos personales fuera de los registros).
- **Endpoints del contract:**
  - § 2.1 `GET /webhook/meta`: 200 `text/plain` con `hub.challenge`; 403 si `hub.mode` no es `subscribe` o el token no coincide.
  - § 2.2 `POST /webhook/meta`: firma HMAC-SHA256 del cuerpo crudo comparada en tiempo constante; 401 sin encolar si falta o no coincide; 400 si no es JSON o no tiene `entry`; 500 si la cola no acepta; 200 vacío al terminar de encolar. Tipos distintos de `text` → `texto: null`, salvo la reacción 👍.
  - § 3 clasificación del remitente (dueña, clienta, número no registrado) y regla "un número que no es la dueña y escribe un comando no recibe respuesta".
  - § 6.2 `MensajeEntrante`.
  - § 10.1 y § 10.2 (Frontera E) para comprobar AC-1, AC-2 y la parte de AC-3 sin firma.
- **Eventos:** `RespuestaNoEntendida` (events.md, tabla de eventos de Recordatorios y respuestas) se nombra en la Verificación técnica de la historia. Ver OQ-H5-4 sobre cómo se registra en H5.
- **Controles de security:** § 2.1 (STRIDE del Receptor: firma sobre bytes crudos, sin cuerpo en registros, errores sin detalle) · § 4.1 (autenticación de Meta por HMAC; de la dueña y la clienta por el `from` del mensaje firmado) · § 4.2 (matriz: Registrar, Cancelar y Vista solo para la dueña de su salón; los demás sin respuesta) · § 5 (secreto de la aplicación y token de verificación con caché de 5 minutos como máximo) · § 6.1 (solo las rutas `GET` y `POST` del webhook en producción) · § 6.2 (firma antes de interpretar, esquema del cuerpo validado, texto truncado a 4.096 caracteres, errores sin detalle) · § 7 (`firma_invalida` con IP y sin cuerpo; verificación de suscripción fallida; comando de un remitente que no es dueña con seudónimo y tipo de comando).
- **Observabilidad requerida:** observability-design § 1.2 (Receptor: mensaje aceptado y encolado, duplicado descartado, `firma_invalida` en `WARN` sin cuerpo y solo con IP, verificación de suscripción; Procesador: clasificación del remitente) · D12-4 (`correlacion_id` = `mensaje_id`) · campo `componente: receptor`.
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros. No se toca `infra/`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`. Datos, reloj y lector de secretos inyectados.
  - Cada secreto del producto llega como `SECRETO_<NOMBRE>` con el ARN, no con el valor. Se lee al usarlo. Si está vacío, la petición que lo necesita responde con un error claro y la función no se cae. Secretos de este ambiente (docs/ambiente-base.md): `secreto-app-meta` → `SECRETO_SECRETO_APP_META`, `token-verificacion` → `SECRETO_TOKEN_VERIFICACION`.
  - Un registro JSON por petición. Solo cinco métricas tienen alarma.
- **Testing:** no hay `.design/drivers.yaml`. Se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`.

### 1.2 Lo que ya existe (de H1 a H4) y se reutiliza

| Pieza | Estado al empezar H5 |
|---|---|
| `src/procesador/procesador.mjs` | `buscarSalonPorNumero` → sin salón: registra `remitente_clasificado` con `remitente: 'no_duena'` y devuelve `sin_efecto`. No distingue clienta de desconocido |
| `src/arranque.mjs` | Enrutador con solo las tres rutas `/prueba/canal-emulado/…`. La cola en proceso se crea dentro de `configuracion()` del canal emulado |
| `src/cola/cola-en-proceso.mjs` | Puerto `ColaEntrantes` en proceso (OQ-H1-2): grupo = seudónimo, deduplicación = `mensaje_id` |
| `src/prueba/secreto-aws.mjs` | `leerSecretoAws(arn)` con import dinámico del SDK; en pruebas se inyecta `leerSecreto` |
| `src/comun/seudonimo.mjs`, `telefono.mjs`, `http.mjs`, `log.mjs`, `hora.mjs` | Seudónimo HMAC (SHA-256 si falta la clave), `esTelefono`, `json`/`error`, logger, `ahoraColombia` |
| `src/interprete/comando.mjs` | `detectarComando` → `'registrar'` \| `'vista'` \| `null`. Cancelar llega en H6 |
| `test/apoyo/eventos-api.mjs` | Arma eventos de API Gateway 2.0 para las pruebas |

### 1.3 Lo que NO entra en H5

- El adaptador de envío por Meta (ADR-002). En producción el handler sigue sin arrancar hasta que exista (decisión de H1, VT-PROD-6).
- Pasar la cola en proceso a la cola SQS real (`COLA_URL`). Ver OQ-H5-2.
- Estados de entrega (`statuses`): el webhook los acepta y los descarta con un registro. Los procesa la historia de recordatorios (H8).
- Límite de 30 mensajes en 10 minutos por remitente que no es dueña (security-design § 6.2, `remitente_limitado`). Ver OQ-H5-6.
- Varios números por salón (fuera de alcance según la historia y PRD § 6).
- El comando Cancelar (H6). AC-2 funciona igual: un número que no es la dueña no recibe respuesta, escriba lo que escriba.

---

## 2. Subtasks (vertical slice)

Capas que cubre: datos, Receptor (webhook), Procesador, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.1 Database

#### S-DB-1 · Contacto de clienta por seudónimo

```yaml
id: S-DB-1
title: Clave y operaciones asegurarContactoClienta y buscarContactoClienta en el puerto Repositorio
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.5 Contacto de clienta (uno por teléfono, compartido entre salones, sin nombre) y D9-3
  - artifact_id: external:contract
    type: contract
    description: § 3 una clienta es un número con al menos una cita o un Contacto de clienta; § 4.2 puerto Repositorio
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (puerto Repositorio), ADR-007 (sin teléfono en claves ni registros)
produce:
  - artifact_id: repo-contacto
    type: code
    description: repo.asegurarContactoClienta(telefono_seudonimo) → {ok, valor:'creado'|'existente'}; repo.buscarContactoClienta(telefono_seudonimo) → {ok, valor: contacto|null}
estimated_minutes: 25
risk: low
```

- **Clave** (en `claves.mjs`): `contacto: (seudonimo) => ({ pk: 'CONTACTO#<seudonimo>', sk: 'CONTACTO' })`. Por seudónimo y no por teléfono, igual que la clave de la cita.
- **Atributos:** `telefono_seudonimo`, `condicion: 'activa'`, `creado_en`. **Sin** teléfono en claro ni nombre: H5 solo necesita saber si el número es de una clienta. La historia de la baja (H10) agrega lo que necesite (OQ-H5-3).
- **Acciones:**
  1. `asegurarContactoClienta`: `put` con `siNoExiste`. Si ya existe, no lo toca: así una baja futura nunca se sobrescribe con `activa`.
  2. `buscarContactoClienta`: `get` y `sinClaves`.
  3. Errores del almacén → `error_almacen`, como el resto del repositorio.
  4. Batería de contrato del puerto: crear y leer; crear dos veces deja uno solo y devuelve `existente`; un ítem con `condicion: 'dada_de_baja'` no cambia al asegurar; un seudónimo desconocido devuelve `null`.
- **DoD:** la batería pasa con el repositorio en memoria; ni el teléfono ni el nombre aparecen en `pk`, `sk` ni en los atributos.

### 2.2 Backend

#### S-BE-1 · Verificación de la firma y del token, y lectura de secretos del producto

```yaml
id: S-BE-1
title: verificarFirma y verificarToken en tiempo constante; leerSecretoProducto con caché de 5 minutos
layer: backend
files:
  create: [src/webhook/firma.mjs, src/comun/secretos.mjs]
  modify: []
consume:
  - artifact_id: external:contract
    type: contract
    description: § 2.1 hub.verify_token; § 2.2 X-Hub-Signature-256 = sha256=<hex> del cuerpo crudo, comparada en tiempo constante
  - artifact_id: external:security
    type: docs
    description: § 2.1 firma sobre bytes crudos antes de interpretar; § 5 secreto de la aplicación y token de verificación, caché de 5 minutos como máximo
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md, secretos en SECRETO_<NOMBRE> con el ARN; secreto vacío = error claro sin caerse
produce:
  - artifact_id: firma-webhook
    type: code
    description: verificarFirma(cuerpoCrudo:Buffer, encabezado, secreto) → boolean; verificarToken(recibido, esperado) → boolean
  - artifact_id: lector-secretos
    type: code
    description: crearLectorSecretos({env, leerSecreto, reloj}).leer('secreto-app-meta') → {ok, valor} | {ok:false, error:{codigo:'secreto_no_disponible'}}
estimated_minutes: 35
risk: high
```

- **Acciones:**
  1. `verificarFirma`: el encabezado debe cumplir `^sha256=[0-9a-f]{64}$` (sin distinguir mayúsculas); si no, `false` sin calcular nada. Calcula `HMAC-SHA256(secreto, cuerpoCrudo)` con `node:crypto` y compara los 32 bytes con `timingSafeEqual`. Secreto vacío o ausente → `false`.
  2. `verificarToken`: `timingSafeEqual` sobre los SHA-256 de los dos valores, como `verificarClave` de H1. Esperado vacío → `false`.
  3. `crearLectorSecretos`: nombre → variable `SECRETO_<NOMBRE>` (mayúsculas, `-` → `_`). Sin variable, valor vacío o error al leer → `secreto_no_disponible`, sin lanzar excepciones. Un valor leído se guarda en caché 5 minutos con el reloj inyectado. Un fallo no se guarda: la petición siguiente vuelve a intentar.
  4. En Lambda el lector usa `leerSecretoAws` (ya existe); en pruebas se inyecta un `leerSecreto` en memoria.
- **DoD:** una firma correcta de un cuerpo da `true`; el mismo cuerpo con un byte cambiado, otro secreto, el prefijo `sha1=`, hex de 63 caracteres, encabezado vacío o ausente dan `false`; un secreto vacío da `secreto_no_disponible`; dentro de los 5 minutos no se vuelve a leer.

#### S-BE-2 · Traducción del cuerpo de Meta a MensajeEntrante

```yaml
id: S-BE-2
title: leerCuerpoMeta valida el esquema y arma un MensajeEntrante por mensaje
layer: backend
files:
  create: [src/webhook/meta.mjs]
  modify: []
consume:
  - artifact_id: external:contract
    type: contract
    description: § 2.2 forma del cuerpo de Meta, tipos distintos de text, reacción 👍; § 6.2 MensajeEntrante
  - artifact_id: external:security
    type: docs
    description: § 6.2 esquema validado y texto truncado a 4.096 caracteres
produce:
  - artifact_id: traduccion-meta
    type: code
    description: leerCuerpoMeta(json, ahora) → {ok:true, mensajes:[MensajeEntrante], estados_descartados:n, invalidos:n} | {ok:false, motivo:'cuerpo_invalido'}
estimated_minutes: 30
risk: medium
```

- **Acciones:**
  1. Sin `entry` como lista → `cuerpo_invalido` (400 en la ruta).
  2. Recorre `entry[].changes[].value.messages[]`. Por cada uno: `mensaje_id = id`; `telefono_remitente = '+' + from`; `recibido_en = ahoraColombia(ahora)` (OQ-H5-5); `responde_a = context.id ?? null`; `version: 1`.
  3. **Texto:** `type: 'text'` → `text.body` truncado a 4.096 caracteres; `type: 'reaction'` con emoji 👍 → `'👍'`; cualquier otro → `null`.
  4. Un mensaje sin `id` de texto o con un `from` que no da un teléfono válido (`esTelefono`) se cuenta en `invalidos` y no se encola. Un número que no es colombiano no puede ser dueña ni clienta (OQ-H5-7).
  5. `statuses[]` solo se cuentan en `estados_descartados` (H8 los procesa).
- **DoD:** el ejemplo de § 2.2 da un mensaje con los campos de § 6.2; un audio da `texto: null`; una reacción 👍 da `'👍'`; un texto de 5.000 caracteres se trunca a 4.096; `{}` y `{"entry":"x"}` dan `cuerpo_invalido`.

#### S-BE-3 · Rutas GET y POST /webhook/meta

```yaml
id: S-BE-3
title: Receptor del webhook en el enrutador, independiente del modo del canal emulado
layer: backend
files:
  create: [src/rutas/webhook-meta.mjs]
  modify: [src/arranque.mjs]
consume:
  - artifact_id: firma-webhook
    type: code
    description: verificarFirma, verificarToken
  - artifact_id: lector-secretos
    type: code
    description: lectura de secreto-app-meta y token-verificacion
  - artifact_id: traduccion-meta
    type: code
    description: leerCuerpoMeta
  - artifact_id: external:contract
    type: contract
    description: § 2.1 y § 2.2 códigos de respuesta y orden del tratamiento
produce:
  - artifact_id: receptor-webhook
    type: code
    description: GET /webhook/meta → 200 text/plain | 403; POST /webhook/meta → 200 vacío | 401 | 400 | 500
estimated_minutes: 50
risk: high
```

- **Acciones:**
  1. **Enrutador:** agregar `GET /webhook/meta` y `POST /webhook/meta` en un mapa aparte. Estas rutas **no dependen del modo del canal emulado**: existen también en producción y no piden `X-Clave-Prueba`. Separar la creación de la cola de `configuracion()`: las dos fronteras usan la misma cola en proceso y el mismo Procesador. La clave del seudónimo sigue saliendo de la configuración vigente, como en H2.
  2. **POST, en este orden:**
     1. Cuerpo crudo: `Buffer.from(body, isBase64Encoded ? 'base64' : 'utf8')`.
     2. Encabezado `x-hub-signature-256` ausente o con forma incorrecta → **401** `firma_invalida`, sin leer el secreto ni el JSON. Así el ambiente de prueba responde 401 aunque `secreto-app-meta` siga vacío.
     3. Leer `secreto-app-meta`. Si no está disponible → **500** `firma_no_verificable`, registro `ERROR`, nada encolado (OQ-H5-1). Meta reintenta y entra en cuanto se cargue el secreto.
     4. `verificarFirma` falla → **401** `firma_invalida`.
     5. `JSON.parse` falla o `leerCuerpoMeta` da `cuerpo_invalido` → **400** `cuerpo_invalido`.
     6. Encolar cada mensaje con `cola.encolar`. Si alguno falla → **500** `cola_no_disponible` (Meta reintenta; la idempotencia por `mensaje_id` evita duplicar).
     7. **200** con cuerpo vacío.
  3. **GET:** `hub.mode === 'subscribe'` y `verificarToken(hub.verify_token, token-verificacion)` → **200** `Content-Type: text/plain` con `hub.challenge` tal cual. Cualquier otra cosa, incluido un token sin configurar → **403** `verificacion_rechazada`. Aquí manda el contrato (`text/plain`) sobre la regla general de JSON.
  4. Los errores usan `error(status, codigo, detalle)` de `src/comun/http.mjs` con un `detalle` fijo y sin datos internos.
- **DoD:** AC-3 pasa por el handler (S-TEST-2); el handler responde a las rutas del webhook con `ENTORNO=produccion` y un canal inyectado; las suites de H1 a H4 siguen en verde.

#### S-BE-4 · Procesador: clienta o número desconocido, siempre sin respuesta

```yaml
id: S-BE-4
title: Clasificar clienta vs desconocido, registrar la orden de una no-dueña sin efecto y crear el Contacto al guardar una cita
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: repo-contacto
    type: code
    description: asegurarContactoClienta, buscarContactoClienta
  - artifact_id: external:contract
    type: contract
    description: § 3 tabla de clasificación y regla de comandos de una no-dueña
  - artifact_id: external:domain
    type: docs
    description: Inv-CIT-06 (una respuesta no entendida no cambia la cita)
  - artifact_id: external:story
    type: docs
    description: H5 AC-1, AC-2 y Verificación técnica
produce:
  - artifact_id: procesador-remitentes
    type: code
    description: procesar(MensajeEntrante) de una no-dueña → {clasificacion:'clienta'|'desconocido', resultado:'sin_efecto'} sin enviar nada
estimated_minutes: 30
risk: medium
```

- **Acciones:**
  1. En `completarRegistro`, después de un `guardarCita` con `'ok'`, llamar `asegurarContactoClienta(telefono_seudonimo)`. Si falla, se registra `ERROR` con `FallosGuardado = 1` y la dueña recibe `R-01` igual: la cita ya está guardada (mismo criterio que el evento en OQ-H2-7).
  2. En `procesar()`, cuando no hay salón: `buscarContactoClienta(seudonimo(telefono_remitente))`. Con contacto → `clienta`; sin contacto → `desconocido`. Si la búsqueda falla se trata como `desconocido`: el resultado visible es el mismo (sin respuesta) y no tiene sentido hacer que la cola reintente.
  3. `detectarComando(texto)`. Si hay comando, o si la remitente es clienta, se registra según S-OBS-1. Nunca se llama a `canal.enviarTexto`, nunca se lee ni se escribe una cita y no se llama a `repo.leerAclaracion`.
  4. El orden sigue siendo: idempotencia → clasificación. Un mensaje repetido de una no-dueña tampoco hace nada.
- **DoD:** AC-1 y AC-2 pasan (S-TEST-1); con un canal espía, ninguna llamada a `enviarTexto` para remitentes que no son la dueña; las suites de H2 a H4 siguen en verde.

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén emulado, reloj y `leerSecreto` se inyectan con `crearHandler(deps)`, como en H1 a H4.

#### S-TEST-1 · AC-1 y AC-2 por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1 y AC-2 de punta a punta con el canal emulado
layer: tests
files:
  create: [test/h5-solo-duena.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-remitentes
    type: code
    description: handler con dependencias en memoria
  - artifact_id: obs-remitentes
    type: code
    description: líneas de registro de la clasificación
  - artifact_id: external:story
    type: docs
    description: AC-1 y AC-2 de H5
produce:
  - artifact_id: suite-h5-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 30
risk: low
```

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · número desconocido | `+573000000901` envía `Cita: Laura Gómez, 3001234567, tinte, 15/03/2105, 3:00 pm` y después `Vista` → `mensajes-enviados` de `+573000000901` vacío · la dueña pide `Vista 15/03/2105` → `R-11` (no se guardó nada) · registros con `remitente: 'desconocido'` |
| AC-2 · clienta que escribe una orden | La dueña registra `Cita: Ana Ruiz, 3000000110, corte, 16/03/2105, 3:00 pm` → `R-01` · desde `+573000000110` se envía `Cancelar: Ana Ruiz, 16/03/2105, 3:00 pm` → `mensajes-enviados` de `+573000000110` sin nada después del POST · la dueña reenvía la misma cita → `Esa cita ya estaba guardada para <día> a las 3:00 p. m. No hice cambios.` (`R-05`) · registros con `remitente: 'clienta'` y `RespuestaNoEntendida` |
| Clienta que pide la vista | `+573000000110` envía `Vista 16/03/2105` → nada · la cita sigue `guardada` |
| Clienta que intenta registrar | `+573000000110` envía `Cita: Otra, 3000000111, tinte, 17/03/2105, 3:00 pm` → nada · `listarCitas` del salón sin cita el 17/03 |
| Desconocido sin comando | `+573000000902` envía `hola` y un audio (`texto: null`) → nada |
| Mensaje repetido | El mismo `mensaje_id` de una clienta dos veces → un solo registro de clasificación y `mensaje_repetido` |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H4.

#### S-TEST-2 · AC-3 en el webhook (firma) y verificación de suscripción

```yaml
id: S-TEST-2
title: Mensajes sin firma, con firma falsa o mal hecha no tienen efecto; firma válida sí entra
layer: tests
files:
  create: [test/h5-webhook.test.mjs, test/apoyo/firma-meta.mjs]
  modify: []
consume:
  - artifact_id: receptor-webhook
    type: code
    description: handler con leerSecreto en memoria que devuelve un secreto de prueba
  - artifact_id: obs-receptor
    type: code
    description: líneas firma_invalida y mensaje_encolado
  - artifact_id: external:story
    type: docs
    description: AC-3 de H5 y su Verificación técnica
produce:
  - artifact_id: suite-h5-webhook
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 50
risk: medium
```

`test/apoyo/firma-meta.mjs` arma un cuerpo de Meta (forma de § 2.2) y su firma con un secreto **generado en la prueba** (`randomBytes`), nunca escrito en el código. El entorno de la prueba trae `SECRETO_SECRETO_APP_META` y `SECRETO_TOKEN_VERIFICACION` con ARN falsos que el `leerSecreto` inyectado resuelve.

| Caso | Prueba |
|---|---|
| AC-3 · sin firma (también tras el despliegue) | `POST /webhook/meta` desde `573000000001` (la dueña) con `Cita: Laura Gómez, 3000000120, tinte, 18/03/2105, 3:00 pm` sin encabezado → 401 `firma_invalida` · `listarCitas` vacío · ningún envío en el almacén emulado · el Procesador no se llamó |
| AC-3 · firma falsa (solo automatizado) | Mismo cuerpo firmado con **otro** secreto → 401 · nada guardado ni enviado |
| AC-3 · firma mal hecha (solo automatizado) | `sha256=` + 63 hex; `sha256=` + hex no hexadecimal; prefijo `sha1=`; encabezado vacío → 401 en todos |
| AC-3 · cuerpo alterado (solo automatizado) | Firma válida de un cuerpo y se envía el cuerpo con la hora cambiada → 401 |
| Firma válida entra | Mismo cuerpo firmado con el secreto correcto → 200 cuerpo vacío · la dueña recibe `R-01` por el canal emulado · una cita guardada |
| Cuerpo en base64 | El mismo cuerpo con `isBase64Encoded: true` y firma de los bytes → 200 |
| Reentrega de Meta | El mismo cuerpo firmado dos veces → una sola cita y un solo `R-01` |
| Secreto sin cargar | `leerSecreto` devuelve `''` · con firma → 500 `firma_no_verificable` y nada encolado · sin firma → 401 (no lee el secreto) |
| Cuerpo inválido | Firma válida de `no es json` → 400 `cuerpo_invalido`; de `{}` → 400 |
| Estados de entrega | Firma válida de un cuerpo con solo `statuses` → 200 y nada procesado |
| GET suscripción | Token correcto → 200 `text/plain` con el `hub.challenge`; token incorrecto, `hub.mode=unsubscribe` o token sin configurar → 403 |
| Producción | Con `ENTORNO=produccion` y canal inyectado, `POST /webhook/meta` sin firma → 401 (la ruta existe) y `POST /prueba/canal-emulado/mensajes` → 404 |

- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad de H5

```yaml
id: S-TEST-3
title: Sin cuerpo ni teléfonos en registros, errores sin detalle, comparación en tiempo constante y matriz de permisos
layer: tests
files:
  create: [test/h5-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: receptor-webhook
    type: code
    description: handler con logger capturable
  - artifact_id: procesador-remitentes
    type: code
    description: clasificación de no-dueñas
  - artifact_id: controles-h5
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 2.1, § 4.2 matriz de permisos, § 6.2, § 7
produce:
  - artifact_id: suite-h5-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 35
risk: medium
```

| Caso | Prueba |
|---|---|
| Sin datos personales en registros | En AC-1, AC-2 y AC-3, ninguna línea capturada contiene `Laura`, `Ana`, `tinte`, `3000000110`, `573000000110`, `573000000901` ni el texto del mensaje. Sí contienen `telefono_seudonimo` cuando la remitente no es la dueña |
| Sin cuerpo en `firma_invalida` | La línea tiene `ip`, `resultado` y `trace_id`; no tiene el cuerpo, el encabezado recibido ni el secreto |
| Errores sin detalle | Los cuerpos 401, 400, 403 y 500 no contienen nombres de archivos, pilas, el secreto ni el valor del encabezado |
| Dueña de otro salón | Con dos salones, la dueña B envía `Vista 16/03/2105` → `R-11` de su salón, sin las citas de A (§ 4.2) |
| Número de la dueña escrito en el texto | Un desconocido envía `Vista +573000000001` → nada (el salón sale del remitente, ADR-006) |
| Comparación en tiempo constante | `verificarFirma` y `verificarToken` usan `timingSafeEqual` (prueba con un espía sobre la función inyectable o revisión por búsqueda en el código: ningún `===` entre firmas) |
| Entrada larga | Un cuerpo firmado con un texto de 10.000 caracteres → 200 y el `MensajeEntrante` lleva 4.096 |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registros del Receptor y de la clasificación

```yaml
id: S-OBS-1
title: Líneas del Receptor (peticion_webhook, firma_invalida, mensaje_encolado, verificacion_suscripcion) y de la clasificación de no-dueñas
layer: observability
files:
  create: []
  modify: [src/rutas/webhook-meta.mjs, src/arranque.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: receptor-webhook
    type: code
    description: ramas del POST y del GET
  - artifact_id: procesador-remitentes
    type: code
    description: rama de no-dueñas
  - artifact_id: external:observability
    type: docs
    description: § 1.2 eventos del Receptor y del Procesador, campo componente, D12-4
  - artifact_id: external:security
    type: docs
    description: § 7 firma_invalida con IP y sin cuerpo; comando de un remitente que no es dueña con seudónimo y tipo de comando
produce:
  - artifact_id: obs-receptor
    type: code
    description: registros del webhook con componente receptor
  - artifact_id: obs-remitentes
    type: code
    description: registros de clasificación clienta/desconocido
estimated_minutes: 25
risk: low
```

- **Acciones:**
  1. Logger hijo `receptor`. Una línea `peticion_webhook` por petición `{metodo, ruta, estado_http, resultado, trace_id, duracion_ms}`, como `peticion_canal_emulado`.
  2. `firma_invalida` en `WARN` `{ip: requestContext.http.sourceIp, trace_id, motivo: 'ausente'|'mal_formada'|'no_coincide'}`, sin cuerpo.
  3. `firma_no_verificable` en `ERROR` cuando falta el secreto. `cuerpo_invalido` en `WARN`.
  4. `mensaje_encolado` `{correlacion_id: mensaje_id}` por mensaje; `estados_descartados` y `mensajes_invalidos` con su conteo si son más de 0.
  5. `verificacion_suscripcion` `{resultado: 'aceptada'|'rechazada', ip}`; la rechazada en `WARN`.
  6. Procesador: `remitente_clasificado` pasa de `no_duena` a `clienta` o `desconocido`, con `telefono_seudonimo`. Si hay comando: `comando_de_no_duena` en `WARN` `{correlacion_id, telefono_seudonimo, remitente, tipo_comando}`. Si es clienta: `RespuestaNoEntendida` en `INFO` `{correlacion_id, telefono_seudonimo, tipo_contenido: 'texto'|'otro'}`.
  7. **Sin métrica nueva:** `firma_invalida` y `comando_de_no_duena` se cuentan con filtros sobre los registros (las alarmas de security-design § 7 se crean cuando se pueda tocar la infraestructura). Ver OQ-H5-8.
- **DoD:** S-TEST-2 comprueba `firma_invalida` y `mensaje_encolado`; S-TEST-1 comprueba `remitente_clasificado` y `comando_de_no_duena`; S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Controles de la entrada y de la autorización por remitente

```yaml
id: S-SEC-1
title: Firma antes de interpretar, falla cerrada sin secreto, errores sin detalle, salon_id solo del remitente
layer: security
files:
  create: []
  modify: [src/rutas/webhook-meta.mjs, src/webhook/firma.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: firma-webhook
    type: code
    description: verificarFirma, verificarToken
  - artifact_id: receptor-webhook
    type: code
    description: orden del tratamiento del POST
  - artifact_id: procesador-remitentes
    type: code
    description: rama de no-dueñas
  - artifact_id: external:security
    type: docs
    description: § 2.1, § 4.1, § 4.2, § 5, § 6.1, § 6.2
produce:
  - artifact_id: controles-h5
    type: code
    description: controles activos de la entrada y la autorización
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. **Firma primero:** ningún `JSON.parse`, ninguna lectura del almacén y ninguna llamada a la cola antes de que la firma sea válida (§ 2.1, § 6.2).
  2. **Falla cerrada:** sin secreto, sin token o con un error al leerlos, nada entra (500 o 403). Nunca se acepta un mensaje sin verificar.
  3. **Sin secretos en el código ni en los registros:** los valores salen solo del lector de secretos; las pruebas los generan al vuelo.
  4. **Errores sin detalle:** `detalle` fijo por código; ninguna respuesta repite el encabezado ni el cuerpo.
  5. **Autorización (§ 4.2):** el `salon_id` sale solo de `buscarSalonPorNumero(telefono_remitente)`. La rama de no-dueñas no tiene acceso a citas, vista ni aclaración. Ninguna respuesta a una no-dueña confirma si su número es clienta (las dos callan igual).
  6. Las rutas del canal emulado conservan su clave y su modo. El webhook no acepta `X-Clave-Prueba` como alternativa a la firma.
- **DoD:** S-TEST-2 y S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ──┐
         ├──▶ S-BE-3 ──┬──▶ S-OBS-1 ──┬──▶ S-TEST-1
S-BE-2 ──┘             │              ├──▶ S-TEST-2
                       │              │
S-DB-1 ──▶ S-BE-4 ─────┴──▶ S-SEC-1 ──┴──▶ S-TEST-3
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-DB-1 | — | S-BE-1, S-BE-2 |
| S-BE-1 | — | S-DB-1, S-BE-2 |
| S-BE-2 | — | S-DB-1, S-BE-1 |
| S-BE-3 | S-BE-1, S-BE-2 | S-BE-4 |
| S-BE-4 | S-DB-1 | S-BE-3 |
| S-OBS-1 | S-BE-3, S-BE-4 | S-SEC-1 |
| S-SEC-1 | S-BE-1, S-BE-3, S-BE-4 | S-OBS-1 |
| S-TEST-1 | S-BE-4, S-OBS-1 | S-TEST-2, S-TEST-3 |
| S-TEST-2 | S-BE-3, S-OBS-1 | S-TEST-1, S-TEST-3 |
| S-TEST-3 | S-BE-3, S-BE-4, S-SEC-1 | S-TEST-1, S-TEST-2 |

No hay ciclos. Por riesgo van primero S-BE-1 y S-BE-3: un error ahí deja entrar mensajes falsos o deja afuera a Meta. Total estimado: 330 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · un número desconocido no recibe respuesta | S-TEST-1 | Sí, con el canal emulado y un número `+5730000009xx` |
| AC-2 · una clienta que escribe una orden no recibe respuesta | S-TEST-1 | Sí, con el canal emulado; "la cita sigue guardada" se ve con `R-05` |
| AC-3 · mensaje **sin firma** | S-TEST-2 | Sí: `POST /webhook/meta` sin `X-Hub-Signature-256` → 401; después la dueña pide `Vista <día>` por el canal emulado → `R-11`, y `mensajes-enviados` del teléfono de la cita queda vacío |
| AC-3 · mensaje con firma **falsa o mal hecha** | S-TEST-2 | **No:** solo pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar. Firmar requiere el secreto de Meta y la comprobación no lo tiene |
| VT · GET /webhook/meta 403 con token incorrecto | S-TEST-2 | No hace falta: es el mismo control; se puede probar desde afuera con cualquier token (403) |
| VT · orden de una clienta registrada como `RespuestaNoEntendida` | S-TEST-1 | No: se ve en los registros, no en el chat |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los artefactos de H1 a H4 que se modifican (enrutador, Procesador, repositorio, cola en proceso, lector de secretos de AWS) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (la parte de AC-3 con firma falsa, solo automatizada).
2. `node --test` pasa completo, incluidas las suites de H1 a H4.
3. Las respuestas cumplen api-contract § 2 (webhook) y § 10 (canal emulado).
4. Hay un registro JSON por petición, también en el webhook.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H5-1 | `secreto-app-meta` vacío (la persona todavía no cargó el valor) | Un POST **sin** firma da 401 sin leer el secreto. Un POST **con** firma da 500 `firma_no_verificable` y no encola | `.build/reglas.md` pide un error claro sin caerse. El 500 hace que Meta reintente y el mensaje entra cuando se cargue el secreto; un 401 lo perdería. El contrato solo define 500 para la cola: es un código nuevo dentro del mismo estado. Cambiarlo a 401 es una línea |
| OQ-H5-2 `[ADAPTACIÓN PLANTILLA]` | Cola del webhook | La misma cola en proceso de H1 (OQ-H1-2): el POST responde 200 después de procesar | La plantilla ya trae una cola SQS ordenada (`COLA_URL`), pero pasar a ella cambia también el canal emulado: las comprobaciones leerían respuestas que todavía no se procesaron. **Costo:** Meta espera hasta que se procesa (dentro del límite de 10 s). Cambiar a SQS es reemplazar solo `cola-en-proceso.mjs` y agregar la entrada de `Records`; conviene hacerlo antes de conectar Meta en producción |
| OQ-H5-3 | Qué guarda el Contacto de clienta | Solo seudónimo, `condicion: 'activa'` y `creado_en`. Se crea al guardar una cita | Es lo mínimo para distinguir clienta de desconocido sin guardar el teléfono otra vez. H10 (baja) puede agregar atributos; como se crea con `siNoExiste`, nunca pisa una baja. **Costo:** citas guardadas antes de H5 no tienen Contacto; en el ambiente de prueba solo hay datos sintéticos |
| OQ-H5-4 | Cómo se registra la orden de una clienta | Línea de registro `RespuestaNoEntendida`, no evento de dominio | El evento de events.md cuelga de una respuesta a un recordatorio (`respuesta_id`, `cita_id`), y eso lo construye H9. Igual criterio que los rechazos de H3 y H4. Para el chat no cambia nada |
| OQ-H5-5 | `recibido_en` de un mensaje de Meta | La hora en que lo recibe el Receptor, no el `timestamp` de Meta | Mide la latencia propia, como el canal emulado (D12-6). Usar el `timestamp` de Meta es cambiar un campo |
| OQ-H5-6 | Límite de 30 mensajes en 10 minutos por no-dueña (§ 6.2) | No entra en H5 | La historia no lo pide y una no-dueña ya no produce respuestas ni escrituras de citas. Se puede agregar en una historia de endurecimiento |
| OQ-H5-7 | Remitente que no es un móvil colombiano | No se encola; se cuenta en `mensajes_invalidos` | No puede ser dueña ni clienta (`Telefono` es `^\+573\d{9}$`), así que el resultado visible es el mismo: sin respuesta |
| OQ-H5-8 | Métricas `firma_invalida` y comandos de no-dueña | Solo registros, sin métrica EMF | Solo cinco métricas tienen alarma y no se puede tocar `infra/`. Las alertas de security-design § 7 (más de 100 firmas inválidas por hora, más de 10 órdenes por día del mismo seudónimo) quedan pendientes de un cambio de infraestructura |
| OQ-H5-9 | "Cancelar:" de una clienta en AC-2 | `detectarComando` todavía no reconoce Cancelar (llega en H6). El registro de AC-2 sale como `RespuestaNoEntendida` con `tipo_comando` vacío | La clienta no recibe respuesta en ningún caso. Cuando H6 agregue Cancelar, el registro `comando_de_no_duena` lo incluye sin cambios aquí |
