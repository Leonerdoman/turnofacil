variable "region" {
  description = "Región del proyecto de AWS."
  type        = string
  default     = "us-east-2"
}

variable "stage" {
  description = "Etapa del despliegue de la plataforma (dev o prod)."
  type        = string
  default     = "dev"

  validation {
    condition     = contains(["dev", "prod"], var.stage)
    error_message = "stage debe ser dev o prod."
  }
}

variable "suffix" {
  description = "Sufijo del despliegue de la plataforma. Con stage forma <stage>-<suffix>, igual que en infra/cdk/shared/utils/stage.ts."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9-]{1,20}$", var.suffix))
    error_message = "suffix admite minúsculas, números y guion, hasta 20 caracteres."
  }
}

variable "deploy_principals" {
  description = "ARN de los roles que pueden asumir el rol de despliegue: el de la Lambda step del despliegue (admite * como en ArnLike). Ningún usuario."
  type        = list(string)

  validation {
    condition     = length(var.deploy_principals) > 0 && alltrue([for arn in var.deploy_principals : can(regex("^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@/*_-]+$", arn))])
    error_message = "deploy_principals necesita al menos un ARN de rol (arn:aws:iam::<cuenta>:role/...). No se admiten usuarios."
  }
}

variable "infra_sha" {
  description = "Huella de infra/ del andamiaje de la plantilla (tree_sha de agent/gates.py). Se calcula fuera de Terraform: ver README."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{64}$", var.infra_sha))
    error_message = "infra_sha debe ser un sha256 en hexadecimal (64 caracteres). El README dice cómo obtenerlo."
  }
}

# --- Lo que fija la plataforma en la cuenta del cliente -------------------------
# El modelo no puede darlas (spec de las etapas 14 y 15, sección 8). Con sus
# valores por defecto la plantilla se comporta como en un ambiente nuestro.

variable "permissions_boundary" {
  description = "ARN del boundary que llevan todos los roles que crea la plantilla. En la cuenta del cliente, opos-<p>-boundary; null en un ambiente nuestro."
  type        = string
  default     = null

  validation {
    condition     = var.permissions_boundary == null || can(regex("^arn:aws:iam::[0-9]{12}:policy/[A-Za-z0-9+=,.@_-]+$", var.permissions_boundary))
    error_message = "permissions_boundary debe ser el ARN de una política administrada (arn:aws:iam::<cuenta>:policy/<nombre>) o null."
  }
}

variable "publish_param" {
  description = "Si se publica el parámetro /opos/<stage>-<suffix>/base-env. Solo en un ambiente nuestro: en la cuenta del cliente la plataforma lee la salida base_env."
  type        = bool
  default     = true
}

variable "project_tag" {
  description = "Proyecto de la plataforma (los 12 últimos caracteres de su id). Si no está vacío, va como etiqueta opos:proyecto en todos los recursos."
  type        = string
  default     = ""

  validation {
    condition     = can(regex("^([0-9a-z]{12})?$", var.project_tag))
    error_message = "project_tag debe estar vacío o tener 12 minúsculas o números."
  }
}

# --- Lo que varía entre proyectos ----------------------------------------------

variable "log_retention_days" {
  description = "Días que se guardan los logs de la función en CloudWatch."
  type        = number
  default     = 90

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653], var.log_retention_days)
    error_message = "log_retention_days debe ser un valor que admita CloudWatch: 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288 o 3653."
  }
}

variable "point_in_time_recovery" {
  description = "Recuperación a un punto en el tiempo (PITR) de la tabla."
  type        = bool
  default     = true
}

variable "allow_delete_item" {
  description = "Si el rol de la función puede dynamodb:DeleteItem sobre la tabla."
  type        = bool
  default     = false
}

variable "timezone" {
  description = "Zona horaria IANA en la que corre la función (variable de entorno TZ), por ejemplo America/Argentina/Buenos_Aires."
  type        = string
  default     = "UTC"

  validation {
    condition     = can(regex("^(UTC|[A-Z][A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2})$", var.timezone))
    error_message = "timezone debe ser UTC o un nombre IANA como America/Bogota o America/Argentina/Buenos_Aires."
  }
}

# --- Secretos y clave de prueba (#192) -----------------------------------------
# Con los valores por defecto la plantilla no crea ningún secreto.

variable "secrets" {
  description = "Nombres de los secretos que pide el producto (claves o tokens de servicios externos). Cada uno se crea vacío como opos-base-<stage>-<suffix>-secreto-<nombre>; el valor lo pone la persona en su cuenta."
  type        = list(string)
  default     = []

  validation {
    condition     = length(var.secrets) <= 5
    error_message = "secrets admite hasta 5 nombres."
  }

  validation {
    condition     = alltrue([for s in var.secrets : can(regex("^[a-z][a-z0-9-]{1,30}$", s))])
    error_message = "Cada nombre de secrets empieza con una minúscula y sigue con minúsculas, números o guion, de 2 a 31 caracteres."
  }

  validation {
    condition     = length(distinct(var.secrets)) == length(var.secrets)
    error_message = "secrets no admite nombres repetidos."
  }

  validation {
    condition     = !contains(var.secrets, "clave-prueba")
    error_message = "clave-prueba es el nombre de la clave de prueba: no se puede usar en secrets (usar test_key)."
  }
}

variable "test_key" {
  description = "Si se crea la clave de prueba (opos-base-<stage>-<suffix>-secreto-clave-prueba): un valor al azar que la plataforma envía al comprobar las entradas solo para pruebas."
  type        = bool
  default     = false
}

# --- Cola, tareas programadas y alarmas (#121) ---------------------------------
# Con los valores por defecto la plantilla no crea ninguna de estas piezas.

variable "queue" {
  description = "Si se crea la cola ordenada (opos-base-<stage>-<suffix>-entrada.fifo) que alimenta la función, con su cola de fallidos y la alarma de fallidos."
  type        = bool
  default     = false
}

variable "schedule_minutes" {
  description = "Cada cuántos minutos corre la tarea periódica que llama a la función con {\"opos\":\"tarea_periodica\"}. 0 la deja apagada."
  type        = number
  default     = 0

  validation {
    condition     = contains([0, 1, 5, 10, 15, 30, 60], var.schedule_minutes)
    error_message = "schedule_minutes debe ser 0 (apagada), 1, 5, 10, 15, 30 o 60."
  }
}

variable "exact_schedules" {
  description = "Si la función puede programar tareas a una hora exacta. Solo en el grupo opos-base-<stage>-<suffix>-tareas y solo para llamarse a sí misma."
  type        = bool
  default     = false
}

# El correo es un dato personal: sensitive lo oculta en el plan y ningún
# mensaje de error lo repite.
variable "alert_email" {
  description = "Correo que recibe los avisos de las alarmas. Vacío: sin avisos. AWS le pide a la persona que confirme la suscripción."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.alert_email == "" || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email debe estar vacío o ser una dirección de correo (nombre@dominio)."
  }

  validation {
    condition     = length(var.alert_email) <= 254
    error_message = "alert_email admite hasta 254 caracteres."
  }
}

variable "alarms" {
  description = "Alarmas sobre métricas que publica el producto en el espacio opos/<stage>-<suffix>. Cada una se llama opos-base-<stage>-<suffix>-alarma-<name>."
  type = list(object({
    name       = string
    metric     = string
    statistic  = string
    comparison = string
    threshold  = number
    minutes    = number
    missing    = string
  }))
  default = []

  validation {
    condition     = length(var.alarms) <= 5
    error_message = "alarms admite hasta 5 alarmas."
  }

  validation {
    condition     = alltrue([for a in var.alarms : can(regex("^[a-z][a-z0-9-]{1,30}$", a.name))])
    error_message = "Cada name de alarms empieza con una minúscula y sigue con minúsculas, números o guion, de 2 a 31 caracteres."
  }

  validation {
    condition     = length(distinct([for a in var.alarms : a.name])) == length(var.alarms)
    error_message = "alarms no admite nombres repetidos."
  }

  validation {
    condition     = alltrue([for a in var.alarms : can(regex("^[A-Za-z][A-Za-z0-9]{1,60}$", a.metric))])
    error_message = "Cada metric de alarms empieza con una letra y sigue con letras o números, de 2 a 61 caracteres."
  }

  validation {
    condition     = alltrue([for a in var.alarms : contains(["Maximum", "Sum"], a.statistic)])
    error_message = "Cada statistic de alarms debe ser Maximum o Sum."
  }

  validation {
    condition     = alltrue([for a in var.alarms : contains(["mayor", "menor"], a.comparison)])
    error_message = "Cada comparison de alarms debe ser mayor o menor."
  }

  validation {
    condition     = alltrue([for a in var.alarms : a.minutes >= 1 && a.minutes <= 60 && floor(a.minutes) == a.minutes])
    error_message = "Cada minutes de alarms debe ser un número entero de 1 a 60."
  }

  validation {
    condition     = alltrue([for a in var.alarms : contains(["ok", "alarma"], a.missing)])
    error_message = "Cada missing de alarms debe ser ok o alarma."
  }
}
