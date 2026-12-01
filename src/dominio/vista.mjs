// Armado de la vista (RB-10): consulta de solo lectura sobre las citas de un día.
// cancelada_duena no aparece en ninguna lista.
export const CONFIRMADAS = ['confirmada', 'confirmada_cerrada'];
export const SIN_CONFIRMAR = ['guardada', 'sin_confirmar', 'cancelada_clienta', 'cancelada_clienta_cerrada'];

export function armarVista(citas) {
  const ordenadas = [...citas].sort((a, b) => a.inicio.localeCompare(b.inicio));
  return {
    confirmadas: ordenadas.filter((c) => CONFIRMADAS.includes(c.estado)),
    sin_confirmar: ordenadas.filter((c) => SIN_CONFIRMAR.includes(c.estado)),
  };
}
