// Métricas por formato EMF de CloudWatch, una línea propia por dato y sin dimensiones
// (.build/reglas.md). Sin espacio de nombres no se publica nada.
export function crearMetricas({ espacio, salida = (linea) => console.log(linea), reloj = () => new Date() }) {
  return {
    publicar(nombre, valor, unidad = 'None') {
      if (!espacio) return;
      salida(JSON.stringify({
        _aws: { Timestamp: reloj().getTime(), CloudWatchMetrics: [{ Namespace: espacio, Dimensions: [[]], Metrics: [{ Name: nombre, Unit: unidad }] }] },
        [nombre]: valor,
      }));
    },
  };
}
