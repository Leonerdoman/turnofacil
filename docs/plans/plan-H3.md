# Plan ejecutable · H3 · Rechazar un registro incompleto o inválido

**Date:** 2026-12-01
**Story:** docs/stories.md § H3
**Estimación:** 3 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- H2 ya detecta todos los motivos de rechazo y **nunca guarda** una cita inválida. La cita repetida ya responde `R-05`, pero los demás rechazos responden `R-06` provisional, desde una sola función: `respuestaDeRechazo` en `src/procesador/respuestas.mjs` (plan-H2, OQ-H2-1).
- H3 hace que cada rechazo diga **qué está mal**: `R-02` (falta un dato o no se entiende el día o la hora), `R-03` (teléfono inválido) y `R-04` (día y hora que ya pasaron, repitiendo el día y la hora). `R-05` (cita repetida) se mantiene y queda cubierto por los criterios de H3.
- Para que `R-02` diga el dato correcto ("falta **el servicio**"), se ajusta el intérprete: hoy un día mal escrito (`31/02/2105`) se lee como un texto más y termina en "falta el servicio".
- La hora ambigua (7, 8 o 9 sin a. m. ni p. m.) **sigue respondiendo `R-06`** hasta H4, que agrega `R-13` y la aclaración.
- **No hay cambios de datos.** No se agrega ningún ítem ni clave: la unicidad de la cita repetida ya la garantiza `guardarCita` de H2.
- Los cuatro criterios se comprueban **en el ambiente desplegado** con el canal emulado y también con pruebas automatizadas. El rechazo de una hora de hoy que ya pasó queda solo en pruebas automatizadas, con reloj fijo, como dice la historia.

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-01, criterios 1.5 (falta un dato), 1.6 (fecha pasada), 1.7 (cita repetida) y 1.8 (teléfono inválido).
- **RFC:** § 1.2 RF-01.
- **ADRs aplicables:**
  - ADR-008 · el intérprete aplica reglas deterministas con funciones puras, sin IA ni red. La primera validación que falla define la respuesta.
  - ADR-007 · los registros no llevan nombre, servicio, teléfono ni texto. El motivo y el dato faltante sí se registran, porque no son datos personales.
  - ADR-006 · el `salon_id` sale del número del remitente. La búsqueda de la cita repetida queda dentro del salón.
  - ADR-005 · la cita repetida la detecta el puerto `Repositorio` (`guardarCita` → `duplicada`), sin consultar antes.
  - ADR-009 · cada mensaje se procesa una sola vez: un mensaje repetido no genera un segundo rechazo.
- **Entidades del UL (domain-model):** Cita, Rechazo (§ glosario: "dato faltante, teléfono inválido, fecha pasada o cita duplicada"), `Telefono` (Inv-CIT-02), `Inicio`. Invariantes Inv-CIT-03 (nunca se guarda una cita pasada) e Inv-CIT-04 (única por salón, teléfono e inicio).
- **Endpoints del contract:**
  - Comando Registrar (§ 3.1.1): la columna de rechazos de la tabla de datos y las validaciones en orden (datos completos → teléfono → hora sin ambigüedad → fecha y hora futuras → duplicada → guardar).
  - Catálogo (§ 3.2): textos de `R-02` (`{dato_faltante}`), `R-03`, `R-04` (`{dia_texto}`, `{hora_texto}`) y `R-05`.
  - `MotivoRechazo` (§ 6.1): `dato_faltante` | `telefono_invalido` | `fecha_pasada` | `duplicada`.
  - Código de error de dominio `rechazo:<MotivoRechazo>` (§ 6.4).
  - Frontera E, § 10.1 y § 10.2, para comprobar los criterios.
- **Eventos:** `RegistroRechazado` (events.md § 2.1). Consumidores: la respuesta `R-02` a `R-05` y la métrica de rechazos por motivo. Datos: `motivo` y `dato_faltante?`.
- **Controles de security:** security-design § 6.2 (validación en el borde: texto de hasta 4.096 caracteres, teléfono según Inv-CIT-02, nombre y servicio sin caracteres de control; los errores no muestran detalles internos) · § 2.4 (el intérprete limita el largo de la entrada y no usa expresiones con retroceso catastrófico) · § 2.3 (aislamiento entre salones).
- **Observabilidad requerida:** observability-design § 1.2 (el Procesador registra el comando rechazado con su `motivo`, sin datos personales) · § 2.2, panel de negocio: "Citas registradas y rechazos por `motivo`" · D12-4 (`correlacion_id` = `mensaje_id`) · D12-6 (el canal emulado se mide igual que el real).
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
  - En las pruebas, los datos se inyectan en memoria.
  - Un registro JSON por petición.
  - Métricas por EMF en `METRICAS_ESPACIO`, sin dimensiones. Solo cinco métricas tienen alarma.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`, así que se toma de `package.json` (`"test": "node --test"`) y de CLAUDE.md, que declaran `node:test`.

### 1.2 Lo que ya existe (de H1 y H2) y se reutiliza

| Pieza | Estado al empezar H3 |
|---|---|
| `src/interprete/registrar.mjs` | Devuelve `dato_faltante` con el nombre interno del dato (`clienta`, `telefono`, `servicio`, `dia`, `hora`), `telefono_invalido` o `hora_ambigua` |
| `src/dominio/cita.mjs` | `registrarCita` devuelve `fecha_pasada`, pero **sin el inicio**, que `R-04` necesita |
| `src/procesador/procesador.mjs` | Registra `RegistroRechazado` con `motivo` y llama a `respuestaDeRechazo(motivo, fecha)`. Solo pasa día y hora cuando la cita está repetida |
| `src/procesador/respuestas.mjs` | Tiene los textos `R-01`, `R-05`, `R-06` y `R-07`. `respuestaDeRechazo` devuelve `R-05` o `R-06` |
| `src/interprete/fecha-hora.mjs` | `diaTexto` y `horaTexto` (`vie 10/01`, `3:00 p. m.`) |
| `test/h2-registrar.test.mjs` | Tiene los casos "rechazos provisionales" que esperan `R-06`. H3 los cambia |

### 1.3 Lo que NO entra en H3

- `R-13` y la aclaración "¿mañana o noche?" (`pendiente_aclaracion`): son de H4. Mientras tanto, la hora ambigua sigue en `R-06`.
- Que una clienta o un número desconocido reciban rechazos: no reciben respuesta (H1 y H5).
- Guardar el `RegistroRechazado` en el almacén de eventos (ver OQ-H3-3).
- Cambiar textos del catálogo o agregar códigos nuevos.

---

## 2. Subtasks (vertical slice)

Capas que cubre: intérprete, dominio, Procesador, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas. **Sin cambios de datos:** la tabla no cambia (§ 2.1).

### 2.1 Database

No aplica. La cita repetida ya la resuelve `guardarCita` con un `put` condicional (plan-H2, S-DB-1). Ningún otro rechazo lee ni escribe en la tabla. El `RegistroRechazado` queda en registros y métricas, no en el almacén (OQ-H3-3). La única escritura de un rechazo es `registrarMensajeProcesado`, que ya existe (ADR-009).

### 2.2 Backend

#### S-BE-1 · Intérprete: decir exactamente qué dato falta

```yaml
id: S-BE-1
title: interpretarRegistrar devuelve el dato faltante correcto aunque un día u hora mal escritos se lean como texto
layer: backend
files:
  create: []
  modify: [src/interprete/registrar.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 3.1.1 tabla de datos (columna Rechazo) y validaciones en orden; § 6.1 MotivoRechazo
  - artifact_id: external:adrs
    type: docs
    description: ADR-008 (reglas deterministas, la primera validación que falla define la respuesta)
  - artifact_id: external:story
    type: docs
    description: H3 AC-1 (falta el servicio) y AC-2 (teléfono 12345)
produce:
  - artifact_id: interprete-rechazos
    type: code
    description: interpretarRegistrar(texto, hoy) → {ok:false, motivo:'dato_faltante', dato_faltante:'clienta'|'telefono'|'servicio'|'dia'|'hora'} con atribución estable | {ok:false, motivo:'telefono_invalido'} | {ok:false, motivo:'hora_ambigua', hora} | {ok:true, datos}
estimated_minutes: 40
risk: high
```

- **Acciones:**
  1. Se mantiene la clasificación de cada trozo **por su forma** (día → hora → teléfono → texto).
  2. **Atribución del dato faltante.** Se revisa en el orden clienta → teléfono → servicio → día → hora y se informa el primero que falta. Si hay **más de dos textos**, el texto que sobra es casi siempre un día o una hora que no se entendió. Entonces se informa `dia` si no se leyó ningún día, `hora` si no se leyó ninguna hora, y `servicio` solo si ambos se leyeron. Así `Cita: Laura Gómez, 3000000101, tinte, 31/02/2105, 3:00 pm` responde "falta el día" y no "falta el servicio".
  3. Si se leen dos días, dos horas o dos teléfonos, la respuesta es `dato_faltante` de ese dato, porque no se puede saber cuál vale (OQ-H3-4).
  4. **Forma de teléfono:** un trozo que solo tiene dígitos y los separadores `+ - . ( )` o espacios, con **al menos 3 dígitos**, y que no se leyó como hora, se toma como teléfono. Antes el mínimo era 5. Así `1234` responde `R-03` y no "falta el teléfono" (OQ-H3-2). Después, `normalizarTelefono` decide si es válido. Si no lo es → `telefono_invalido`.
  5. Nombre fuera de 1–80 caracteres o servicio fuera de 1–60, o con caracteres de control → `dato_faltante` de ese dato (se mantiene OQ-H2-5).
- **DoD:**
  - El texto de AC-1 da `dato_faltante: 'servicio'`.
  - `12345` y `1234` dan `telefono_invalido`.
  - `31/02/2105` da `dia`; `25:00` da `hora`.
  - Las tres formas válidas de H2 siguen dando `ok:true`.
  - La función sigue siendo pura: no importa nada de `src/datos` ni de `src/canal`.

#### S-BE-2 · Dominio: el rechazo por fecha pasada trae el inicio

```yaml
id: S-BE-2
title: registrarCita devuelve el inicio rechazado para que R-04 repita el día y la hora
layer: backend
files:
  create: []
  modify: [src/dominio/cita.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: Inv-CIT-03 (nunca se guarda una cita cuyo inicio ya pasó)
  - artifact_id: external:contract
    type: contract
    description: § 3.2 R-04 con dia_texto y hora_texto
produce:
  - artifact_id: dominio-fecha-pasada
    type: code
    description: registrarCita(...) → {ok:false, motivo:'fecha_pasada', inicio} cuando inicio <= ahora
estimated_minutes: 10
risk: low
```

- **Acciones:** al rechazar por Inv-CIT-03, devolver también el `inicio` ISO (`-05:00`) que se rechazó. Los demás rechazos del dominio no cambian. La comparación sigue siendo `inicio <= ahora`, así que una cita para este mismo minuto también se rechaza.
- **DoD:** en `test/dominio-cita.test.mjs`, una cita para el 10/01/2020 devuelve `fecha_pasada` con `inicio: '2020-01-10T15:00:00-05:00'`.

#### S-BE-3 · Respuestas propias de cada rechazo en el Procesador

```yaml
id: S-BE-3
title: respuestaDeRechazo arma R-02, R-03, R-04 y R-05 con sus variables; el Procesador se las pasa
layer: backend
files:
  create: []
  modify: [src/procesador/respuestas.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: interprete-rechazos
    type: code
    description: motivo y dato_faltante
  - artifact_id: dominio-fecha-pasada
    type: code
    description: inicio rechazado por fecha pasada
  - artifact_id: external:contract
    type: contract
    description: § 3.2 textos exactos de R-02, R-03, R-04 y R-05; § 6.4 rechazo:<MotivoRechazo>
  - artifact_id: external:story
    type: docs
    description: H3 AC-1 a AC-4
produce:
  - artifact_id: procesador-rechazos
    type: code
    description: procesar(MensajeEntrante) de la dueña con un registro inválido → no guarda nada, responde R-02/R-03/R-04/R-05 y devuelve {clasificacion:'duena', resultado:'rechazado:<motivo>'}
estimated_minutes: 35
risk: medium
```

- **Acciones:**
  1. En `TEXTOS`, agregar exactamente los textos del catálogo (§ 3.2):
     - `R-02`: `No pude guardar la cita: falta {dato_faltante}. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm`
     - `R-03`: `No pude guardar la cita: el teléfono debe tener 10 dígitos y empezar por 3. Ejemplo: 3001234567`
     - `R-04`: `No pude guardar la cita: {dia_texto} a las {hora_texto} ya pasó. Revisa el día y la hora.`
  2. **Nombre del dato en `R-02`** (OQ-H3-1): `clienta` → `el nombre de la clienta`, `telefono` → `el teléfono`, `servicio` → `el servicio`, `dia` → `el día`, `hora` → `la hora`. El texto nunca repite lo que escribió la dueña.
  3. `respuestaDeRechazo(motivo, { dato_faltante, dia_texto, hora_texto })` devuelve:
     - `dato_faltante` → `R-02`
     - `telefono_invalido` → `R-03`
     - `fecha_pasada` → `R-04`
     - `duplicada` → `R-05` (como hoy)
     - `hora_ambigua` → `R-06`, provisional hasta H4
     - cualquier otro motivo → `R-06`
  4. En `procesador.mjs`, rama de rechazo: con `fecha_pasada` se arman `dia_texto` y `hora_texto` desde el `inicio` que devuelve S-BE-2 (`diaTexto`, `horaTexto`). Con `dato_faltante` se pasa `interpretado.dato_faltante`. El caso `duplicada` no cambia.
  5. El resultado del Procesador sigue siendo `rechazado:<motivo>`. No se guarda nada, no se agrega ningún evento al almacén y la respuesta va solo a `salon.numero_duena`.
  6. Si falla el envío de la respuesta, se maneja igual que en H2 (`fallo_almacen`).
- **DoD:**
  - AC-1 a AC-4 pasan por el handler (S-TEST-1).
  - Los textos coinciden carácter por carácter con el catálogo.
  - `armarRespuesta` no duplica el punto de `3:00 p. m.` en `R-04` (la regla de H2 ya lo cubre).
  - Las suites de H1 y H2 siguen en verde, con los casos provisionales de H2 actualizados (S-TEST-1).

### 2.3 Frontend

No aplica: TurnoFácil no tiene pantallas y la dueña usa solo WhatsApp.

### 2.4 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: repositorio, almacén del canal emulado y reloj se inyectan con `crearHandler(deps)`, como en H2.

#### S-TEST-1 · Criterios de aceptación por el canal emulado

```yaml
id: S-TEST-1
title: Un test por AC-1 a AC-4 de punta a punta, más la hora de hoy que ya pasó, y actualización de los rechazos provisionales de H2
layer: tests
files:
  create: [test/h3-rechazos.test.mjs]
  modify: [test/h2-registrar.test.mjs]
consume:
  - artifact_id: procesador-rechazos
    type: code
    description: handler con dependencias en memoria y reloj fijo
  - artifact_id: external:story
    type: docs
    description: AC-1 a AC-4 y Verificación técnica de H3
produce:
  - artifact_id: suite-h3-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 50
risk: low
```

Todos los casos parten del salón de prueba sembrado. La dueña escribe desde `+573000000001` con `POST /prueba/canal-emulado/mensajes`, y la respuesta se lee con `GET /prueba/canal-emulado/mensajes-enviados`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · falta un dato | `Cita: Laura Gómez, 3000000101, 15/03/2105, 3:00 pm` → exactamente `No pude guardar la cita: falta el servicio. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm`, con `codigo: 'R-02'` · ninguna cita guardada |
| AC-2 · teléfono inválido | `Cita: Laura Gómez, 12345, tinte, 15/03/2105, 3:00 pm` → texto exacto de `R-03` · ninguna cita guardada |
| AC-3 · día y hora pasados | `Cita: Laura Gómez, 3000000101, tinte, 10/01/2020, 3:00 pm` → `No pude guardar la cita: vie 10/01 a las 3:00 p. m. ya pasó. Revisa el día y la hora.`, con `codigo: 'R-04'` · ninguna cita guardada |
| AC-4 · cita repetida | `Cita: Ana Ruiz, 3000000102, corte, 16/03/2105, 4:00 pm` → `R-01` · el mismo mensaje con otro `mensaje_id` → `Esa cita ya estaba guardada para <diaTexto> a las 4:00 p. m. No hice cambios.`, con `codigo: 'R-05'` · sigue habiendo una sola cita y un solo `CitaRegistrada` |
| Hora de hoy que ya pasó (solo automatizado) | Reloj fijo `2026-12-01T16:00:00-05:00` · `… hoy, 3:00 pm` → `R-04` con `hoy`, mostrado como `mar 01/12`, y `3:00 p. m.` · `… hoy, 4:30 pm` → `R-01` |
| Orden de validaciones | Falta el servicio **y** el teléfono es `12345` → `R-02` con `falta el servicio`, porque los datos completos se revisan antes que la validez del teléfono. Teléfono `12345` **y** fecha 2020 → `R-03`. Fecha 2020 repetida → `R-04` (la duplicada se revisa después) |
| Día u hora no entendidos | `31/02/2105` → `R-02` con `falta el día`; `25:00` → `R-02` con `falta la hora` |
| Rechazos provisionales de H2 | En `test/h2-registrar.test.mjs`, los casos que esperaban `R-06` pasan a esperar `R-02`, `R-03` o `R-04`. La hora `8` sigue esperando `R-06` (H4) |
| Idempotencia | El mismo `MensajeEntrante` de AC-1 procesado dos veces → una sola respuesta `R-02` |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 y H2.

#### S-TEST-2 · Pruebas unitarias de los rechazos

```yaml
id: S-TEST-2
title: Tabla de casos de interpretarRegistrar, registrarCita y respuestaDeRechazo para cada motivo
layer: tests
files:
  create: []
  modify: [test/interprete-registrar.test.mjs, test/dominio-cita.test.mjs]
consume:
  - artifact_id: interprete-rechazos
    type: code
    description: atribución del dato faltante y forma del teléfono
  - artifact_id: dominio-fecha-pasada
    type: code
    description: fecha_pasada con inicio
  - artifact_id: procesador-rechazos
    type: code
    description: respuestaDeRechazo y armarRespuesta
produce:
  - artifact_id: suite-h3-unitaria
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 30
risk: low
```

- **Casos mínimos:**
  - Falta cada uno de los cinco datos, uno por caso.
  - Sobra un texto con el día mal escrito, con la hora mal escrita y con ambos bien leídos (→ `servicio`).
  - Dos días y dos teléfonos.
  - Teléfonos `12345`, `1234`, `2001234567` y `30012345678` → `telefono_invalido`; `300 123 4567` → válido.
  - `respuestaDeRechazo` con cada motivo devuelve el código de § 2.2, S-BE-3; `hora_ambigua` → `R-06`.
  - Los cinco nombres de dato de `R-02`.

#### S-TEST-3 · Pruebas de seguridad de los rechazos

```yaml
id: S-TEST-3
title: Rechazos sin datos personales en registros, sin eco del texto, aislados por salón y solo para la dueña
layer: tests
files:
  create: [test/h3-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: procesador-rechazos
    type: code
    description: handler con dependencias en memoria y logger capturable
  - artifact_id: controles-rechazo
    type: code
    description: límite de largo y respuestas sin eco
  - artifact_id: external:security
    type: docs
    description: § 6.2 validación en el borde y errores sin detalle; § 2.3 aislamiento entre salones
produce:
  - artifact_id: suite-h3-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 30
risk: medium
```

| Caso | Prueba |
|---|---|
| Registros sin datos personales | Se capturan todas las líneas del logger y de métricas en AC-1 a AC-4. Ninguna contiene `Laura`, `Ana`, `tinte`, `corte`, `3000000101`, `+573000000101` ni `12345`. Sí contienen `salon_id`, `motivo` y, en AC-1, `dato_faltante: 'servicio'` |
| Sin eco del texto | Un nombre con texto raro (`<script>`, emojis) en un registro al que le falta el servicio → la respuesta es exactamente `R-02` y no incluye nada de lo escrito |
| Cita repetida aislada por salón | Dos salones en memoria. La dueña B envía la misma clienta, teléfono e inicio que una cita de A → `R-01` en B, no `R-05` |
| Solo la dueña recibe rechazos | Un registro incompleto desde `+573000000901` o desde un número de clienta → ninguna respuesta |
| Entrada larga | Un texto de 4.096 caracteres con forma de registro se rechaza en menos de 100 ms y no se guarda nada |

- **DoD:** `node --test` pasa completo.

### 2.5 Observability

#### S-OBS-1 · Registro y métrica de rechazos por motivo

```yaml
id: S-OBS-1
title: RegistroRechazado con motivo y dato_faltante en el registro, y métrica RegistrosRechazados
layer: observability
files:
  create: []
  modify: [src/procesador/procesador.mjs]
consume:
  - artifact_id: procesador-rechazos
    type: code
    description: rama de rechazo del Procesador
  - artifact_id: external:observability
    type: docs
    description: § 1.2 registros del Procesador (comando rechazado con motivo); § 2.2 panel de negocio "rechazos por motivo"; D12-4; D12-6
  - artifact_id: external:claude
    type: docs
    description: .build/reglas.md, métricas por EMF sin dimensiones
produce:
  - artifact_id: obs-rechazos
    type: code
    description: línea INFO RegistroRechazado {correlacion_id, salon_id, motivo, dato_faltante?, resultado:'rechazado:<motivo>'} y métrica EMF RegistrosRechazados = 1
estimated_minutes: 20
risk: low
```

- **Acciones:**
  1. El registro `RegistroRechazado` que ya existe suma `dato_faltante` cuando el motivo es `dato_faltante`. El valor es el nombre interno (`servicio`), no el texto de la respuesta.
  2. Se publica `RegistrosRechazados = 1` (`Count`) en cada rechazo, sin dimensiones. El desglose por motivo del panel de negocio se saca de los registros con `motivo`, no de la métrica (OQ-H3-3). Esta métrica no tiene alarma: un rechazo es una respuesta normal, no una falla.
  3. `respuesta_enviada` ya registra el `codigo` (`R-02` … `R-05`) y la latencia (`LatenciaRespuestaDueña`). No cambia.
  4. Un rechazo no publica `FallosGuardado` ni se registra como `ERROR`.
- **DoD:** S-TEST-1 comprueba la línea `RegistroRechazado` con `motivo` y la línea EMF de `RegistrosRechazados`. S-TEST-3 comprueba que no hay datos personales.

### 2.6 Security

#### S-SEC-1 · Controles de entrada y de respuesta en los rechazos

```yaml
id: S-SEC-1
title: Límite de largo en el intérprete, respuestas de rechazo sin eco ni detalle interno
layer: security
files:
  create: []
  modify: [src/interprete/registrar.mjs, src/procesador/respuestas.mjs]
consume:
  - artifact_id: interprete-rechazos
    type: code
    description: interpretarRegistrar
  - artifact_id: external:security
    type: docs
    description: § 6.2 (texto hasta 4.096 caracteres, teléfono según Inv-CIT-02, errores sin detalles internos), § 2.4 (sin retroceso catastrófico)
produce:
  - artifact_id: controles-rechazo
    type: code
    description: interpretarRegistrar corta la entrada a 4.096 caracteres; R-02 usa solo nombres fijos de dato; R-04 solo el día y la hora interpretados
estimated_minutes: 15
risk: low
```

- **Acciones:**
  1. **Defensa en el intérprete:** `interpretarRegistrar` trabaja sobre los primeros 4.096 caracteres. Hoy ese límite solo está en la ruta del canal emulado, y el webhook de Meta (H5) entrará por el mismo intérprete.
  2. Las expresiones nuevas de S-BE-1 son lineales: clases de caracteres con un solo cuantificador, sin grupos anidados con repetición.
  3. `R-02` solo usa uno de los cinco nombres fijos de dato. `R-04` y `R-05` solo usan `diaTexto` y `horaTexto` del inicio interpretado. Ninguna respuesta de rechazo repite nombre, servicio ni teléfono, ni incluye códigos de error internos.
  4. El texto del mensaje no se registra en ningún nivel (se mantiene de H2).
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ──┬──▶ S-SEC-1 ──┐
         │              │
S-BE-2 ──┴──▶ S-BE-3 ───┼──▶ S-OBS-1 ──▶ S-TEST-1
                        │
                        ├──▶ S-TEST-2
                        └──▶ S-TEST-3 (también necesita S-SEC-1)
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-BE-1 | — | S-BE-2 |
| S-BE-2 | — | S-BE-1 |
| S-BE-3 | S-BE-1, S-BE-2 | S-SEC-1 |
| S-SEC-1 | S-BE-1 | S-BE-3 |
| S-OBS-1 | S-BE-3 | S-TEST-2 |
| S-TEST-2 | S-BE-1, S-BE-2, S-BE-3 | S-OBS-1 |
| S-TEST-1 | S-BE-3, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-3, S-SEC-1 | S-TEST-1 |

No hay ciclos. Por riesgo va primero S-BE-1: la atribución del dato faltante es donde más puede fallar la historia, porque un dato mal atribuido le dice a la dueña algo falso. Total estimado: 230 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · falta un dato | S-TEST-1, S-TEST-2 | Sí, en el ambiente de prueba con el canal emulado |
| AC-2 · teléfono inválido | S-TEST-1, S-TEST-2 | Sí |
| AC-3 · día y hora que ya pasaron | S-TEST-1 | Sí (10/01/2020) |
| AC-4 · cita repetida | S-TEST-1, S-TEST-3 | Sí, con un día lejano distinto en cada corrida |
| VT · orden de las validaciones | S-TEST-1 | No: solo automatizada |
| VT · hora de hoy que ya pasó → `R-04` | S-TEST-1 | No: solo automatizada (depende del reloj) |
| VT · Inv-CIT-03 e Inv-CIT-04 | S-TEST-1, S-TEST-2 | En parte: AC-3 y AC-4 |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los artefactos de H2 que se modifican (intérprete, dominio, Procesador) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba.
2. `node --test` pasa completo, incluidas las suites de H1 y H2.
3. Las respuestas de las rutas cumplen api-contract § 10.
4. Hay un registro JSON por petición.
5. No hay ningún secreto en el código.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H3-1 | Cómo se nombra cada dato en `R-02` (el catálogo solo dice `{dato_faltante}` y la historia muestra "falta el servicio") | `el nombre de la clienta`, `el teléfono`, `el servicio`, `el día`, `la hora` | Sigue el ejemplo de la historia. Si el día o la hora están escritos pero no se entienden, la respuesta también dice "falta el día" o "falta la hora", porque el contrato usa `R-02` para los dos casos. Cambiar las palabras es editar un mapa de cinco entradas |
| OQ-H3-2 | Desde cuántos dígitos un trozo cuenta como teléfono | Desde 3 dígitos (antes 5), siempre que no se haya leído como hora | Así `1234` responde "el teléfono debe tener 10 dígitos" en vez de "falta el teléfono". Las horas sueltas (`3`, `15h`) se leen antes como hora, así que no se confunden |
| OQ-H3-3 | `RegistroRechazado`: ¿se guarda en el almacén de eventos? | No. Queda como registro `INFO` con `motivo` y `dato_faltante`, más la métrica `RegistrosRechazados` sin dimensiones | Los eventos del almacén cuelgan de una cita (RF-12) y el rechazo no crea ninguna. Las métricas sin dimensiones son la regla del ambiente, por eso el desglose por motivo del panel sale de los registros. Guardarlo después es agregar un `agregarEvento` con `cita_id` nulo y su clave de idempotencia |
| OQ-H3-4 | Mensaje con dos días, dos horas o dos teléfonos | Se responde `R-02` de ese dato ("falta el día", etc.) | El contrato no tiene un código para "sobra un dato" y no se puede adivinar cuál vale. **Costo:** el texto puede confundir ("falta el día" cuando escribió dos). Un mensaje propio sería un código nuevo en el contrato (reabrir Contratos) |
| OQ-H3-5 | Año en `R-04` para fechas de otro año (AC-3 usa 10/01/2020) | `dia_texto` sin año, como en el resto del catálogo: `vie 10/01` | Es el formato aprobado (plan-H2, OQ-H2-4). La historia solo exige "… ya pasó". Mostrar el año sería un cambio del contrato |
| OQ-H3-6 | Hora ambigua mientras no exista H4 | Sigue respondiendo `R-06` | `R-13` y la aclaración son de H4. Cambia en una sola línea de `respuestaDeRechazo` |
