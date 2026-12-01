// Catálogo de respuestas a la dueña (api-contract § 3.2). Cada historia agrega sus códigos.
export const TEXTOS = {
  'R-01': 'Listo ✅ Cita guardada: {clienta} · {servicio} · {dia_texto} · {hora_texto}. Le enviaremos los recordatorios.',
  'R-01b': 'Listo ✅ Cita guardada: {clienta} · {servicio} · {dia_texto} · {hora_texto}. Ojo: esta clienta pidió no recibir mensajes, así que no le enviaremos recordatorios.',
  'R-02': 'No pude guardar la cita: falta {dato_faltante}. Escríbela así: Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm',
  'R-03': 'No pude guardar la cita: el teléfono debe tener 10 dígitos y empezar por 3. Ejemplo: 3001234567',
  'R-04': 'No pude guardar la cita: {dia_texto} a las {hora_texto} ya pasó. Revisa el día y la hora.',
  'R-05': 'Esa cita ya estaba guardada para {dia_texto} a las {hora_texto}. No hice cambios.',
  'R-06':
    'No entendí el mensaje. Puedes escribir:\n• Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm\n• Cancelar: Laura Gómez, 28/11, 3:00 pm\n• Vista (o Vista 28/11)',
  'R-08': 'Listo, cancelé la cita de {clienta} del {dia_texto} a las {hora_texto}. No le enviaremos más recordatorios.',
  'R-09': 'No encontré una cita de {clienta} el {dia_texto} a las {hora_texto}. Revisa el nombre, el día y la hora.',
  'R-09b': 'Hay más de una cita con ese nombre a esa hora. Escríbelo con el teléfono: Cancelar: Laura Gómez, 3001234567, 28/11, 3:00 pm',
  'R-10': 'Citas del {dia_texto}\n\nConfirmadas:\n{lista_confirmadas}\n\nSin confirmar:\n{lista_sin_confirmar}',
  'R-11': 'No tienes citas el {dia_texto}.',
  'R-12': 'No entendí el día. Escribe Vista para mañana o Vista 28/11 para otro día.',
  'R-13': '¿A las {hora} de la mañana o de la noche? Responde mañana o noche y guardo la cita.',
  'R-07': 'No pude guardar el cambio por un problema nuestro. Por favor repite el mensaje.',
  // A la clienta (api-contract § 3.3). Borrador sujeto a la validación legal (OQ-H10-11).
  'R-20': 'Listo, no te enviaremos más recordatorios de ningún salón que use TurnoFácil.',
};

export function armarRespuesta(codigo, variables = {}) {
  // Si la variable termina en punto ("3:00 p. m.") no se repite el punto del texto, como en H1.
  return TEXTOS[codigo].replace(/\{(\w+)\}(\.?)/g, (_, nombre, punto) => {
    const valor = String(variables[nombre]);
    return valor.endsWith('.') ? valor : valor + punto;
  });
}

// Nombre de cada dato en R-02 (plan-H3, OQ-H3-1). Solo nombres fijos: nunca repite lo que escribió la dueña.
export const NOMBRE_DATO = {
  clienta: 'el nombre de la clienta',
  telefono: 'el teléfono',
  servicio: 'el servicio',
  dia: 'el día',
  hora: 'la hora',
};

// Respuesta a un registro rechazado (api-contract § 3.2). La hora ambigua no es un rechazo: pregunta con R-13 (H4).
export function respuestaDeRechazo(motivo, { dato_faltante, dia_texto, hora_texto } = {}) {
  if (motivo === 'dato_faltante' && NOMBRE_DATO[dato_faltante]) return { codigo: 'R-02', variables: { dato_faltante: NOMBRE_DATO[dato_faltante] } };
  if (motivo === 'telefono_invalido') return { codigo: 'R-03', variables: {} };
  if (motivo === 'fecha_pasada') return { codigo: 'R-04', variables: { dia_texto, hora_texto } };
  if (motivo === 'duplicada') return { codigo: 'R-05', variables: { dia_texto, hora_texto } };
  return { codigo: 'R-06', variables: {} };
}
