# Ambiente base

## La plantilla elegida

**API sin servidor** (plantilla 4). Una API sin servidores que administrar: una función, una tabla de datos y su dirección web.

Tu diseño es un servicio que atiende WhatsApp sin pantallas propias ni servidores que administrar: funciones que reciben los mensajes, una cola ordenada para procesarlos, recordatorios programados a su hora exacta con un vigilante cada minuto y alarmas que avisan por correo. Esta plantilla trae justo eso. Quedan sin alarma propia la cola de mensajes fallidos y el aviso de acceso del equipo, porque la plantilla admite hasta 5 alarmas sobre lo que mide la aplicación.

## En qué se basa

- «TypeScript para todas las funciones, desplegadas como Lambdas y descritas con Terraform en la cuenta AWS del cliente» — [docs/adrs/ADR-001-usar-typescript-sobre-lambda-con-terraform.md](docs/adrs/ADR-001-usar-typescript-sobre-lambda-con-terraform.md)
- «números sin WhatsApp, interfaz web para la dueña y cualquier segmento distinto a salones solo con citas en Medellín» — [docs/RFC.md](docs/RFC.md)
- «Cola FIFO agrupada por teléfono del remitente, con un procesador idempotente por identificador de mensaje de Meta» — [docs/adrs/ADR-009-procesar-entrantes-por-cola-fifo-ordenada.md](docs/adrs/ADR-009-procesar-entrantes-por-cola-fifo-ordenada.md)
- «un vigilante cada minuto que envía los vencidos» — [docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md](docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md)
- «el procesador crea un evento programado de una sola ejecución por recordatorio, a la hora exacta y sin ventana flexible» — [docs/RFC.md](docs/RFC.md)
- «Tres alarmas: retraso máximo > 300 s en un minuto, recordatorios vencidos sin enviar durante 2 minutos y falta de latido del vigilante.» — [docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md](docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md)
- «Cada fallo genera su métrica y su alarma por correo» — [docs/adrs/ADR-004-acotar-reintentos-y-alertar-envios-fallidos.md](docs/adrs/ADR-004-acotar-reintentos-y-alertar-envios-fallidos.md)
- «Recordatorio 1 a las 18:00 (America/Bogotá) del día anterior» — [docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md](docs/adrs/ADR-003-programar-recordatorios-por-evento-exacto-con-vigilante.md)
- «credenciales de Meta, secreto de la aplicación y clave de seudonimización en Secrets Manager» — [docs/RFC.md](docs/RFC.md)
- «Los datos de una clienta pueden borrarse a solicitud» — [docs/RFC.md](docs/RFC.md)

## Secretos

- `token-meta`
- `secreto-app-meta`
- `token-verificacion`
- `clave-seudonimo`

Estos secretos se crean vacíos. Ponles el valor en tu cuenta de AWS, en Secrets Manager, antes de usar la aplicación con el servicio real.

También se crea una clave de prueba: la crea y la usa la plataforma para probar las entradas protegidas. No tienes que ponerle valor.

## Cola, tareas y alarmas

- Una cola ordenada: tu aplicación deja ahí trabajos que se hacen de uno en uno, en el orden en que llegaron. Si un trabajo falla 3 veces, se aparta en una cola de fallidos y se enciende una alarma.
- Una tarea que corre sola cada minuto.
- Tu aplicación puede programar tareas para que corran a una hora exacta. Se borran junto con el ambiente.

Alarmas sobre lo que mide tu aplicación:

- `retraso`: se enciende si el valor más alto de RetrasoEnvio es mayor que 300 durante 1 minuto. Si no llegan datos, no se enciende.
- `vencidos`: se enciende si el valor más alto de RecordatoriosVencidos es mayor que 0 durante 2 minutos seguidos. Si no llegan datos, no se enciende.
- `latido`: se enciende si la suma de Latido es menor que 1 durante 2 minutos seguidos. Si no llegan datos, también se enciende.
- `no-entregados`: se enciende si la suma de MensajesNoEntregados es mayor que 0 durante 1 minuto. Si no llegan datos, no se enciende.
- `fallos-guardado`: se enciende si la suma de FallosGuardado es mayor que 0 durante 1 minuto. Si no llegan datos, no se enciende.

Las alarmas avisan a un correo de …@gmail.com. AWS le manda a esa dirección un correo para confirmar: hasta que lo confirmes, no llega ningún aviso.

## Cuánto cuesta

Esta plantilla está dimensionada para costar como máximo 30 USD al mes en tu cuenta AWS. Lo paga tu cuenta.

## El plan de Terraform

Crea 33 recursos, no cambia ni borra nada.

> **Crea estos permisos:**
>
> - un rol para que la plataforma suba el código de tu aplicación (opos-base-dev-ggdgj87cfrt8-deploy)
> - un rol para que tu función guarde sus registros y use su tabla de datos (opos-base-dev-ggdgj87cfrt8-app-function)
> - un rol para que las tareas programadas llamen a tu función (opos-base-dev-ggdgj87cfrt8-programador)
> - los permisos de ese rol: cambiar el código de tu aplicación y nada más
> - los permisos de ese rol: escribir sus registros, leer y escribir su tabla, dejar y leer los mensajes de su cola y programar sus tareas a hora exacta
> - los permisos del rol de las tareas programadas: llamar a tu función y nada más
> - un permiso para que tu API llame a tu función (opos-base-dev-ggdgj87cfrt8-app)

---

Plan 15db37e59917 · preparado el 2026-12-01 13:33 UTC.
