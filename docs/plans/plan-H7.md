# Plan ejecutable · H7 · Pedir la vista de confirmadas y sin confirmar

**Date:** 2026-12-01
**Story:** docs/stories.md § H7
**Estimación:** 5 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H6) la vista ya existe en versión mínima.** Se agregó para que la compuerta de H3 pudiera comprobar que una cita rechazada no quedó guardada (`.build/decisiones.md`). Ya hace: palabra clave `vista` / `citas` / `agenda`, mañana por defecto, `R-10` con las dos listas ordenadas por hora, `R-11` sin citas, `R-12` día no entendido, y no muestra `cancelada_duena`. Tiene 3 pruebas en `test/vista.test.mjs`.
- **Qué le falta y construye H7:**
  1. **Lectura solo del día pedido:** hoy lee **todas** las citas del salón y filtra en memoria. H7 agrega `listarCitasDelDia(salon_id, dia)` (api-contract § 4.2) con una consulta por prefijo `CITA#<día>T`. Así la vista no se vuelve más lenta a medida que el salón acumula citas (meta de menos de 10 s).
  2. **Evento `VistaEntregada`** (events.md § 2.1) con el día y la cantidad por lista: es la medición "veces que la dueña pide la vista" (PRD § 7). Hoy no se registra.
  3. **Resultados del contrato:** `vista_enviada`, `sin_citas` y `dia_no_entendido` (domain-model § 3.3). Hoy devuelve `vista` para los dos primeros.
  4. **Error de lectura:** hoy, si el almacén falla, la dueña **no recibe nada** y el mensaje ya quedó marcado como procesado, así que no se reintenta. H7 responde `R-07` ("…Por favor repite el mensaje."), como pide api-contract § 6.4 para `error_almacen` (OQ-H7-2).
  5. **Pruebas de cada criterio** (AC-1 a AC-5), de los puntos solo automatizados (citas confirmadas y canceladas por la clienta) y la prueba obligatoria de aislamiento entre salones para la vista.
- **AC-2 (sin día, la vista es de mañana):** tras el despliegue solo se comprueba que la dueña recibe respuesta, porque la comprobación no sabe qué fecha es mañana el día en que corre. **Que el día nombrado sea el de mañana se cubre con pruebas automatizadas** con reloj fijo, que corren en la compuerta de pruebas antes de desplegar. Incluyen la noche (23:30 en Colombia ya es otro día en UTC) y el cambio de año.
- **Sin cambios en el modelo de datos:** la clave `CITA#<inicio>#<seudónimo>` empieza por la fecha local (`2105-03-16T16:00:00-05:00`), así que un prefijo por día basta. Sin índices nuevos y sin tocar `infra/`.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-03, criterios 3.1 a 3.8 (vista de mañana o de un día; dos listas; canceladas por la clienta y no entendidas en "sin confirmar"; canceladas por la dueña no aparecen; nunca se envía sin pedirla) · § 6 Rendimiento (vista en menos de 10 s, `[ASUNCIÓN SIN EVIDENCIA]`) · § 7 (medir veces que se pide la vista).
- **RFC:** § 1.2 RF-08 · flujo F3 · RF-03 (solo la dueña pide la vista) · § 2.1.4 (zona fija America/Bogota) · tabla de NFR (vista < 10 s medida por evento).
- **ADRs aplicables:**
  - ADR-008 · el intérprete de Vista son reglas deterministas en una función pura (`interpretarVista`), sin IA ni red.
  - ADR-006 · el `salon_id` sale del número del remitente; la consulta nunca sale de ese salón.
  - ADR-005 · la lectura pasa por el puerto `Repositorio` (memoria en pruebas, DynamoDB en Lambda).
  - ADR-007 · registros y eventos sin nombre, teléfono, servicio ni texto: solo `salon_id`, día y cantidades.
  - ADR-009 · un mensaje se procesa una sola vez (`registrarMensajeProcesado`): una reentrega no responde dos veces ni duplica `VistaEntregada`.
- **Entidades del UL (domain-model):** Vista (§ 2, glosario: "nunca se envía sin que la dueña la pida") · Lista de confirmadas y Lista de sin confirmar (la lista "sin confirmar" **no es** el estado `sin_confirmar`, § 2.4) · Estado de la cita (§ 3.2) · Comando de la dueña (§ 3.3) con `TipoComando = vista` y `ResultadoComando` `vista_enviada` | `sin_citas` | `dia_no_entendido` · "la vista no es un agregado: es una consulta de solo lectura" · RB-10 (armado de la vista) · RB-01.
- **Endpoints del contract:**
  - § 3.1.3 Vista: formato `Vista` / `Vista <día>`; sinónimos `vista`, `citas`, `agenda`; mañana por defecto; listas, orden por hora, línea `<hora> · <clienta> · <servicio>`; `R-11` y `R-12`; "Solo como respuesta a este comando. Nunca se envía sola".
  - § 3.1.1 formatos de día (los mismos de Registrar).
  - § 3.2 catálogo: `R-07`, `R-10` (lista vacía → `— ninguna`), `R-11`, `R-12`.
  - § 4.2 puerto `Repositorio`: `listarCitasDelDia(salon_id, dia)` → `Cita[]`; `agregarEvento`.
  - § 6.4 `error_almacen` → `R-07`.
  - Frontera E § 10.1 y § 10.2 para comprobar AC-1 a AC-5 tras el despliegue.
- **Eventos (events.md § 2.1):** `VistaEntregada` · origen Procesador (comando vista) · datos `dia`, `cantidad_confirmadas`, `cantidad_sin_confirmar` · clave `VistaEntregada:<mensaje_id>`.
- **Integration-flows FI-3:** día = mañana o el indicado → `listarCitasDelDia` → armar listas (RB-10) → `R-10` o `R-11` → `agregarEvento(VistaEntregada)`. Caminos de error: día no entendido → `R-12`; remitente que no es la dueña → no se responde; respuesta lenta → la métrica de latencia mide contra 10 s.
- **Controles de security:** § 2 STRIDE (Spoofing: remitente del `from` firmado; Information disclosure: "la vista … podría filtrar datos de otro salón" → todas las consultas filtradas por `salon_id`; Tampering: nombre y servicio validados al registrar) · § 4.2 matriz ("Pedir la vista: ✅ solo su salón"; nadie más) · § 6.2 (aislamiento entre salones con prueba obligatoria; texto truncado a 4.096; errores sin detalle) · § 6.2 codificación de salida (la vista va como texto plano) · § 6.3 minimización.
- **Observabilidad requerida:** observability-design § 1.2 (`LatenciaRespuestaDueña` por comando, SLO "vista < 10 s" al 99 %, D12-1) · evento de negocio `VistaEntregada` por `salon_id` para el panel de negocio (§ 2.2) · D12-4 (`correlacion_id` = `mensaje_id`) · SLO de la vista en § 4 (vistas con latencia < 10 s ÷ vistas pedidas).
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros. No se toca `infra/`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`. Datos y reloj inyectados en memoria.
  - Un registro JSON por petición. Métricas por EMF sin dimensiones; solo cinco métricas tienen alarma.
  - Ningún secreto en el código.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`, así que se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H6) y se reutiliza

| Pieza | Estado al empezar H7 |
|---|---|
| `src/interprete/comando.mjs` | `CLAVE_VISTA = /^\s*(?:vista\|citas\|agenda)…/i`; `detectarComando` → `'vista'` |
| `src/interprete/vista.mjs` | `interpretarVista(texto, hoy)` → `{ok:true, fecha}` (sin día → mañana, sumando 24 h a `hoy` en UTC) \| `{ok:false}` |
| `src/interprete/fecha-hora.mjs` | `leerDia`, `diaTexto`, `horaTexto`, `hoyColombia` |
| `src/procesador/procesador.mjs` | `CONFIRMADAS`, `SIN_CONFIRMAR`; función `vista()` que usa `repo.listarCitas` (todo el salón), arma `R-10`/`R-11`/`R-12` y devuelve `resultado: 'vista' \| 'dia_no_entendido'`; si la lectura falla llama a `fallo()` (sin respuesta) |
| `src/procesador/respuestas.mjs` | `R-07`, `R-10`, `R-11`, `R-12` con los textos del catálogo |
| `src/datos/repositorio.mjs` | `listarCitas(salonId)` (prefijo `CITA#`, usado por muchas pruebas), `buscarCitasParaCancelar` (patrón de prefijo exacto), `agregarEvento` |
| `test/vista.test.mjs` | 3 pruebas: `R-11` tras un rechazo (compuerta de H3), `R-10` ordenada, `Vista` → mañana y `R-12` |
| `test/h5-solo-duena.test.mjs`, `test/h5-seguridad.test.mjs` | Clienta y desconocido que piden la vista no reciben nada; dueña B no ve citas de A con `Vista 16/03/2105` |

### 1.3 Lo que NO entra en H7

- Cambiar las listas, el orden o el formato de la línea: ya cumplen api-contract § 3.1.3.
- Confirmar o cancelar desde la clienta (H9): aquí esas citas se **siembran** en el repositorio en memoria.
- Avisos o vistas enviadas sin pedirlas (no existen; US-03·3.6 se prueba como ausencia).
- Paginar o partir la vista en varios mensajes si un día tiene muchas citas (OQ-H7-5).
- Palabras como "hoy" o "pasado mañana": solo los formatos de día de § 3.1.1.

---

## 2. Subtasks (vertical slice)

Capas: datos, intérprete, Procesador, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp. **Sin migraciones:** la tabla es DynamoDB sin esquema y la clave de la cita ya empieza por la fecha local.

### 2.1 Database

#### S-DB-1 · `listarCitasDelDia` en el puerto Repositorio

```yaml
id: S-DB-1
title: listarCitasDelDia(salon_id, dia) con consulta por prefijo CITA#<dia>T en el salón del remitente
layer: database
files:
  create: []
  modify: [src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 4.2 listarCitasDelDia(salon_id, dia) → Cita[]
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (puerto Repositorio), ADR-006 (salon_id del remitente), ADR-007 (sin teléfono en claves)
produce:
  - artifact_id: repo-vista
    type: code
    description: repo.listarCitasDelDia({salon_id, dia:'AAAA-MM-DD'}) → {ok, valor: Cita[] ordenadas por inicio} | {ok:false, error:{codigo:'error_almacen'}}
estimated_minutes: 25
risk: low
```

- **Acciones:**
  1. `listarCitasDelDia({ salon_id, dia })`: `prefijo = 'CITA#' + dia + 'T'`; `query` con `pk = SALON#<salon_id>` y `skDesde = prefijo`; se queda con los `sk` que empiezan por el prefijo; devuelve cada cita sin claves. El `sk` ya ordena por inicio.
  2. Devuelve **todos** los estados: qué lista le toca a cada cita es regla del Procesador (RB-10), no del almacén.
  3. `dia` debe cumplir `/^\d{4}-\d{2}-\d{2}$/`; si no, `error_almacen` sin consultar (defensa ante un día mal armado).
  4. `listarCitas(salonId)` **se conserva**: lo usan muchas pruebas de H2 a H6.
  5. Batería del puerto: devuelve solo las citas de ese día y de ese salón (otra cita el día siguiente y otra en otro salón no aparecen); una cita a las 11:30 p. m. sigue en su día; vuelven ordenadas por hora; con `tabla.fallar = true` → `error_almacen`.
- **DoD:** la batería pasa con el repositorio en memoria; la consulta usa un prefijo con el día, no el prefijo genérico `CITA#`.

### 2.2 Backend

#### S-BE-1 · Intérprete de Vista: mañana según Colombia y sin texto de más

```yaml
id: S-BE-1
title: interpretarVista calcula mañana con aritmética de calendario y acepta solo un día después de la palabra clave
layer: backend
files:
  create: []
  modify: [src/interprete/vista.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.3 formato y día por defecto; § 3.1.1 formatos de día
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas, funciones puras)
produce:
  - artifact_id: interprete-vista
    type: code
    description: interpretarVista(texto, hoy) → {ok:true, fecha:'AAAA-MM-DD', por_defecto:boolean} | {ok:false}
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. Revisar que "mañana" se calcule a partir de `hoy` **en Colombia** (`hoyColombia(reloj())`, que ya hace el Procesador) y no del reloj en UTC. Se mantiene la suma de un día sobre la fecha de calendario; se agrega `por_defecto: true` cuando no vino día.
  2. Un texto que no es un día (`el otro jueves por la tarde`, `Vista 32/13`) → `{ ok: false }` (ya ocurre; queda cubierto por prueba).
  3. Separadores tolerados tras la palabra clave: `Vista 28/11`, `Vista: 28/11`, `Vista - 28/11`, `citas 28/11/2105`, `AGENDA 28/11` (contrato: "variaciones razonables de escritura").
  4. Texto truncado a 4.096 caracteres antes de leer (ya ocurre).
- **DoD:** las pruebas unitarias de S-TEST-2 pasan; el módulo no importa nada de `src/datos` ni `src/canal`.

#### S-BE-2 · Procesador: vista con `listarCitasDelDia`, `VistaEntregada`, resultados del contrato y `R-07`

```yaml
id: S-BE-2
title: La rama vista lee solo el día pedido, responde R-10/R-11/R-12, registra VistaEntregada y responde R-07 si la lectura falla
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: repo-vista
    type: code
    description: listarCitasDelDia
  - artifact_id: interprete-vista
    type: code
    description: interpretarVista
  - artifact_id: armado-vista
    type: code
    description: armarVista, CONFIRMADAS, SIN_CONFIRMAR (S-BE-3)
  - artifact_id: external:contract
    type: contract
    description: § 3.1.3 reglas; § 3.2 R-07, R-10, R-11, R-12; § 6.4; events.md § 2.1 VistaEntregada
  - artifact_id: external:domain
    type: docs
    description: RB-10; ResultadoComando vista_enviada | sin_citas | dia_no_entendido
  - artifact_id: external:story
    type: docs
    description: H7 AC-1 a AC-5 y Verificación técnica
produce:
  - artifact_id: procesador-vista
    type: code
    description: procesar(MensajeEntrante) de la dueña con Vista → {clasificacion:'duena', resultado:'vista_enviada'|'sin_citas'|'dia_no_entendido'|'error_al_guardar'}
estimated_minutes: 45
risk: medium
```

- **Acciones:**
  1. **Armado puro:** usar `armarVista(citas)` de S-BE-3 y quitar del Procesador las constantes `CONFIRMADAS` y `SIN_CONFIRMAR` y el filtrado en línea.
  2. **Lectura:** `repo.listarCitasDelDia({ salon_id: salon.salon_id, dia: pedido.fecha })`, con el `salon_id` **del remitente** (ADR-006). Error → `falloGuardado(mensaje, salon, 'vista', error, inicio)` → `R-07`, resultado `error_al_guardar` (OQ-H7-2).
  3. **Respuesta:** con alguna cita visible → `R-10` con `dia_texto`, `lista_confirmadas` y `lista_sin_confirmar` (cada línea `<hora_texto> · <nombre_clienta> · <servicio>`, unidas por salto de línea; lista vacía → `— ninguna`), resultado `vista_enviada`. Sin citas visibles → `R-11`, resultado `sin_citas`. Día no entendido → `R-12`, resultado `dia_no_entendido`, **sin consultar el repositorio**.
  4. **Evento después de responder** (FI-3): para `R-10` y `R-11`, `agregarEvento VistaEntregada { salon_id, causado_por: mensaje_id, clave_idempotencia: 'VistaEntregada:<mensaje_id>', datos: { dia, cantidad_confirmadas, cantidad_sin_confirmar } }`. Para `R-12` no hay evento (OQ-H7-3). Si falla solo el evento, la dueña ya tiene su vista: se registra `ERROR` sin `FallosGuardado` (no es un guardado de la dueña; OQ-H7-4).
  5. **Nunca** se llama a `canal.enviarTexto` desde la vista con un destino distinto de `salon.numero_duena`, y la vista no se arma en ningún otro camino (US-03·3.6).
- **DoD:** AC-1 a AC-5 pasan por el handler (S-TEST-1); `test/vista.test.mjs` sigue en verde sin cambios; las suites de H1 a H6 siguen en verde.

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén emulado y reloj se inyectan con `crearHandler(deps)`, como en H1 a H6.

#### S-TEST-1 · Criterios de aceptación por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1 a AC-5 de punta a punta, AC-2 con reloj fijo, más los puntos solo automatizados de la Verificación técnica
layer: tests
files:
  create: [test/h7-vista.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-vista
    type: code
    description: handler con dependencias en memoria y reloj inyectable
  - artifact_id: obs-vista
    type: code
    description: registros y métricas de la rama vista
  - artifact_id: external:story
    type: docs
    description: AC-1 a AC-5 y Verificación técnica de H7
produce:
  - artifact_id: suite-h7-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 60
risk: medium
```

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · vista de un día indicado | La dueña `+573000000001` registra `Cita: Laura Gómez, 3000000140, tinte, 24/03/2105, 4:00 pm` y `Cita: Ana Ruiz, 3000000141, corte, 24/03/2105, 10:00 am` · envía `Vista 24/03/2105` → `R-10` con texto exacto `Citas del <dia_texto>\n\nConfirmadas:\n— ninguna\n\nSin confirmar:\n10:00 a. m. · Ana Ruiz · corte\n4:00 p. m. · Laura Gómez · tinte` |
| AC-1 · en menos de 10 segundos | En el mismo caso, la línea EMF de `LatenciaRespuestaDueña` de la vista existe y `RespuestaDueñaLenta = 0`. Con un canal que tarda 11 s (reloj inyectado) → `RespuestaDueñaLenta = 1` |
| **AC-2 · sin día es mañana (solo automatizado el día exacto)** | Reloj fijo en `2026-12-01T16:00:00-05:00` · `Vista` → `R-11` exacto `No tienes citas el mié 02/12.` · con una cita registrada para `02/12/2026, 3:00 pm` → `R-10` que empieza por `Citas del mié 02/12` · evento `VistaEntregada` con `dia: '2026-12-02'` |
| AC-2 · de noche | Reloj en `2026-12-01T23:30:00-05:00` (en UTC ya es 2 de diciembre) · `Vista` → nombra `mié 02/12`, no `jue 03/12` |
| AC-2 · cambio de año | Reloj en `2026-12-31T20:00:00-05:00` · `Vista` → nombra `vie 01/01` y el evento lleva `dia: '2027-01-01'` |
| AC-3 · día sin citas | Sin citas el 25/03/2105 · `Vista 25/03/2105` → exactamente `No tienes citas el <dia_texto>.` (`R-11`) · `VistaEntregada` con cantidades 0 |
| AC-4 · día que no se entiende | `Vista el otro jueves por la tarde` → exactamente `No entendí el día. Escribe Vista para mañana o Vista 28/11 para otro día.` (`R-12`) · un solo mensaje enviado (ninguna lista) · ningún `VistaEntregada` · `listarCitasDelDia` no se llamó (repositorio espía) |
| AC-5 · cancelada por la dueña no aparece | Registra `Marta Díaz` 4:00 pm y `Paula Gil` 5:00 pm el 26/03/2105 · `Cancelar: Marta Díaz, 26/03/2105, 4:00 pm` → `R-08` · `Vista 26/03/2105` → `R-10` sin `Marta Díaz` en ningún renglón y con `5:00 p. m. · Paula Gil · <servicio>` en "Sin confirmar" |
| AC-5 · todas canceladas | Única cita del día cancelada por la dueña → `R-11` |
| VT · confirmadas (solo automatizado) | Citas sembradas en el repositorio en memoria el 27/03/2105: `confirmada` 9:00 am y `confirmada_cerrada` 8:00 am → las dos en "Confirmadas", ordenadas (8 antes que 9); "Sin confirmar" → `— ninguna` |
| VT · sin confirmar (solo automatizado) | Sembradas `guardada`, `sin_confirmar`, `cancelada_clienta`, `cancelada_clienta_cerrada` y `cancelada_duena` → las cuatro primeras en "Sin confirmar" por hora; `cancelada_duena` no aparece; `VistaEntregada` con `cantidad_confirmadas: 0`, `cantidad_sin_confirmar: 4` |
| VT · la vista nunca se envía sin pedirla | La dueña registra y cancela citas; ningún mensaje enviado tiene `codigo` `R-10` ni `R-11` salvo los que responden a un `Vista` · una clienta que responde "Sí" no provoca ninguna vista |
| Sinónimos | `citas 24/03/2105`, `AGENDA: 24/03/2105` y `vista - 24/03/2105` → la misma `R-10` de AC-1 |
| Otro día no aparece | Una cita el 24/03/2105 a las 11:30 pm y otra el 25/03/2105 a las 12:30 am → `Vista 24/03/2105` muestra solo la primera |
| `R-07` (solo automatizado) | `tabla.fallar = true` justo antes de `listarCitasDelDia` → `R-07`, una línea `ERROR` `fallo_guardado` con `operacion: 'vista'`, la ruta responde 202 |
| Aclaración pendiente | Con una aclaración de hora abierta, la dueña envía `Vista 24/03/2105` → `R-10` y la aclaración queda cerrada con `otro_comando` |
| Idempotencia | El mismo `MensajeEntrante` de AC-1 procesado dos veces → una sola respuesta y un solo `VistaEntregada` |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H6 y `test/vista.test.mjs`.

#### S-TEST-2 · Pruebas unitarias del intérprete y del armado

```yaml
id: S-TEST-2
title: Tabla de casos de interpretarVista y armarVista
layer: tests
files:
  create: [test/interprete-vista.test.mjs, test/dominio-vista.test.mjs]
  modify: []
consume:
  - artifact_id: interprete-vista
    type: code
    description: función pura del intérprete
  - artifact_id: armado-vista
    type: code
    description: armarVista
produce:
  - artifact_id: suite-h7-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 25
risk: low
```

- Casos mínimos del intérprete con un `hoy` fijo: `Vista` → mañana con `por_defecto: true`; `hoy = '2026-12-31'` → `2027-01-01`; `hoy = '2028-02-28'` → `2028-02-29` (bisiesto); `Vista 28/11` sin año usa la regla de Registrar; `Vista 15/03/2105`, `Vista: 15/03/2105`, `citas 15/03/2105` → `2105-03-15`; `Vista el otro jueves`, `Vista 32/13`, `Vista mañana por la tarde` → `{ ok: false }`.
- Armado: cada uno de los 8 estados de la máquina de la cita va a la lista que dice RB-10 (o a ninguna); orden por `inicio`; lista vacía.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad de la vista

```yaml
id: S-TEST-3
title: Aislamiento entre salones, solo la dueña pide la vista, registros y eventos sin datos personales, errores sin detalle
layer: tests
files:
  create: [test/h7-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-vista
    type: code
    description: handler con logger capturable
  - artifact_id: controles-vista
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 2 STRIDE (Information disclosure), § 4.2 matriz, § 6.2 aislamiento (prueba obligatoria), § 6.3
produce:
  - artifact_id: suite-h7-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 30
risk: medium
```

| Caso | Prueba |
|---|---|
| Aislamiento entre salones (obligatoria, § 6.2) | Salones A y B. A registra `Lucía Mora` y B registra `Rosa Vélez` el 28/03/2105 · `Vista 28/03/2105` de A muestra solo `Lucía Mora`; la de B solo `Rosa Vélez` · si B no tiene citas ese día → `R-11`, aunque A sí tenga |
| Repositorio solo con el salón del remitente | Repositorio espía: cada llamada a `listarCitasDelDia` lleva el `salon_id` del número que escribió |
| Clienta y desconocido | `+573000000140` (clienta de AC-1) y `+573000000904` envían `Vista 24/03/2105` → nada enviado a ninguno de los dos, ningún `VistaEntregada`, `comando_de_no_duena` con `tipo_comando: 'vista'` |
| Registros sin datos personales | En AC-1 a AC-5, ninguna línea capturada (registros y EMF) contiene `Laura`, `Gómez`, `Ana`, `Ruiz`, `tinte`, `corte`, `3000000140` ni el texto del mensaje. Sí contienen `salon_id` |
| Eventos sin datos personales | `VistaEntregada` guardado tiene solo `dia` y cantidades: sin nombres, teléfonos ni servicios |
| Errores sin detalle | `R-07` no incluye `error_almacen` ni detalles del almacén |
| Entrada larga | `Vista ` seguido de 10.000 caracteres → `R-12`, sin excepciones |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registros y métricas de la rama vista

```yaml
id: S-OBS-1
title: Registros comando_interpretado, VistaEntregada, VistaDiaNoEntendido y fallo_guardado; latencia de la vista
layer: observability
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: procesador-vista
    type: code
    description: ramas de vista()
  - artifact_id: external:observability
    type: docs
    description: § 1.2 LatenciaRespuestaDueña por comando, SLO de la vista < 10 s, VistaEntregada por salon_id, D12-4
produce:
  - artifact_id: obs-vista
    type: code
    description: líneas de registro de la vista con componente procesador y correlacion_id = mensaje_id
estimated_minutes: 15
risk: low
```

- **Acciones:**
  1. `comando_interpretado` `{correlacion_id, salon_id, tipo: 'vista'}` (ya existe).
  2. `VistaEntregada` en `INFO` `{correlacion_id, salon_id, dia, por_defecto, cantidad_confirmadas, cantidad_sin_confirmar, resultado: 'vista_enviada' | 'sin_citas'}`. Las cantidades son números: no identifican a nadie.
  3. `VistaDiaNoEntendido` en `INFO` `{correlacion_id, salon_id, resultado: 'dia_no_entendido'}`, sin el texto.
  4. `fallo_guardado` en `ERROR` con `operacion: 'vista'` y `FallosGuardado = 1` (es la única métrica con alarma para fallas del almacén; OQ-H7-2). Si falla solo el evento: `ERROR` con `operacion: 'evento_vista_entregada'`, sin métrica (OQ-H7-4).
  5. `respuesta_enviada`, `LatenciaRespuestaDueña` y `RespuestaDueñaLenta` ya salen de `responder()`: no hace falta código nuevo. La separación "por comando" del SLO se hace con el campo `tipo` de `comando_interpretado` y el `correlacion_id`, porque la plantilla no admite dimensiones (mismo criterio que OQ-H6-7).
  6. Ningún registro lleva nombre, teléfono, servicio ni texto (ADR-007).
- **DoD:** S-TEST-1 comprueba `VistaEntregada`, la latencia y la línea de `fallo_guardado`; S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Controles de la vista

```yaml
id: S-SEC-1
title: salon_id solo del remitente, lectura acotada al salón y al día, respuesta solo a la dueña, entrada truncada y errores sin detalle
layer: security
files:
  create: []
  modify: [src/procesador/procesador.mjs, src/datos/repositorio.mjs]
consume:
  - artifact_id: repo-vista
    type: code
    description: consulta por salón y día
  - artifact_id: procesador-vista
    type: code
    description: lectura y respuesta
  - artifact_id: external:security
    type: docs
    description: § 2 STRIDE (Spoofing, Information disclosure), § 4.2 matriz, § 6.2, § 6.3
produce:
  - artifact_id: controles-vista
    type: code
    description: controles activos de autorización, aislamiento y validación de la vista
estimated_minutes: 15
risk: medium
```

- **Acciones:**
  1. **Autorización (§ 4.2):** la rama vista solo se alcanza cuando `buscarSalonPorNumero(telefono_remitente)` devuelve un salón. La rama de no-dueñas (`noDuena`) sigue sin acceso a citas: solo registra `tipo_comando: 'vista'`.
  2. **Aislamiento (§ 6.2):** `listarCitasDelDia` recibe solo el `salon_id` del remitente; la `pk` es `SALON#<ese salón>`. El intérprete no lee identificadores de salón ni números (`Vista +573000000001` es un día no entendido).
  3. **Respuesta solo a la dueña:** el único destino posible en `vista()` es `salon.numero_duena`.
  4. **Validación de entrada:** texto truncado a 4.096 caracteres; `dia` validado con formato `AAAA-MM-DD` antes de armar el prefijo de la consulta.
  5. **Salida en texto plano (§ 6.2):** la vista repite nombre y servicio tal como se validaron al registrar (sin caracteres de control, H2/H3); no se agrega formato.
  6. **Errores sin detalle:** `R-07` y `R-12` no incluyen códigos ni detalles internos.
- **DoD:** S-TEST-3 en verde.

### 2.7 Dominio (armado de la vista)

#### S-BE-3 · `armarVista` como función pura

```yaml
id: S-BE-3
title: armarVista(citas) reparte las citas del día en confirmadas y sin confirmar según RB-10
layer: backend
files:
  create: [src/dominio/vista.mjs]
  modify: []
consume:
  - artifact_id: external:domain
    type: docs
    description: RB-10; § 3.2 estados de la cita; "la vista es una consulta de solo lectura"
produce:
  - artifact_id: armado-vista
    type: code
    description: armarVista(citas) → {confirmadas: Cita[], sin_confirmar: Cita[]} ordenadas por inicio; CONFIRMADAS, SIN_CONFIRMAR exportadas
estimated_minutes: 15
risk: low
```

- **Acciones:** mover `CONFIRMADAS` y `SIN_CONFIRMAR` del Procesador a este módulo; filtrar y ordenar por `inicio`; no formatea textos (eso queda en el Procesador con `horaTexto`).
- **DoD:** S-TEST-2 en verde; el módulo no importa nada de `src/datos`, `src/canal` ni `src/procesador`.

---

## 3. Dependencias entre subtasks

```
S-DB-1 ──────────────┐
S-BE-1 ──────────────┼──▶ S-BE-2 ──┬──▶ S-OBS-1 ──▶ S-TEST-1
S-BE-3 ──────────────┘             └──▶ S-SEC-1 ──▶ S-TEST-3
S-BE-1, S-BE-3 ──▶ S-TEST-2
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-DB-1 | — | S-BE-1, S-BE-3 |
| S-BE-1 | — | S-DB-1, S-BE-3 |
| S-BE-3 | — | S-DB-1, S-BE-1 |
| S-BE-2 | S-DB-1, S-BE-1, S-BE-3 | S-TEST-2 |
| S-TEST-2 | S-BE-1, S-BE-3 | S-DB-1, S-BE-2 |
| S-OBS-1 | S-BE-2 | S-SEC-1 |
| S-SEC-1 | S-DB-1, S-BE-2 | S-OBS-1 |
| S-TEST-1 | S-BE-2, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-2, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo va primero S-BE-1 (un "mañana" calculado en UTC daría el día equivocado de noche) y después S-BE-2. Total estimado: 250 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · vista de un día indicado, ordenada, en menos de 10 s | S-TEST-1 | Sí, con el canal emulado: dos citas en un día lejano con año y `Vista <ese día>` |
| AC-2 · sin día, la vista es de mañana | S-TEST-1 (reloj fijo: tarde, noche y cambio de año) | **En parte:** tras el despliegue solo se comprueba que la dueña recibe una respuesta (`R-10` o `R-11`) a `Vista`. **Que el día nombrado sea el de mañana se cubre solo con pruebas automatizadas**, que corren en la compuerta de pruebas antes de desplegar: la comprobación no sabe qué fecha es mañana el día en que corre |
| AC-3 · día sin citas | S-TEST-1 | Sí, con el canal emulado |
| AC-4 · día que no se entiende | S-TEST-1 | Sí, con el canal emulado |
| AC-5 · una cita cancelada por la dueña no aparece | S-TEST-1 | Sí, con el canal emulado (registrar dos, cancelar una, pedir la vista) |
| VT · confirmadas en "Confirmadas" y canceladas o no entendidas por la clienta en "Sin confirmar" | S-TEST-1 (citas sembradas), S-TEST-2 | No: necesita una respuesta a un recordatorio (H9) |
| VT · la vista nunca se envía sin pedirla | S-TEST-1 | No: es una ausencia que solo se puede afirmar con todo el tráfico controlado |
| VT · error de lectura → `R-07` | S-TEST-1 | No: hay que forzar el error |
| VT · aislamiento entre salones | S-TEST-3 | No: el canal emulado tiene un solo salón de prueba |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los artefactos de H1 a H6 que se modifican (Procesador, intérprete de Vista, repositorio) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (en AC-2, el día exacto solo con prueba automatizada).
2. `node --test` pasa completo, incluidas las suites de H1 a H6.
3. Las respuestas cumplen api-contract § 3.1.3 y § 3.2, y las rutas del canal emulado § 10.
4. Hay un registro JSON por petición.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H7-1 | La vista ya existía en versión mínima | H7 la completa en lugar de reescribirla; `test/vista.test.mjs` se conserva sin cambios | Ya cumple listas, orden, formato y `R-10`/`R-11`/`R-12`. Reescribirla agrega riesgo sin beneficio |
| OQ-H7-2 | Falla del almacén al leer la vista | Responde `R-07` ("No pude guardar el cambio por un problema nuestro. Por favor repite el mensaje.") y publica `FallosGuardado = 1` con `operacion: 'vista'` | Hoy la dueña no recibe nada y el mensaje no se reintenta. api-contract § 6.4 asocia `error_almacen` a `R-07`. **Efecto visible:** el texto dice "guardar" aunque fue una lectura; un texto propio exige un código nuevo en el contrato (reabrir Contratos) |
| OQ-H7-3 | `VistaEntregada` cuando el día no se entiende | No se registra: solo para `R-10` y `R-11` | La vista no se entregó. La medición "veces que pide la vista" queda limpia; los `R-12` se cuentan con el registro `VistaDiaNoEntendido`. Cambiarlo es una línea |
| OQ-H7-4 | Falla al guardar el evento `VistaEntregada` | La dueña recibe su vista igual; se registra `ERROR` sin `FallosGuardado` | El evento es solo medición. Sumarlo a `FallosGuardado` haría sonar la alarma de citas no guardadas por algo que no afecta a la dueña |
| OQ-H7-5 | Días con muchas citas | Un solo mensaje, sin partir | Un salón de barrio tiene pocas citas por día y WhatsApp admite 4.096 caracteres (unas 80 líneas). Partirla después no cambia el resto |
| OQ-H7-6 | Orden del evento y la respuesta | Primero se responde y después se registra el evento, como en FI-3 | La latencia que ve la dueña no espera al evento |
