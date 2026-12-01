// Contacto de clienta (domain-model § 3.5): uno por teléfono, vale en todos los salones (RB-07).
// No hay ninguna operación que vuelva a activa: la reactivación es de soporte (Inv-CON-03, H12).
export function darDeBaja({ contacto, telefono_seudonimo, ahora }) {
  if (!contacto) return { cambio: true, contacto: { telefono_seudonimo, condicion: 'dada_de_baja', dada_de_baja_en: ahora, creado_en: ahora } };
  if (contacto.condicion === 'dada_de_baja') return { cambio: false, motivo: 'ya_dada_de_baja' };
  return { cambio: true, contacto: { ...contacto, condicion: 'dada_de_baja', dada_de_baja_en: ahora } };
}

// Un contacto inexistente cuenta como activa.
export const estaDadaDeBaja = (contacto) => contacto?.condicion === 'dada_de_baja';
