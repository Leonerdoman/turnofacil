const PATRON = /^\+573\d{9}$/;

export function esTelefono(valor) {
  return typeof valor === 'string' && PATRON.test(valor);
}

// Quita espacios, guiones, puntos y paréntesis; acepta 3XXXXXXXXX, 573XXXXXXXXX y +573XXXXXXXXX (api-contract § 3.1.1).
export function normalizarTelefono(valor) {
  const m = /^(?:\+?57)?(3\d{9})$/.exec(String(valor).replace(/[\s\-.()]/g, ''));
  return m ? `+57${m[1]}` : null;
}
