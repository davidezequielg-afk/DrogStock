// Paginado de las listas: 10 productos por página y el contador abajo (Stock y Lista de faltas).

const POR_PAGINA = 10;

const totalPaginas = total => Math.max(1, Math.ceil(total / POR_PAGINA));

// Qué números de página se muestran: la primera, la última y las cercanas a la actual; en el medio, «…» (valor 0).
function numerosDePagina(total, actual) {
  const n = totalPaginas(total);
  const mostrar = [...new Set([1, n, actual - 1, actual, actual + 1].filter(p => p >= 1 && p <= n))].sort((a, b) => a - b);
  const salida = [];
  mostrar.forEach((p, i) => { if (i && p - mostrar[i - 1] > 1) salida.push(0); salida.push(p); });
  return salida;
}

// Los elementos de la página `actual` (empieza en 1; si se pasa del final, queda la última).
function pedazoDePagina(lista, actual) {
  const p = Math.min(Math.max(1, actual), totalPaginas(lista.length));
  return { pagina: p, items: lista.slice((p - 1) * POR_PAGINA, p * POR_PAGINA) };
}

// El contador de páginas (HTML). `clave` dice a qué lista pertenece. No se muestra si todo entra en una página.
function htmlPaginador(clave, total, actual) {
  const n = totalPaginas(total);
  if (n <= 1) return '';
  const boton = (texto, ir, extra = '') => `<button type="button" class="pag-btn ${extra}" data-pag="${clave}" data-ir="${ir}">${texto}</button>`;
  const numeros = numerosDePagina(total, actual).map(p => p === 0 ? '<span class="pag-gap">…</span>'
    : boton(p, p, p === actual ? 'actual" aria-current="page' : '')).join('');
  const desde = (actual - 1) * POR_PAGINA + 1, hasta = Math.min(total, actual * POR_PAGINA);
  return `<nav class="paginador" aria-label="Páginas">
    ${actual > 1 ? boton('‹ Anterior', actual - 1) : '<span class="pag-btn off">‹ Anterior</span>'}
    <span class="pag-nums">${numeros}</span>
    ${actual < n ? boton('Siguiente ›', actual + 1) : '<span class="pag-btn off">Siguiente ›</span>'}
    <span class="pag-cont">Página <b>${actual}</b> de <b>${n}</b> · productos ${desde}–${hasta} de ${total}</span></nav>`;
}

// Conecta los botones del contador que están dentro de `raiz`: alIr(clave, página).
function engancharPaginadores(raiz, alIr) {
  raiz.querySelectorAll('button[data-pag]').forEach(b => { b.onclick = () => alIr(b.dataset.pag, Number(b.dataset.ir)); });
}
