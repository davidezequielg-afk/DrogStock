// Textos de los avisos de una droguería (las filas con nombre «-») y de la ausencia de un producto.
// Una falla de la droguería («error: …») se le explica al mostrador en una línea, sin términos técnicos y diciendo qué hacer;
// el detalle técnico lo ve solo el administrador. Los demás avisos (por ejemplo «muestra solo los primeros 30») van tal cual.

function textoDeAviso(fila, esAdmin) {
  const crudo = String(fila.stock ?? '').trim();
  if (!/^error\b/i.test(crudo)) return { tipo: 'info', texto: `${fila.drogueria}: ${crudo}` };
  const detalle = crudo.replace(/^error:?\s*/i, '').trim();
  return esAdmin && detalle
    ? { tipo: 'falla', texto: `No se pudo consultar ${fila.drogueria}: ${detalle}` }
    : { tipo: 'falla', texto: `No se pudo consultar ${fila.drogueria}. Avisale al administrador.` };
}

// Ícono de aviso (dibujado, un solo trazo) para las fallas.
const ICONO_AVISO = '<svg class="ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';

// Un aviso como HTML: una línea chica (con ícono si es una falla), no un bloque grande.
function htmlDeAviso(fila, esAdmin, esc) {
  const a = textoDeAviso(fila, esAdmin);
  return `<p class="nota ${a.tipo}">${a.tipo === 'falla' ? ICONO_AVISO : ''}<span>${esc(a.texto)}</span></p>`;
}
