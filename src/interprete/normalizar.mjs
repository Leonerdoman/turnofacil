// Normalización previa (api-contract § 3.1): solo para reconocer palabra clave, día y hora.
// Los saltos de línea se conservan porque separan datos.
export function normalizar(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}
