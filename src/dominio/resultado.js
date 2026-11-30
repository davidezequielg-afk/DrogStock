// CAPA DOMINIO: reglas y formas de datos puras. No depende de nada externo (ni red, ni archivos).

export const MAX_RESULTADOS = 30;

// Una búsqueda de solo dígitos (5 o más) se trata como código: barras, troquel o código de droguería.
export const esCodigo = consulta => /^\d{5,}$/.test(consulta);

// Fila de resultado que ven todas las interfaces (pantalla web y CSV).
export const filaProducto = (drogueria, consulta, { nombre, stock, ean }) =>
  ({ drogueria, consulta, nombre, stock, ...(ean && { ean }) });

// Clasifica el texto de stock de cualquier droguería: 'ok' (hay), 'low' (pocos), 'no' (falta) o 'neu' (no se sabe).
export function clasificarStock(texto) {
  const s = String(texto ?? '').trim().toLowerCase();
  if (/^(si|sí|disponible|hay)\b/.test(s)) return 'ok';
  if (/^(pocos?|bajo|limitado)/.test(s)) return 'low';
  if (/^(no|sin stock|agotado|falta)\b/.test(s) || s === '0') return 'no';
  if (/^\d+/.test(s)) return parseInt(s, 10) > 0 ? 'ok' : 'no';
  return 'neu';
}

export const filaSinResultados = (drogueria, consulta) =>
  ({ drogueria, consulta, nombre: '-', stock: 'sin resultados' });

// Aviso para mostrar en lugar de resultados (no es un error): por ejemplo, "esta droguería solo busca por código".
export const filaAviso = (drogueria, consulta, texto) => ({ drogueria, consulta, nombre: '-', stock: String(texto) });

export const filaError = (drogueria, consulta, error) =>
  ({ drogueria, consulta, nombre: '-', stock: `error: ${String(error?.message ?? error).split('\n')[0]}` });

// Variables del .env que faltan para usar una droguería (lista vacía = configurada).
// - Los portales de sesión manual solo necesitan la URL: el usuario inicia sesión él mismo.
// - Las de API directa por cuenta (soloCodigos, ej. Del Sud oficial) no necesitan URL: alcanza con usuario y clave.
export function faltantesDeConfiguracion(sitio) {
  const v = n => `${String(sitio.id).toUpperCase()}_${n}`;
  if (sitio.soloCodigos) return [!sitio.user && v('USER'), !sitio.pass && v('PASS')].filter(Boolean);
  if (sitio.manual) return sitio.url ? [] : [v('URL')];
  return [!sitio.url && v('URL'), !sitio.user && v('USER'), !sitio.pass && v('PASS')].filter(Boolean);
}
export const sitioConfigurado = sitio => faltantesDeConfiguracion(sitio).length === 0;
