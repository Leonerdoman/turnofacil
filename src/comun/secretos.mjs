const CACHE_MS = 5 * 60 * 1000;
const NO_DISPONIBLE = { ok: false, error: { codigo: 'secreto_no_disponible', detalle: 'el secreto no está configurado' } };

// Secretos del producto (.build/reglas.md): SECRETO_<NOMBRE> trae dónde leerlo, no el valor.
// Se lee al usarlo y se guarda 5 minutos como máximo (security-design § 5). Un fallo no se guarda.
export function crearLectorSecretos({ env = {}, leerSecreto, reloj = () => new Date() }) {
  const cache = new Map();
  return {
    async leer(nombre) {
      const ahora = reloj().getTime();
      const guardado = cache.get(nombre);
      if (guardado && ahora - guardado.leido < CACHE_MS) return { ok: true, valor: guardado.valor };
      const donde = env[`SECRETO_${nombre.toUpperCase().replace(/-/g, '_')}`];
      if (!donde || !leerSecreto) return NO_DISPONIBLE;
      let valor;
      try {
        valor = (await leerSecreto(donde))?.trim();
      } catch {
        return NO_DISPONIBLE;
      }
      if (!valor) return NO_DISPONIBLE;
      cache.set(nombre, { valor, leido: ahora });
      return { ok: true, valor };
    },
  };
}
