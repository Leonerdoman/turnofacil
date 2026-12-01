# Ambiente base de la plantilla 4 (API sin servidor): una API HTTP, una
# función y una tabla. Es fijo: la plataforma solo cambia el código de la
# función, con el rol de despliegue, desde la compuerta y el rollback. Lo que
# varía entre proyectos va en variables (retención, recuperación, permisos,
# zona horaria, secretos, clave de prueba, cola, tareas programadas y alarmas),
# nunca en el texto de estos archivos.

data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  env        = "${var.stage}-${var.suffix}"
  name       = "opos-base-${local.env}-app"

  # Piezas opcionales (#121). El grupo de tareas y el rol del programador
  # existen si hay tarea periódica o tareas a hora exacta.
  con_programador = var.schedule_minutes > 0 || var.exact_schedules
  # Solo si hay o no hay correo: el correo en sí no sale en el plan.
  con_avisos = nonsensitive(var.alert_email != "")
  # El ARN de la función armado a mano: leerlo de aws_lambda_function.app
  # dentro de su propio environment crea un ciclo.
  funcion_arn      = "arn:aws:lambda:${var.region}:${local.account_id}:function:${local.name}"
  metricas_espacio = "opos/${local.env}"

  # Código inicial: responde 404 hasta que se verifique la primera historia.
  # Por debajo de 500, para que el rollback a este código lo dé por vivo.
  # El mismo texto va en initialArtifact, con la ruta relativa a la raíz del paquete.
  placeholder_file = "index.mjs"
  placeholder_code = "export const handler = async () => ({ statusCode: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'sin implementar' }) });\n"

  # El zip va hecho en esta carpeta, no con data "archive_file": un archivo que
  # se escribe durante el plan no viaja en el plan guardado (spike de la cuenta
  # AWS, R10). Es el mismo que el de la plantilla 5 (mismo código, mismo
  # hacer-zips.mjs). Su sha256 queda escrito aquí, así que infra_sha también lo
  # cubre; si cambia placeholder_code, el README dice cómo rehacerlo.
  placeholder_zip        = "${path.module}/placeholder.zip"
  placeholder_zip_sha256 = "c0cc1944e170e2e50ee95c658f15a04a921fb2d7fadff2f2466b6284b47a043c"
}

# --- Datos ---------------------------------------------------------------------

resource "aws_dynamodb_table" "app" {
  name         = local.name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }

  point_in_time_recovery {
    enabled = var.point_in_time_recovery
  }
}

# --- Función -------------------------------------------------------------------

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "function" {
  name                 = "${local.name}-function"
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume.json
  permissions_boundary = var.permissions_boundary
}

data "aws_iam_policy_document" "function" {
  statement {
    actions = concat(
      ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"],
      var.allow_delete_item ? ["dynamodb:DeleteItem"] : [],
    )
    resources = [aws_dynamodb_table.app.arn]
  }
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.function.arn}:*"]
  }

  # Leer los secretos del producto y la clave de prueba. Sin secretos, no existe.
  dynamic "statement" {
    for_each = length(var.secrets) > 0 || var.test_key ? [1] : []
    content {
      actions = ["secretsmanager:GetSecretValue"]
      resources = concat(
        [for s in aws_secretsmanager_secret.producto : s.arn],
        aws_secretsmanager_secret.clave_prueba[*].arn,
      )
    }
  }

  # Enviar a la cola de entrada y lo que exige su conexión con la función.
  # Nada sobre la cola de fallidos.
  dynamic "statement" {
    for_each = var.queue ? [1] : []
    content {
      actions   = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
      resources = [aws_sqs_queue.entrada[0].arn]
    }
  }

  # Tareas a hora exacta: solo dentro del grupo del ambiente (borrar el grupo
  # las borra todas) y solo con el rol del programador, que solo puede llamar
  # a esta función.
  dynamic "statement" {
    for_each = var.exact_schedules ? [1] : []
    content {
      actions   = ["scheduler:CreateSchedule", "scheduler:UpdateSchedule", "scheduler:DeleteSchedule", "scheduler:GetSchedule"]
      resources = ["arn:aws:scheduler:${var.region}:${local.account_id}:schedule/${aws_scheduler_schedule_group.tareas[0].name}/*"]
    }
  }
  dynamic "statement" {
    for_each = var.exact_schedules ? [1] : []
    content {
      actions   = ["iam:PassRole"]
      resources = [aws_iam_role.programador[0].arn]
      condition {
        test     = "StringEquals"
        variable = "iam:PassedToService"
        values   = ["scheduler.amazonaws.com"]
      }
    }
  }
}

resource "aws_iam_role_policy" "function" {
  role   = aws_iam_role.function.id
  policy = data.aws_iam_policy_document.function.json
}

resource "aws_cloudwatch_log_group" "function" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = var.log_retention_days
}

resource "aws_lambda_function" "app" {
  function_name = local.name
  role          = aws_iam_role.function.arn
  runtime       = "nodejs22.x"
  handler       = "index.handler"
  architectures = ["arm64"]
  memory_size   = 256
  timeout       = 10
  filename      = local.placeholder_zip

  # SECRETO_<NOMBRE> y CLAVE_PRUEBA_SECRETO llevan el ARN del secreto, nunca su
  # valor. Sin test_key, CLAVE_PRUEBA_SECRETO no existe: las entradas de prueba
  # están apagadas. Las de la cola, las tareas y las métricas (#121) existen
  # solo con su pieza.
  environment {
    variables = merge(
      {
        TABLE_NAME = aws_dynamodb_table.app.name
        TZ         = var.timezone
      },
      { for n, s in aws_secretsmanager_secret.producto : "SECRETO_${upper(replace(n, "-", "_"))}" => s.arn },
      var.test_key ? { CLAVE_PRUEBA_SECRETO = aws_secretsmanager_secret.clave_prueba[0].arn } : {},
      var.queue ? { COLA_URL = aws_sqs_queue.entrada[0].url } : {},
      var.exact_schedules ? {
        PROGRAMADOR_GRUPO = aws_scheduler_schedule_group.tareas[0].name
        PROGRAMADOR_ROL   = aws_iam_role.programador[0].arn
        FUNCION_ARN       = local.funcion_arn
      } : {},
      length(var.alarms) > 0 ? { METRICAS_ESPACIO = local.metricas_espacio } : {},
    )
  }

  depends_on = [aws_cloudwatch_log_group.function]

  # El código lo cambia la plataforma (compuerta y rollback), no Terraform.
  # La configuración (environment incluido) sí la gestiona Terraform.
  lifecycle {
    ignore_changes = [filename, source_code_hash]

    precondition {
      condition     = filesha256(local.placeholder_zip) == local.placeholder_zip_sha256
      error_message = "placeholder.zip no es el que fija main.tf. Rehacerlo y actualizar placeholder_zip_sha256 (README)."
    }
  }
}

# --- Secretos ------------------------------------------------------------------
# Como la plantilla 2: recovery_window_in_days = 0 para que "Borrar el ambiente"
# los borre en el momento y se pueda volver a crear con el mismo nombre. Cifrados
# con la llave por defecto de la cuenta (aws/secretsmanager): ningún rol
# necesita acciones de KMS.

# Los del producto nacen vacíos, sin versión: el valor lo pone la persona en su
# cuenta. Hasta entonces, leerlos da ResourceNotFoundException.
resource "aws_secretsmanager_secret" "producto" {
  for_each = toset(var.secrets)

  name                    = "opos-base-${local.env}-secreto-${each.key}"
  description             = "Secreto ${each.key} del producto en ${local.env}. El valor lo pone la persona."
  recovery_window_in_days = 0
}

# La clave de prueba nace aquí como valor efímero: Terraform la genera, la
# escribe en el secreto (argumento de solo escritura) y la olvida. No queda en
# el estado ni en el plan.
ephemeral "random_password" "clave_prueba" {
  count = var.test_key ? 1 : 0

  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "clave_prueba" {
  count = var.test_key ? 1 : 0

  name                    = "opos-base-${local.env}-secreto-clave-prueba"
  description             = "Clave de las entradas de prueba de ${local.env}. La crea y la usa la plataforma para probar."
  recovery_window_in_days = 0
}

# El valor se escribe una sola vez: Terraform solo lo vuelve a escribir si
# cambia secret_string_wo_version, y nada lo cambia. Sin rotación.
resource "aws_secretsmanager_secret_version" "clave_prueba" {
  count = var.test_key ? 1 : 0

  secret_id                = aws_secretsmanager_secret.clave_prueba[0].id
  secret_string_wo         = ephemeral.random_password.clave_prueba[0].result
  secret_string_wo_version = 1
}

# --- Cola ordenada (#121) ------------------------------------------------------
# FIFO: los mensajes de un mismo grupo llegan en orden. Después de 3 entregas
# fallidas el mensaje pasa a la cola de fallidos, que lo guarda 14 días.

resource "aws_sqs_queue" "fallidos" {
  count = var.queue ? 1 : 0

  name                      = "opos-base-${local.env}-fallidos.fifo"
  fifo_queue                = true
  message_retention_seconds = 1209600
}

# Tiempo de visibilidad: seis veces el tiempo máximo de la función (10 s).
resource "aws_sqs_queue" "entrada" {
  count = var.queue ? 1 : 0

  name                        = "opos-base-${local.env}-entrada.fifo"
  fifo_queue                  = true
  content_based_deduplication = true
  visibility_timeout_seconds  = 60
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.fallidos[0].arn
    maxReceiveCount     = 3
  })
}

# De uno en uno: se respeta el orden de cada grupo y un fallo no arrastra a
# otros mensajes. Lambda revisa el rol al crear la conexión: por eso espera la
# política de la función.
resource "aws_lambda_event_source_mapping" "entrada" {
  count = var.queue ? 1 : 0

  event_source_arn        = aws_sqs_queue.entrada[0].arn
  function_name           = aws_lambda_function.app.arn
  batch_size              = 1
  function_response_types = ["ReportBatchItemFailures"]

  depends_on = [aws_iam_role_policy.function]
}

# En alarma cuando la cola de fallidos tiene al menos un mensaje. Una cola
# quieta no manda datos: eso cuenta como que está bien.
resource "aws_cloudwatch_metric_alarm" "fallidos" {
  count = var.queue ? 1 : 0

  alarm_name          = "opos-base-${local.env}-fallidos"
  alarm_description   = "La cola de fallidos de ${local.env} tiene mensajes: hubo mensajes que la función no pudo procesar en 3 intentos."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.fallidos[0].name }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.avisos[*].arn
}

# --- Tareas programadas (#121) -------------------------------------------------
# Todas las tareas viven en el grupo del ambiente, también las que crea el
# código de la función (que no están en el estado). Borrar el grupo, al borrar
# el ambiente, las borra todas.

resource "aws_scheduler_schedule_group" "tareas" {
  count = local.con_programador ? 1 : 0

  name = "opos-base-${local.env}-tareas"
}

data "aws_iam_policy_document" "programador_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

# El rol con el que el programador llama a la función. Solo puede eso.
resource "aws_iam_role" "programador" {
  count = local.con_programador ? 1 : 0

  name                 = "opos-base-${local.env}-programador"
  assume_role_policy   = data.aws_iam_policy_document.programador_assume.json
  permissions_boundary = var.permissions_boundary
}

data "aws_iam_policy_document" "programador" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.app.arn]
  }
}

resource "aws_iam_role_policy" "programador" {
  count = local.con_programador ? 1 : 0

  role   = aws_iam_role.programador[0].id
  policy = data.aws_iam_policy_document.programador.json
}

resource "aws_scheduler_schedule" "periodica" {
  count = var.schedule_minutes > 0 ? 1 : 0

  name                = "opos-base-${local.env}-periodica"
  group_name          = aws_scheduler_schedule_group.tareas[0].name
  schedule_expression = var.schedule_minutes == 1 ? "rate(1 minute)" : "rate(${var.schedule_minutes} minutes)"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.app.arn
    role_arn = aws_iam_role.programador[0].arn
    input    = jsonencode({ opos = "tarea_periodica" })
  }

  depends_on = [aws_iam_role_policy.programador]
}

# --- Avisos por correo y alarmas del producto (#121) ---------------------------
# AWS le envía a la persona un correo para confirmar la suscripción: hasta que
# confirme no llega ningún aviso. Sin alert_email no hay tema y las alarmas no
# avisan a nadie.

resource "aws_sns_topic" "avisos" {
  count = local.con_avisos ? 1 : 0

  name = "opos-base-${local.env}-avisos"
}

resource "aws_sns_topic_subscription" "avisos" {
  count = local.con_avisos ? 1 : 0

  topic_arn = aws_sns_topic.avisos[0].arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Las métricas las publica el producto en sus registros, con el formato de
# métricas incrustadas (EMF), en el espacio opos/<env>. La alarma mira la
# métrica sin dimensiones: el producto tiene que publicarla sin dimensiones
# ("Dimensions": [[]]); con dimensiones, la alarma nunca ve los datos.
resource "aws_cloudwatch_metric_alarm" "producto" {
  for_each = { for a in var.alarms : a.name => a }

  alarm_name          = "opos-base-${local.env}-alarma-${each.key}"
  namespace           = local.metricas_espacio
  metric_name         = each.value.metric
  statistic           = each.value.statistic
  period              = 60
  evaluation_periods  = each.value.minutes
  comparison_operator = { mayor = "GreaterThanThreshold", menor = "LessThanThreshold" }[each.value.comparison]
  threshold           = each.value.threshold
  treat_missing_data  = { ok = "notBreaching", alarma = "breaching" }[each.value.missing]
  alarm_actions       = aws_sns_topic.avisos[*].arn
}

# --- API -----------------------------------------------------------------------

resource "aws_apigatewayv2_api" "app" {
  name          = local.name
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "app" {
  api_id                 = aws_apigatewayv2_api.app.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.app.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.app.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.app.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.app.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = 20
    throttling_rate_limit  = 10
  }
}

resource "aws_lambda_permission" "api" {
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.app.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.app.execution_arn}/*"
}

# --- Rol de despliegue ---------------------------------------------------------

# Lo asume la Lambda step de la plataforma (StsDeployCredentials). El nombre
# cumple el patrón opos-*-deploy* que el módulo increments permite asumir.
# La confianza va por condición sobre aws:PrincipalArn, como el rol por turno
# de agent/infra: sigue valiendo si CloudFormation reemplaza el rol de step.
data "aws_iam_policy_document" "deploy_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${local.account_id}:root"]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:PrincipalArn"
      values   = var.deploy_principals
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = "opos-base-${local.env}-deploy"
  assume_role_policy   = data.aws_iam_policy_document.deploy_assume.json
  max_session_duration = 3600
  permissions_boundary = var.permissions_boundary
}

# Lo que usa agent/deployers/api_serverless.py: update_function_code y el
# waiter function_updated_v2 (GetFunction). Solo sobre esta función.
data "aws_iam_policy_document" "deploy" {
  statement {
    actions   = ["lambda:UpdateFunctionCode", "lambda:GetFunction"]
    resources = [aws_lambda_function.app.arn]
  }

  # La compuerta de aceptación lee la clave de prueba para enviarla en las
  # comprobaciones. Solo esa: los secretos del producto no los lee la plataforma.
  dynamic "statement" {
    for_each = aws_secretsmanager_secret.clave_prueba
    content {
      actions   = ["secretsmanager:GetSecretValue"]
      resources = [statement.value.arn]
    }
  }
}

resource "aws_iam_role_policy" "deploy" {
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}

# --- Configuración para la plataforma ------------------------------------------

# Lo que necesita la plataforma para desplegar en este ambiente. target es lo
# que pide el desplegador del agente: function_name y region, y con test_key el
# ARN de la clave de prueba (test_key_secret). Con las piezas del #121, también
# queue, schedule_minutes, exact_schedules y alarms (las métricas con alarma),
# siempre como texto; una pieza apagada no aparece. Sale siempre como
# la salida base_env (la lee la plataforma en la cuenta del cliente) y, en un
# ambiente nuestro, también como el parámetro que lee SsmBaseEnv
# (infra/cdk/modules/increments/src/adapters/ssm-base-env.ts).
locals {
  base_env = {
    template = "api-serverless"
    target = merge(
      {
        function_name = aws_lambda_function.app.function_name
        region        = var.region
      },
      var.test_key ? { test_key_secret = aws_secretsmanager_secret.clave_prueba[0].arn } : {},
      var.queue ? { queue = "true" } : {},
      var.schedule_minutes > 0 ? { schedule_minutes = tostring(var.schedule_minutes) } : {},
      var.exact_schedules ? { exact_schedules = "true" } : {},
      length(var.alarms) > 0 ? { alarms = join(",", distinct([for a in var.alarms : a.metric])) } : {},
    )
    baseUrl         = aws_apigatewayv2_api.app.api_endpoint
    deployRoleArn   = aws_iam_role.deploy.arn
    infraSha        = var.infra_sha
    initialArtifact = { (local.placeholder_file) = local.placeholder_code }
  }
}

resource "aws_ssm_parameter" "base_env" {
  count = var.publish_param ? 1 : 0

  name        = "/opos/${local.env}/base-env"
  description = "Ambiente base de los incrementos de opos-platform ${local.env} (plantilla api-serverless)."
  type        = "String"
  value       = jsonencode(local.base_env)
}

# El parámetro de los ambientes que ya existen (dev-ing) pasa a ser el [0] sin
# borrarse ni crearse de nuevo.
moved {
  from = aws_ssm_parameter.base_env
  to   = aws_ssm_parameter.base_env[0]
}
