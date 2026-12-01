// Catálogo de respuestas a la dueña (api-contract § 3.2). Cada historia agrega sus códigos.
export const TEXTOS = {
  'R-01': 'Listo ✅ Cita guardada: {clienta} · {servicio} · {dia_texto} · {hora_texto}. Le enviaremos los recordatorios.',
  'R-05': 'Esa cita ya estaba guardada para {dia_texto} a las {hora_texto}. No hice cambios.',
  'R-06':
    'No entendí el mensaje. Puedes escribir:\n• Cita: Laura Gómez, 3001234567, tinte, 28/11, 3:00 pm\n• Cancelar: Laura Gómez, 28/11, 3:00 pm\n• Vista (o Vista 28/11)',
  'R-07': 'No pude guardar el cambio por un problema nuestro. Por favor repite el mensaje.',
};

export function armarRespuesta(codigo, variables = {}) {
  // Si la variable termina en punto ("3:00 p. m.") no se repite el punto del texto, como en H1.
  return TEXTOS[codigo].replace(/\{(\w+)\}(\.?)/g, (_, nombre, punto) => {
    const valor = String(variables[nombre]);
    return valor.endsWith('.') ? valor : valor + punto;
  });
}

// Respuesta a un registro rechazado. La duplicada ya responde R-05 (la exige la compuerta de
// aceptación al repetir una cita); el resto es provisional R-06 hasta H3 (R-02 a R-04) y H4 (R-13).
export function respuestaDeRechazo(motivo, { dia_texto, hora_texto } = {}) {
  if (motivo === 'duplicada') return { codigo: 'R-05', variables: { dia_texto, hora_texto } };
  return { codigo: 'R-06', variables: {} };
}
