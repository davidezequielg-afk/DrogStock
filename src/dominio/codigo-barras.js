// CAPA DOMINIO: código de barras. Solo dígitos, de 8 a 13; se completa con ceros a la izquierda hasta 13.
export function normalizarEan(valor) {
  const d = String(valor ?? '').replace(/\D/g, '');
  return d.length >= 8 && d.length <= 13 ? d.padStart(13, '0') : null;
}
