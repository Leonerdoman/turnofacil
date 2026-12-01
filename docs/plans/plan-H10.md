# Plan ejecutable · H10 · La clienta se da de baja

**Date:** 2026-12-01
**Story:** docs/stories.md § H10
**Estimación:** 3 puntos
**Generado con:** tech-emergentes-story-to-plan · etapa 91 · sin preguntas a la persona (los datos faltantes se resolvieron con la opción más simple y quedan en § 5)

---

## 0. Resumen para quien revisa

- **Hoy (H1 a H9)** la clienta escribe "no más" o "stop" y el clasificador de H9 lo reconoce como `baja`, pero no pasa nada: la respuesta se guarda como no aplicada y queda un registro `baja_pendiente_h10`. El emisor de H8 ya lee el Contacto de clienta antes de enviar y, si estuviera `dada_de_baja`, dejaría el recordatorio `omitido_por_baja`; hoy nunca lo está. Al registrar una cita, `clienta_dada_de_baja` siempre es `false` y la dueña siempre recibe `R-01`.
- **Qué construye H10:**
  1. **Dar de baja el Contacto de clienta** (función pura `darDeBaja` + operación `marcarBaja` del Repositorio): `activa` → `dada_de_baja`, con `dada_de_baja_en`. Vale para el teléfono en todos los salones (RB-07).
  2. **Aplicar la baja en el Procesador**: reemplaza la rama `baja_pendiente_h10` de H9. Marca la baja, registra `ClientaDadaDeBaja` y le responde a la clienta con `R-20`. No cambia ninguna cita (Inv-CON-04).
  3. **Registrar una cita de una clienta dada de baja**: se consulta el contacto antes de guardar; la cita se guarda con `clienta_dada_de_baja_al_registrar = true`, **sin recordatorios ni tareas**, y la dueña recibe `R-01b`.
  4. **Recordatorios pendientes**: no se borran al darse de baja. El emisor (H8) los deja `omitido_por_baja` cuando les llega la hora, en cualquier salón (events.md: "quedarán `omitido_por_baja` al verificarse"). H10 solo lo prueba con dos salones (AC-5).
  5. **Motivo `baja` al cerrar**: `motivoSinConfirmar` (H9) también devuelve `baja` cuando la clienta se dio de baja después de registrar y no salió ningún recordatorio.
- **Se comprueba tras el despliegue:** AC-1 a AC-4, con el canal emulado y un número de clienta de prueba nuevo en cada corrida. **AC-5 se cubre solo con pruebas automatizadas** (reloj fijo y un segundo salón en memoria) que corren en la compuerta de pruebas antes de desplegar: el ambiente de prueba trae un solo salón y no deja adelantar el reloj.
- **Fuera de H10:** reactivar a la clienta (soporte, H12); avisar a la dueña en el momento de la baja (domain-model § 6, punto 5: no se modela).

---

## 1. Contexto cargado

### 1.1 Governance refs

- **PRD:** § 5 US-02, criterios 2.5 (baja con "no más"/"stop" y mensaje de confirmación), 2.9 (cita nueva de una clienta dada de baja: aviso a la dueña, sin recordatorios), 2.10 ("baja" y "para" no son baja), 2.11 (ningún salón envía recordatorios) · § 6 Seguridad (riesgo conocido de "baja" y "para") · § 9 validación legal pendiente.
- **RFC:** § 1.2 RF-07 (baja por teléfono en todos los salones, mensaje corto, sin más recordatorios), RF-05 (no sale si la clienta está dada de baja), RF-12 (historia) · flujo F5 · condición de la clienta (`lifecycle-condicion-clienta`): `activa` → `dada_de_baja`, volver a activa solo a mano (Decisión 5.7) · supuesto A1 (la respuesta de baja va dentro de la ventana de atención, sin plantilla) · A5 (la cita confirmada sigue confirmada).
- **ADRs aplicables:**
  - ADR-006 · la identidad sale del número remitente; el salón no interviene en la baja (es del teléfono).
  - ADR-007 · registros y eventos sin teléfono ni texto: `ClientaDadaDeBaja` solo con `telefono_seudonimo`; ningún mensaje de la clienta la reactiva.
  - ADR-008 · palabras de baja en lista configurable (ya existe en H9: `PALABRAS.baja`).
  - ADR-009 · un `mensaje_id` se aplica una sola vez; mensajes del mismo teléfono en orden.
  - ADR-005 · el contacto se lee y se escribe solo por el puerto `Repositorio`.
  - ADR-002 · `R-20` sale por `CanalWhatsApp.enviarTexto` (emulado en prueba, Meta después).
  - ADR-003 · los recordatorios ya programados no se tocan; el emisor verifica la condición justo antes de enviar.
- **Entidades del UL (domain-model):** Contacto de clienta (§ 3.5: `condicion`, `dada_de_baja_en`; Inv-CON-01 a 04; `darDeBaja()`, `estaDadaDeBaja()`) · Cita (`clienta_dada_de_baja_al_registrar`, § 3.2) · Recordatorio (`omitido_por_baja`, Inv-REC-04) · Respuesta de clienta (§ 3.6, Inv-CIT-06) · Palabra de baja, Baja, Mensaje de baja, Confirmación de guardado (§ 2.2) · RB-07, RB-08, RB-09, RB-13.
- **Endpoints del contract:**
  - § 3.3 respuestas de la clienta: clasificación `baja`, efecto `ClientaDadaDeBaja` + `R-20`; a la clienta solo se le responde la baja.
  - § 3.2 `R-01b` (cita guardada, clienta dada de baja) · § 3.1.1 comando Registrar y § 3.1.1.1 (tras la aclaración también puede salir `R-01b`).
  - § 4.1 `enviarTexto` con `codigo: 'R-20'` y `ReferenciaEnvio.tipo_mensaje = 'mensaje_baja'`.
  - § 4.2 `obtenerContacto` / `marcarBaja` (un solo contacto por teléfono).
  - § 6 `CondicionClienta`, `EstadoRecordatorio` (`omitido_por_baja`), `TipoMensaje` (`mensaje_baja`).
  - § 10.1 y § 10.2 canal emulado (enviar como clienta; leer lo enviado a la clienta y a la dueña).
- **Eventos (events.md):** § 2.2 `ClientaDadaDeBaja` (`telefono_seudonimo`, clave `ClientaDadaDeBaja:<respuesta_id>`, sin `salon_id` ni `cita_id`, en el historial del Contacto) · § 2.1 `CitaRegistrada.datos.clienta_dada_de_baja` y `recordatorios_programados` · `RecordatorioOmitido` (`motivo: clienta_dada_de_baja`) · `CitaQuedoSinConfirmar` (`motivo: baja`).
- **Controles de security:** § 8.1 Ley 1581 de 2012 (revocar la autorización = baja por chat) · § 1 tabla de datos (Contacto de clienta = PII) · § 3 STRIDE, elevación de privilegio (la clienta solo confirma, cancela o se da de baja; reactivar no existe por chat) · § 4.2 matriz de permisos ("Darse de baja": clienta ✅, vale en todos los salones; desconocido ❌) · § 6.3 minimización (RB-13).
- **Observabilidad requerida (observability-design):** D12-4 (`correlacion_id` = `mensaje_id`) · § 1.2 componente `procesador` · línea 153 (evento de negocio `ClientaDadaDeBaja`, panel de negocio) · § 2.2 panel: `ClientaDadaDeBaja` por semana y `CitaQuedoSinConfirmar` por `motivo`.
- **CLAUDE.md y `.build/reglas.md`:**
  - Código en `src/**/*.mjs`, sin dependencias de terceros; SDK de AWS solo con `import()` dinámico. No se toca `infra/`.
  - En pruebas no hay AWS: datos en memoria inyectados.
  - Métricas con alarma: solo `RetrasoEnvio`, `RecordatoriosVencidos`, `Latido`, `MensajesNoEntregados`, `FallosGuardado`.
  - Pruebas en `test/**/*.test.mjs` con `node:test` y `node:assert`; comando `node --test`.
- **Testing (precedencia de testing-governance):** no hay `.design/drivers.yaml`; `package.json` (`"test": "node --test"`) y CLAUDE.md declaran `node:test`. Se usa exactamente eso.

### 1.2 Lo que ya existe (de H1 a H9) y se reutiliza

| Pieza | Estado al empezar H10 |
|---|---|
| `src/interprete/respuesta-clienta.mjs` | `clasificarRespuesta` ya devuelve `baja` para "no más"/"stop" (con mayúsculas, tildes, signos o emojis detrás) y `no_entendida` para "baja" y "para" (H9) |
| `src/respuestas/aplicar-respuesta.mjs` | `atenderRespuesta` asocia la cita, guarda la respuesta y, para `baja`, registra `INFO` `baja_pendiente_h10` sin efecto (H9, S-BE-4 paso 6) |
| `src/procesador/procesador.mjs` | `noDuena()` reconoce a la clienta por su Contacto; `completarRegistro` guarda la cita, asegura el contacto (`siNoExiste`, nunca pisa una baja), programa recordatorios y cierre, registra `CitaRegistrada` con `clienta_dada_de_baja: false` |
| `src/procesador/respuestas.mjs` | Textos `R-01` … `R-13`; falta `R-01b` y `R-20` |
| `src/dominio/cita.mjs` | `registrarCita({ …, clienta_dada_de_baja })` ya recibe el parámetro (H2), hoy siempre `false`; `motivoSinConfirmar` (H9) |
| `src/dominio/recordatorio.mjs` | `decidirEnvio` ya devuelve `{ omitir: 'clienta_dada_de_baja' }` con contacto `dada_de_baja` (H8) |
| `src/recordatorios/emisor.mjs` | Lee el contacto antes de enviar y deja `omitido_por_baja` + `RecordatorioOmitido` (H8) |
| `src/recordatorios/programar.mjs` | `programarRecordatorios` (siempre guarda referencia de cita y programa el cierre, H9) |
| `src/datos/claves.mjs`, `repositorio.mjs` | `contacto(seudonimo)` = `CONTACTO#<seudónimo>` / `CONTACTO`; `asegurarContactoClienta`, `buscarContactoClienta` (H5) |
| `test/apoyo/h9.mjs` | `armarH9`: reloj fijo, programador en memoria, canal emulado, `responder(texto)` como clienta, `vistaDel(dia)` como dueña, `disparar`, `vigilar`, `registros`, `eventos` |

### 1.3 Lo que NO entra en H10

- Reactivación de la clienta y borrado de datos: H12 (soporte, sin ruta pública).
- Avisar a la dueña en el momento en que la clienta se da de baja: no lo pide el PRD (domain-model § 6, punto 5).
- Texto final de `R-20` y lista final de palabras de baja: dependen de la validación legal (domain-model § 6, punto 3; PRD § 9). Se usan los borradores del contrato.

---

## 2. Subtasks (vertical slice)

Capas: dominio, datos, Procesador (baja y registro), cierre, observabilidad, seguridad y pruebas. **Sin frontend:** TurnoFácil no tiene pantallas; la clienta escribe por WhatsApp y la dueña ve el efecto en la confirmación de guardado y en la vista por chat. **Sin migraciones:** la tabla es DynamoDB sin esquema; el Contacto ya existe (H5) y se le agregan atributos.

### 2.1 Dominio

#### S-BE-1 · Contacto de clienta: darDeBaja y estaDadaDeBaja (funciones puras)

```yaml
id: S-BE-1
title: darDeBaja({contacto, ahora}) y estaDadaDeBaja(contacto) en un módulo de dominio nuevo
layer: backend
files:
  create: [src/dominio/contacto.mjs]
  modify: []
consume:
  - artifact_id: external:domain
    type: docs
    description: § 3.5 Contacto de clienta (atributos, Inv-CON-01 a 04, operaciones), RB-07
  - artifact_id: external:story
    type: docs
    description: H10 AC-1, AC-2 y Verificación técnica
produce:
  - artifact_id: dominio-contacto
    type: code
    description: darDeBaja → {cambio:true, contacto} | {cambio:false, motivo:'ya_dada_de_baja'}; estaDadaDeBaja → boolean
estimated_minutes: 20
risk: medium
```

- **Acciones:**
  1. `darDeBaja({ contacto, telefono_seudonimo, ahora })`:
     - contacto `null` → crea `{ telefono_seudonimo, condicion: 'dada_de_baja', dada_de_baja_en: ahora, creado_en: ahora }` con `cambio: true` (OQ-H10-3).
     - `condicion === 'activa'` → copia con `condicion: 'dada_de_baja'` y `dada_de_baja_en: ahora`, `cambio: true`.
     - ya `dada_de_baja` → `{ cambio: false, motivo: 'ya_dada_de_baja' }` sin tocar `dada_de_baja_en` (Inv-CON-02).
  2. `estaDadaDeBaja(contacto)` → `contacto?.condicion === 'dada_de_baja'` (un contacto inexistente cuenta como activa).
  3. No hay ninguna función que pase a `activa`: la reactivación es de soporte (Inv-CON-03, H12).
- **DoD:** S-TEST-2 en verde; el módulo no importa nada de `src/datos`, `src/canal` ni `src/procesador`; ninguna función lee el reloj por su cuenta.

#### S-BE-2 · Motivo `baja` al cerrar la cita

```yaml
id: S-BE-2
title: motivoSinConfirmar devuelve baja también cuando los recordatorios quedaron omitido_por_baja y ninguno salió
layer: backend
files:
  create: []
  modify: [src/dominio/cita.mjs]
consume:
  - artifact_id: external:domain
    type: docs
    description: § 4 CitaQuedoSinConfirmar (motivo sin_respuesta | baja | no_entregable)
  - artifact_id: external:contract
    type: contract
    description: § 6 EstadoRecordatorio (omitido_por_baja)
produce:
  - artifact_id: motivo-baja
    type: code
    description: motivoSinConfirmar con la regla de baja completa
estimated_minutes: 15
risk: low
```

- **Acciones:**
  1. `baja` si ningún recordatorio quedó `enviado`/`enviado_tarde` **y** (`clienta_dada_de_baja_al_registrar` es `true` **o** al menos uno quedó `omitido_por_baja`). Las reglas de `no_entregable` y `sin_respuesta` de H9 siguen igual y se evalúan después (events.md § 2.1, OQ-H10-6).
- **DoD:** S-TEST-2 cubre los cuatro casos de motivo; la suite de H9 sigue en verde.

### 2.2 Database

#### S-DB-1 · marcarBaja en el puerto Repositorio e historial del contacto

```yaml
id: S-DB-1
title: marcarBaja(contacto, {version_esperada}) con escritura condicional y agregarEvento sin cita (historial del contacto)
layer: database
files:
  create: []
  modify: [src/datos/claves.mjs, src/datos/repositorio.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: external:contract
    type: contract
    description: § 4.2 obtenerContacto / marcarBaja (un solo contacto por teléfono)
  - artifact_id: external:adrs
    type: docs
    description: ADR-005 (escritura condicional), ADR-007 (solo seudónimo en claves y atributos)
produce:
  - artifact_id: repo-baja
    type: code
    description: marcarBaja → {ok, valor:'marcada'|'ya_dada_de_baja'} | {ok:false, error:{codigo:'error_almacen'}}; agregarEvento acepta cita_id null
estimated_minutes: 35
risk: medium
```

- **Diseño de claves:**

| Ítem | `pk` | `sk` | Contenido |
|---|---|---|---|
| Contacto de clienta (existe desde H5) | `CONTACTO#<telefono_seudonimo>` | `CONTACTO` | `telefono_seudonimo`, `condicion`, `creado_en`, **nuevos:** `dada_de_baja_en`, `version` |
| Evento sin cita (nuevo) | `CONTACTO#<telefono_seudonimo>` | `EVT#<ocurrido_en>#<evento_id>` | sobre común de events.md § 1.1 con `salon_id: null`, `cita_id: null` |

- **Acciones:**
  1. `marcarBaja(contacto)`: `put` con condición "no existe **o** `condicion = 'activa'`" (o `siVersion` si el ítem tiene `version`; los contactos de H5 no la tienen y se tratan como `version: 0`). Si la condición falla porque ya está `dada_de_baja` → `ok` con `valor: 'ya_dada_de_baja'`. Así dos "stop" seguidos no generan dos bajas.
  2. `buscarContactoClienta` (H5) devuelve también `dada_de_baja_en`. Se mantiene el nombre de H5; equivale a `obtenerContacto` del contrato.
  3. `agregarEvento`: si `cita_id` es `null` y trae `telefono_seudonimo`, se guarda en el historial del contacto (clave de la tabla). Idempotente por `clave_idempotencia` igual que hoy.
  4. `asegurarContactoClienta` (H5) no cambia: sigue con `siNoExiste`, nunca pisa una baja.
  5. Ningún atributo nuevo lleva teléfono, nombre ni texto (OQ-H10-4).
- **DoD:** batería del puerto en memoria: marcar una activa → `marcada`; marcar dos veces → `ya_dada_de_baja` sin cambiar `dada_de_baja_en`; marcar sin contacto previo lo crea; `asegurarContactoClienta` después de una baja no la pisa; evento sin cita queda en el historial del contacto; `tabla.fallar = true` → `error_almacen`.

### 2.3 Backend

#### S-BE-3 · Aplicar la baja (Procesador)

```yaml
id: S-BE-3
title: La respuesta baja marca el contacto, registra ClientaDadaDeBaja y responde R-20; no cambia ninguna cita
layer: backend
files:
  create: [src/respuestas/aplicar-baja.mjs]
  modify: [src/respuestas/aplicar-respuesta.mjs, src/procesador/respuestas.mjs]
consume:
  - artifact_id: dominio-contacto
    type: code
    description: darDeBaja
  - artifact_id: repo-baja
    type: code
    description: buscarContactoClienta, marcarBaja, agregarEvento sin cita
  - artifact_id: external:contract
    type: contract
    description: § 3.3 efecto de baja y R-20; § 4.1 enviarTexto con tipo_mensaje mensaje_baja
  - artifact_id: external:story
    type: docs
    description: H10 AC-1, AC-3, AC-4
produce:
  - artifact_id: aplicar-baja
    type: code
    description: aplicarBaja({mensaje, telefono_seudonimo}) → {resultado:'dada_de_baja'|'ya_dada_de_baja', r20_enviado}
estimated_minutes: 45
risk: high
```

- **Acciones:**
  1. En `atenderRespuesta`, la rama `baja` (hoy `baja_pendiente_h10`) llama a `aplicarBaja`. La asociación de cita y el guardado de la respuesta de H9 siguen igual: la respuesta queda con `clasificacion: 'baja'`, `aplicada: false`, `motivo: 'baja'` porque la cita no cambia (Inv-CON-04, Inv-CIT-06).
  2. `aplicarBaja`: `buscarContactoClienta` → `darDeBaja` → `marcarBaja`.
     - `marcada`: `agregarEvento` `ClientaDadaDeBaja` con `telefono_seudonimo`, `salon_id: null`, `cita_id: null`, `causado_por = mensaje_id`, clave `ClientaDadaDeBaja:<mensaje_id>`.
     - `ya_dada_de_baja`: sin evento nuevo; registro `INFO` `baja_repetida` (OQ-H10-2).
  3. En los dos casos se envía `R-20` con `canal.enviarTexto({ destino: telefono_remitente, codigo: 'R-20', texto, referencia: { salon_id: null, tipo_mensaje: 'mensaje_baja' } })` **después** de guardar la baja. El destino es siempre el número remitente, nunca un teléfono leído del texto.
  4. Agregar a `respuestas.mjs`: `R-20` = `Listo, no te enviaremos más recordatorios de ningún salón que use TurnoFácil.` (texto exacto del contrato § 3.3).
  5. Fallas:
     - leer o marcar el contacto falla → `ERROR` `fallo_almacen`, `FallosGuardado = 1`, `ok: false` para que la cola reintente (mismo criterio que OQ-H9-5); no se envía `R-20`.
     - `enviarTexto` falla → `ERROR` `fallo_envio_r20`; la baja queda hecha y no se reintenta el mensaje (OQ-H10-5).
  6. No se tocan citas, recordatorios ni tareas programadas: el emisor las omitirá al verificarse (OQ-H10-1).
  7. "baja" y "para" siguen siendo `no_entendida` (H9): sin respuesta y sin cambio en el contacto (AC-3).
- **DoD:** S-TEST-1 (AC-1, AC-3, AC-4) y S-TEST-3 en verde; las suites de H9 siguen en verde salvo la aserción de `baja_pendiente_h10`, que se reemplaza por la de H10.

#### S-BE-4 · Registrar una cita de una clienta dada de baja (Procesador)

```yaml
id: S-BE-4
title: completarRegistro consulta el contacto, guarda la cita con clienta_dada_de_baja_al_registrar, no programa recordatorios y responde R-01b
layer: backend
files:
  create: []
  modify: [src/procesador/procesador.mjs, src/procesador/respuestas.mjs, src/recordatorios/programar.mjs]
consume:
  - artifact_id: dominio-contacto
    type: code
    description: estaDadaDeBaja
  - artifact_id: repo-baja
    type: code
    description: buscarContactoClienta con condición
  - artifact_id: external:contract
    type: contract
    description: § 3.2 R-01b; § 3.1.1 y § 3.1.1.1 (también tras la aclaración de hora)
  - artifact_id: external:domain
    type: docs
    description: RB-07 (citas nuevas sin recordatorios), Agenda → Recordatorios (consulta de condición)
produce:
  - artifact_id: registro-con-baja
    type: code
    description: completarRegistro con R-01 | R-01b según la condición del contacto
estimated_minutes: 40
risk: medium
```

- **Acciones:**
  1. En `completarRegistro` (camino directo y tras la aclaración de H4), **antes** de `registrarCita`: `buscarContactoClienta(seudonimo(telefono_clienta))` y `estaDadaDeBaja`. Si la lectura falla → se toma como activa y se registra `WARN` `contacto_no_leido` (OQ-H10-7): el emisor vuelve a verificar antes de enviar, así que no sale ningún recordatorio de más.
  2. `registrarCita({ …, clienta_dada_de_baja })` con el valor leído; la cita guarda `clienta_dada_de_baja_al_registrar`.
  3. En `programarRecordatorios`: si `cita.clienta_dada_de_baja_al_registrar` es `true`, no guarda recordatorios ni crea tareas `rec-…`; **sí** guarda la referencia de la cita y programa `cierre-<cita_id>` (H9), para que la cita se cierre en `sin_confirmar` con `motivo: 'baja'`.
  4. `CitaRegistrada` con `clienta_dada_de_baja: true` y `recordatorios_programados: []`.
  5. Agregar a `respuestas.mjs`: `R-01b` = `Listo ✅ Cita guardada: {clienta} · {servicio} · {dia_texto} · {hora_texto}. Ojo: esta clienta pidió no recibir mensajes, así que no le enviaremos recordatorios.` (contrato § 3.2), con el mismo formato de día y hora que `R-01`.
  6. Una cita repetida (`R-05`) no cambia: la validación de duplicada va antes y no depende de la baja.
- **DoD:** S-TEST-1 (AC-2, AC-3 y el caso de aclaración) en verde; las suites de H2 a H4 siguen en verde (con contacto activo la respuesta sigue siendo `R-01`).

### 2.4 Frontend

No aplica: TurnoFácil no tiene pantallas. La clienta escribe por WhatsApp; la dueña ve el aviso en la confirmación de guardado (`R-01b`) y la cita en la vista por chat (H7), que no cambia.

### 2.5 Tests

Herramienta: `node:test` y `node:assert`, comando `node --test`, archivos `test/**/*.test.mjs` (CLAUDE.md, `package.json`). Sin AWS: se reutiliza `armarH9` desde un apoyo nuevo `test/apoyo/h10.mjs` que agrega `sembrarSegundoSalon()` (dueña `+573000000002`, "Salón Dos de Prueba", solo en memoria) y `registrarComo(duena, texto)`. Fechas fijas.

#### S-TEST-1 · Criterios de aceptación

```yaml
id: S-TEST-1
title: AC-1 a AC-5 con reloj fijo, canal emulado y dos salones en memoria, recorriendo el handler completo
layer: tests
files:
  create: [test/h10-baja.test.mjs, test/apoyo/h10.mjs]
  modify: []
consume:
  - artifact_id: aplicar-baja
    type: code
    description: baja por el canal emulado
  - artifact_id: registro-con-baja
    type: code
    description: R-01b y cita sin recordatorios
  - artifact_id: motivo-baja
    type: code
    description: motivo del cierre
  - artifact_id: obs-baja
    type: code
    description: registros y eventos
  - artifact_id: external:story
    type: docs
    description: H10 AC-1 a AC-5 y Verificación técnica
produce:
  - artifact_id: suite-h10-funcional
    type: test
    description: pruebas G-W-T que pasan con node --test
estimated_minutes: 70
risk: medium
```

Reloj base: martes 1 de diciembre de 2026. Dueña `+573000000001` del "Salón de Prueba TurnoFácil"; segunda dueña `+573000000002`; clientas `+573000000160` en adelante, una nueva por caso. Cita base: `Cita: Laura Gómez, 3000000160, tinte, 05/12/2026, 3:00 pm`.

| Caso | Given / When / Then en la prueba |
|---|---|
| AC-1 · baja y confirmación | Cita registrada · la clienta escribe `No más!!` → recibe exactamente `R-20` (un solo mensaje en su lista de enviados, `tipo_mensaje: 'mensaje_baja'`) · contacto `dada_de_baja` con `dada_de_baja_en` = reloj · evento `ClientaDadaDeBaja` con `telefono_seudonimo` · la cita sigue `guardada` |
| AC-1 · variantes | `stop`, `STOP 🙏`, `No mas`, `no más.` → baja con `R-20` |
| AC-2 · cita nueva avisa a la dueña | La clienta escribió `STOP` · la dueña registra otra cita para ese número el 12/12/2026 → recibe `R-01b` completo ("… Ojo: esta clienta pidió no recibir mensajes, así que no le enviaremos recordatorios.") · la cita tiene `clienta_dada_de_baja_al_registrar: true` · 0 recordatorios guardados y 0 tareas `rec-…`; sí existe `cierre-<cita_id>` · `CitaRegistrada` con `clienta_dada_de_baja: true` y `recordatorios_programados: []` |
| AC-2 · tras la aclaración | Clienta dada de baja · la dueña registra a las `8` y responde `noche` → `R-01b` con "8:00 p. m." |
| AC-3 · "baja" y "para" no dan de baja | Cita registrada para una clienta nueva · escribe `baja` y luego `para` → su lista de enviados queda vacía · contacto sigue `activa` · dos `RespuestaNoEntendida` · la dueña registra otra cita para ese número → `R-01` que termina en "Le enviaremos los recordatorios." |
| AC-4 · queda en "Sin confirmar" | Cita registrada · la clienta escribe `stop` · `Vista 05/12/2026` → `R-10` con la cita en "Sin confirmar" y "Confirmadas" en "— ninguna" |
| AC-4 · confirmada sigue confirmada | Recordatorio 1 enviado, la clienta responde `sí` y luego `stop` → la cita sigue `confirmada` y aparece en "Confirmadas" (Inv-CON-04, A5) |
| **AC-5 · ningún salón envía recordatorios (solo automatizado)** | Clienta `+573000000170` con una cita el 05/12/2026 15:00 en el salón 1 y otra el 05/12/2026 18:00 en el salón 2, registradas **antes** de la baja (cada una con sus dos recordatorios programados) · la clienta escribe `stop` · reloj `2026-12-04T18:00:00-05:00`, se disparan las tareas `rec-…-dia_antes` de las dos citas; reloj 13:00 y 16:00 del 05/12, las de `dos_horas_antes` → los 4 recordatorios quedan `omitido_por_baja`, 4 eventos `RecordatorioOmitido` con `motivo: 'clienta_dada_de_baja'`, y la lista de enviados de la clienta solo tiene `R-20` |
| AC-5 · por el vigilante | Mismo escenario con las tareas perdidas: `vigilar()` a las 18:01 del 04/12 → los recordatorios vencidos quedan `omitido_por_baja`, ningún envío |
| AC-5 · cita registrada después de la baja | La clienta dada de baja recibe una cita nueva en el salón 2 → no hay recordatorios que disparar; al pasar el día y el inicio, la lista de enviados sigue solo con `R-20` |
| VT · cierre con motivo baja | En AC-5, al llegar las 15:00 del 05/12 → `CitaCerrada` (`sin_confirmar`) y `CitaQuedoSinConfirmar` con `motivo: 'baja'`; lo mismo para la cita de AC-2 |
| VT · baja repetida | `stop` dos veces (dos `mensaje_id`) → dos `R-20`, un solo `ClientaDadaDeBaja`, registro `baja_repetida` |
| VT · idempotencia | El mismo `mensaje_id` con `stop` procesado dos veces → un solo `R-20` y un solo evento |
| VT · sin reactivación por chat | Clienta dada de baja escribe `sí`, `confirmo` u `hola` → sigue `dada_de_baja` |
| VT · RF-12 | `eventos()` del contacto tiene `ClientaDadaDeBaja`; los de cada cita tienen `RecordatorioOmitido` y `CitaQuedoSinConfirmar` con su motivo |

- **DoD:** `node --test` pasa completo, incluidas las suites de H1 a H9.

#### S-TEST-2 · Pruebas unitarias

```yaml
id: S-TEST-2
title: Tablas de casos de darDeBaja, estaDadaDeBaja, motivoSinConfirmar y batería de marcarBaja
layer: tests
files:
  create: [test/dominio-contacto.test.mjs]
  modify: [test/dominio-cita.test.mjs, test/repositorio-memoria.test.mjs]
consume:
  - artifact_id: dominio-contacto
    type: code
    description: funciones puras
  - artifact_id: motivo-baja
    type: code
    description: función pura
  - artifact_id: repo-baja
    type: code
    description: operaciones del puerto
produce:
  - artifact_id: suite-h10-unitarias
    type: test
    description: pruebas unitarias que pasan con node --test
estimated_minutes: 25
risk: low
```

- `darDeBaja`: contacto activo, contacto ya dado de baja (no cambia `dada_de_baja_en`), contacto `null`.
- `estaDadaDeBaja`: activa, dada de baja, `null`.
- `motivoSinConfirmar`: baja al registrar sin envíos; activa al registrar con todos `omitido_por_baja`; uno `enviado` y luego `omitido_por_baja` → `sin_respuesta`; todos `no_entregable` → `no_entregable`.
- Batería de `marcarBaja` descrita en S-DB-1.
- **DoD:** `node --test` pasa completo.

#### S-TEST-3 · Pruebas de seguridad

```yaml
id: S-TEST-3
title: Solo el número remitente se da de baja, R-20 solo a ese número, nada se reactiva por chat y no hay datos personales en registros ni eventos
layer: tests
files:
  create: [test/h10-seguridad.test.mjs]
  modify: []
consume:
  - artifact_id: aplicar-baja
    type: code
    description: Procesador con logger capturable
  - artifact_id: controles-baja
    type: code
    description: controles de S-SEC-1
  - artifact_id: external:security
    type: docs
    description: § 3 STRIDE, § 4.2 matriz de permisos, § 6.3 minimización, § 8.1 Ley 1581
produce:
  - artifact_id: suite-h10-seguridad
    type: test
    description: pruebas de seguridad que pasan con node --test
estimated_minutes: 25
risk: medium
```

| Caso | Prueba |
|---|---|
| Baja de otro número por el texto | La clienta A escribe `stop 3000000171` → no es `baja` (texto extra que no es emoji): sin cambio; y `stop` desde A nunca cambia el contacto de B |
| Número desconocido | `stop` desde un número sin citas ni contacto → nada guardado ni enviado (matriz § 4.2: desconocido ❌) |
| La dueña escribe `stop` | Va por el camino de la dueña (`R-06`); no se crea contacto ni baja para su número |
| R-20 solo al remitente | En todos los casos `R-20` va al número que escribió; la dueña no recibe nada por la baja |
| Sin reactivación por chat | Tras la baja, ningún texto de la clienta la devuelve a `activa` (Inv-CON-03) |
| Sin datos personales | Ninguna línea capturada, evento ni ítem nuevo contiene el teléfono, el nombre, el servicio ni el texto escrito (`No más!!`); sí `mensaje_id`, `telefono_seudonimo`, `clasificacion` |

- **DoD:** `node --test` pasa completo.

### 2.6 Observability

#### S-OBS-1 · Registros y eventos de la baja

```yaml
id: S-OBS-1
title: Registros del procesador con correlacion_id y evento ClientaDadaDeBaja con su clave de idempotencia
layer: observability
files:
  create: []
  modify: [src/respuestas/aplicar-baja.mjs, src/procesador/procesador.mjs]
consume:
  - artifact_id: aplicar-baja
    type: code
    description: ramas de la baja
  - artifact_id: registro-con-baja
    type: code
    description: rama R-01b
  - artifact_id: external:observability
    type: docs
    description: D12-4, § 1.2 componente procesador, eventos de negocio (línea 153), panel § 2.2
produce:
  - artifact_id: obs-baja
    type: code
    description: líneas de registro JSON y evento de dominio
estimated_minutes: 20
risk: low
```

- **Acciones:**
  1. Procesador (`componente: 'procesador'`, `correlacion_id = mensaje_id`): línea `ClientaDadaDeBaja` con `telefono_seudonimo`, `resultado` (`dada_de_baja` | `ya_dada_de_baja`), `r20_enviado`, `duracion_ms`; `baja_repetida` en `INFO`; `fallo_envio_r20` y `fallo_almacen` en `ERROR`.
  2. Registro de cita: la línea existente de `CitaRegistrada` agrega `clienta_dada_de_baja` y `codigo_respuesta` (`R-01` | `R-01b`).
  3. El envío de `R-20` por el canal emulado deja el mismo registro que los reales con prefijo `emu.` (H1, D12-6).
  4. Métricas: solo `FallosGuardado = 1` cuando no se puede marcar la baja. El panel de negocio cuenta `ClientaDadaDeBaja` por semana desde los eventos; no se publica una métrica nueva sin alarma (OQ-H10-8).
- **DoD:** S-TEST-1 comprueba los registros y el evento; S-TEST-3 comprueba que no tienen datos personales.

### 2.7 Security

#### S-SEC-1 · Controles de la baja

```yaml
id: S-SEC-1
title: Identidad por número remitente, baja sin reactivación por chat, R-20 solo al remitente, minimización
layer: security
files:
  create: []
  modify: [src/respuestas/aplicar-baja.mjs, src/respuestas/aplicar-respuesta.mjs]
consume:
  - artifact_id: aplicar-baja
    type: code
    description: flujo de la baja
  - artifact_id: external:security
    type: docs
    description: § 3 STRIDE (elevación de privilegio), § 4.2 matriz, § 6.3 minimización, § 8.1 Ley 1581
produce:
  - artifact_id: controles-baja
    type: code
    description: controles activos de autorización, integridad y minimización
estimated_minutes: 15
risk: medium
```

- **Acciones:**
  1. **Authorization (§ 4.2):** solo un remitente clasificado como `clienta` llega a `aplicarBaja`; la dueña y los desconocidos nunca. El seudónimo sale del número remitente (ADR-006); el texto nunca aporta teléfonos.
  2. **Elevation of privilege (§ 3):** no existe ningún camino por chat que pase a `activa`; la única escritura del contacto en H10 es `marcarBaja`, con condición que nunca baja de `dada_de_baja` a `activa`.
  3. **Information disclosure:** `R-20` no menciona salones, citas ni nombres; el evento y los registros llevan solo `telefono_seudonimo` (ADR-007, RB-13); la respuesta guardada no guarda el texto (OQ-H9-3).
  4. **Ley 1581 (§ 8.1):** la baja revoca la autorización para mensajes en todos los salones y es inmediata para envíos futuros: el emisor la verifica antes de cada envío. Texto de `R-20` y palabras sujetos a la validación legal.
- **DoD:** S-TEST-3 en verde.

---

## 3. Dependencias entre subtasks

```
S-BE-1 ──┬──────────────▶ S-BE-3 (aplicar baja) ──┬──▶ S-SEC-1
S-DB-1 ──┼──────────────▶                         ├──▶ S-OBS-1 ◀── S-BE-4
         └──────────────▶ S-BE-4 (registro R-01b) ┘
S-BE-2 (motivo baja)
S-BE-3, S-BE-4, S-BE-2, S-OBS-1 ──▶ S-TEST-1
S-BE-1, S-BE-2, S-DB-1          ──▶ S-TEST-2
S-BE-3, S-SEC-1                 ──▶ S-TEST-3
```

| Subtask | Depende de | Puede ir en paralelo con |
|---|---|---|
| S-BE-1 | — | S-BE-2, S-DB-1 |
| S-BE-2 | — | S-BE-1, S-DB-1 |
| S-DB-1 | — | S-BE-1, S-BE-2 |
| S-BE-3 | S-BE-1, S-DB-1 | S-BE-4 |
| S-BE-4 | S-BE-1, S-DB-1 | S-BE-3 |
| S-SEC-1 | S-BE-3 | S-OBS-1 |
| S-OBS-1 | S-BE-3, S-BE-4 | S-SEC-1 |
| S-TEST-2 | S-BE-1, S-BE-2, S-DB-1 | S-BE-3, S-BE-4 |
| S-TEST-1 | S-BE-2, S-BE-3, S-BE-4, S-OBS-1 | S-TEST-3 |
| S-TEST-3 | S-BE-3, S-SEC-1 | S-TEST-1 |

Sin ciclos. Por riesgo va primero S-BE-3: si la baja no se guarda, la clienta sigue recibiendo mensajes que pidió no recibir (Ley 1581). Total estimado: 325 minutos.

**Cobertura por criterio**

| Criterio | Prueba automatizada | ¿Se comprueba tras el despliegue? |
|---|---|---|
| AC-1 · baja y confirmación | S-TEST-1 | **Sí.** Con el canal emulado y un número de clienta de prueba nuevo: la dueña registra una cita, la clienta escribe "No más!!" y su lista de enviados muestra `R-20` |
| AC-2 · cita nueva avisa a la dueña | S-TEST-1 (también tras la aclaración) | **Sí.** Tras el "STOP", la dueña registra otra cita y recibe `R-01b` |
| AC-3 · "baja" y "para" no dan de baja | S-TEST-1 | **Sí.** La lista de enviados de la clienta queda vacía y la dueña recibe `R-01` normal en la cita siguiente |
| AC-4 · las citas quedan en "Sin confirmar" | S-TEST-1 (y la confirmada sigue confirmada) | **Sí.** La dueña pide la vista del día y la cita aparece en "Sin confirmar" |
| AC-5 · ningún salón envía recordatorios | S-TEST-1 (dos salones en memoria, tareas y vigilante, reloj fijo) | **No.** Hay que esperar a la hora de los recordatorios y tener un segundo salón; el ambiente de prueba trae un solo salón y no deja adelantar el reloj. Lo cubren las pruebas automatizadas, que corren en la compuerta de pruebas antes de desplegar |
| VT · baja repetida, idempotencia, motivo `baja`, RF-12 | S-TEST-1, S-TEST-2 | No |
| VT · solo el remitente, sin reactivación, sin datos personales | S-TEST-3 | No |

---

## 4. Hand-off a task-dependency-analyzer

Cada subtask declara `id`, `layer`, `files`, `consume` y `produce` con `artifact_id` únicos en este plan, más `estimated_minutes` y `risk`. Los insumos externos usan el prefijo `external:` (`external:contract`, `external:domain`, `external:adrs`, `external:observability`, `external:security`, `external:claude`, `external:story`). Los archivos de H1 a H9 que se modifican (Procesador, respuestas, aplicar-respuesta, Cita, programación, repositorio, claves) se tratan como código existente, no como dependencias de este plan. El plan es procesable por TDA para armar el DAG.

Definición de terminado de la historia (`.build/reglas.md`):

1. Cada AC tiene al menos una prueba (AC-5 solo con pruebas automatizadas).
2. `node --test` pasa completo, incluidas las suites de H1 a H9.
3. La baja cumple api-contract § 3.3 (clasificación, `R-20`, sin cambio de citas) y la confirmación de guardado § 3.2 (`R-01b`).
4. Hay un registro JSON por mensaje procesado.
5. No hay ningún secreto en el código ni en las pruebas.

---

## 5. Decisiones tomadas sin consulta y preguntas abiertas

Nadie podía responder durante esta etapa. En cada punto se tomó la opción más simple, y todos se pueden revisar.

| ID | Tema | Decisión tomada | Por qué / costo de cambiarla |
|---|---|---|---|
| OQ-H10-1 | Recordatorios ya programados al darse de baja | No se tocan: el emisor y el vigilante los dejan `omitido_por_baja` cuando les llega la hora | events.md lo define así ("quedarán `omitido_por_baja` al verificarse") y el emisor de H8 ya lo hace. Recorrer las citas de todos los salones exigiría un índice por teléfono. **Costo:** las tareas programadas igual se ejecutan (y no envían nada) |
| OQ-H10-2 | La clienta ya dada de baja vuelve a escribir "stop" | Se le responde `R-20` otra vez, sin un segundo `ClientaDadaDeBaja` | Le confirma lo que pidió y evita que el panel cuente bajas dobles. Un mensaje más dentro de la ventana de atención; dejar de responder es una línea |
| OQ-H10-3 | Clienta reconocida sin Contacto (citas anteriores a H5) | `marcarBaja` crea el contacto ya `dada_de_baja` | Garantiza que la baja quede guardada. En el ambiente de prueba solo hay datos sintéticos |
| OQ-H10-4 | El Contacto guarda el teléfono en claro (domain-model § 3.5 lo usa como identidad) | No: se sigue identificando por `telefono_seudonimo`, como en H5 | Minimización (ADR-007, security § 6.3). Soporte (H12) recibe el teléfono y calcula el seudónimo con la misma clave HMAC. Guardarlo exige reabrir Seguridad |
| OQ-H10-5 | Falla el envío de `R-20` | Se registra `ERROR` y no se reintenta; la baja queda hecha | Lo importante para la clienta y para la Ley 1581 es que no lleguen más mensajes. Reintentar el texto exigiría una cola de envíos de texto que hoy no existe |
| OQ-H10-6 | Motivo del cierre cuando la clienta se dio de baja después de registrar | `baja` si ningún recordatorio salió y alguno quedó `omitido_por_baja` | events.md define `baja` como "estaba dada de baja y no salió ningún recordatorio"; H9 solo miraba la condición al registrar. Una regla en una función pura |
| OQ-H10-7 | No se puede leer el contacto al registrar una cita | Se toma como activa y responde `R-01` | No se pierde la cita; el emisor vuelve a verificar la condición antes de enviar, así que no sale ningún recordatorio de más. **Costo:** en ese caso raro la dueña no ve el aviso de baja |
| OQ-H10-8 | Métrica de bajas | Solo evento y registro; ninguna métrica nueva | En este ambiente solo 5 métricas tienen alarma; el panel cuenta bajas por semana desde los eventos |
| OQ-H10-9 | `ReferenciaEnvio.salon_id` del mensaje de baja | `null` (`tipo_mensaje: 'mensaje_baja'`) | La baja es del teléfono, no de un salón (events.md: `ClientaDadaDeBaja` no lleva `salon_id`). Si el adaptador de Meta exigiera un salón, se usaría el de la cita asociada |
| OQ-H10-10 | Un número que no es clienta escribe "stop" | Sin efecto ni respuesta | Matriz de permisos (security § 4.2: desconocido ❌) y api-contract § 3. Riesgo legal bajo: ese número no recibe recordatorios. Cambiarlo es abrir la rama del desconocido |
| OQ-H10-11 | Texto de `R-20` y palabras de baja | Borradores del contrato tal cual, `[ASUNCIÓN SIN EVIDENCIA]` | Sujetos a la validación legal (domain-model § 6, punto 3; PRD § 9). Son configuración (ADR-008) |
