import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// paginas.js es un script del navegador (funciones globales): se carga en un contexto aparte para probarlo.
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../../public/js/paginas.js', import.meta.url), 'utf8') + '\nthis.api = { POR_PAGINA, totalPaginas, numerosDePagina, pedazoDePagina, htmlPaginador };', ctx);
const { POR_PAGINA, totalPaginas, numerosDePagina, pedazoDePagina, htmlPaginador } = ctx.api;
const json = x => JSON.parse(JSON.stringify(x));   // (los arreglos vienen de otro contexto de vm)

test('10 productos por página y la cantidad de páginas', () => {
  assert.equal(POR_PAGINA, 10);
  assert.deepEqual([0, 1, 10, 11, 20, 21, 35].map(totalPaginas), [1, 1, 1, 2, 2, 3, 4]);
});

test('pedazoDePagina: corta de a 10 y si la página no existe queda en la última (o la primera)', () => {
  const lista = Array.from({ length: 23 }, (_, i) => i + 1);
  assert.deepEqual(json(pedazoDePagina(lista, 1)), { pagina: 1, items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
  assert.deepEqual(json(pedazoDePagina(lista, 3)), { pagina: 3, items: [21, 22, 23] });
  assert.equal(pedazoDePagina(lista, 9).pagina, 3);     // la lista se achicó (por ejemplo al quitar o confirmar): no queda una página vacía
  assert.equal(pedazoDePagina(lista, 0).pagina, 1);
  assert.deepEqual(json(pedazoDePagina([], 1)), { pagina: 1, items: [] });
});

test('numerosDePagina: primera, última y vecinas de la actual; «…» (0) en los saltos', () => {
  assert.deepEqual(json(numerosDePagina(35, 1)), [1, 2, 0, 4]);
  assert.deepEqual(json(numerosDePagina(35, 2)), [1, 2, 3, 4]);
  assert.deepEqual(json(numerosDePagina(35, 4)), [1, 0, 3, 4]);
  assert.deepEqual(json(numerosDePagina(100, 5)), [1, 0, 4, 5, 6, 0, 10]);
  assert.deepEqual(json(numerosDePagina(5, 1)), [1]);
});

test('htmlPaginador: sin contador si entra en una página; si no, anterior/siguiente, página actual marcada y el contador', () => {
  assert.equal(htmlPaginador('q', 10, 1), '');
  const h = htmlPaginador('amlo', 35, 2);
  assert.match(h, /Página <b>2<\/b> de <b>4<\/b> · productos 11–20 de 35/);
  assert.match(h, /data-pag="amlo" data-ir="1"[^>]*>‹ Anterior/);
  assert.match(h, /data-pag="amlo" data-ir="3"[^>]*>Siguiente ›/);
  assert.match(h, /aria-current="page"[^>]*>2<\/button>/);
  assert.match(htmlPaginador('amlo', 35, 1), /<span class="pag-btn off">‹ Anterior<\/span>/);       // en la primera no se puede retroceder
  assert.match(htmlPaginador('amlo', 35, 4), /<span class="pag-btn off">Siguiente ›<\/span>/);
  assert.match(htmlPaginador('amlo', 35, 4), /productos 31–35 de 35/);                              // la última página, con el resto
});
