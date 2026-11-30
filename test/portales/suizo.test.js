import test from 'node:test';
import assert from 'node:assert/strict';
import { extraerProductos, formularioBusqueda, estadoDeStock } from '../../src/infraestructura/portales/suizo.js';

// Fragmento mínimo con la forma real de la tabla de Suizo: 7ª columna = stock.
const fila = (nombreHtml, stock) => `<tr class="even"><td><input></td><td></td>${nombreHtml}<td></td><td class="d dto">36,10</td><td class="m"><b></b></td><td class="d">${stock}</td><td></td></tr>`;
const HTML = `<table><tbody id="tbl-art">
  ${fila('<td class="t1"><a class="fbox" href="https://x/stock/verArticuloDetalle&amp;codigo=1">AVENO EMU X 250 ML</a></td>', 'Si')}
  ${fila('<td class="t1 filtro-b" onmouseover="ddrivetip(\'<center><b>ELMEX ENJ BUCAL X 400</b></center>\')">&nbsp; ELMEX ENJ BUCAL X 400</td>', 'No')}
  ${fila('<td class="t1"><a class="fbox" href="https://x/stock/verArticuloDetalle&amp;codigo=2">BIFERDIL SH X 400</a></td>', 'Pocos')}
</tbody></table>`;

test('extraerProductos lee nombre y stock, incluso sin link', () => {
  assert.deepEqual(extraerProductos(HTML), [
    { nombre: 'AVENO EMU X 250 ML', stock: 'Disponible' },
    { nombre: 'ELMEX ENJ BUCAL X 400', stock: 'Sin stock' },
    { nombre: 'BIFERDIL SH X 400', stock: 'Poco stock' },
  ]);
});

test('extraerProductos devuelve [] si no hay tabla', () => {
  assert.deepEqual(extraerProductos('<html>sin resultados</html>'), []);
});

test('formularioBusqueda: código vs nombre', () => {
  assert.equal(formularioBusqueda('7793742005565')['buscar[tipo_busqueda]'], 'codigo');
  assert.equal(formularioBusqueda('aveno')['buscar[tipo_busqueda]'], 'palabra');
  assert.equal(formularioBusqueda('aveno')['buscar[contiene]'], 'aveno');
});

test('estadoDeStock: Suizo se muestra igual que las demás droguerías', () => {
  assert.equal(estadoDeStock('Si'), 'Disponible');
  assert.equal(estadoDeStock(' sí '), 'Disponible');
  assert.equal(estadoDeStock('No'), 'Sin stock');
  assert.equal(estadoDeStock('Pocos'), 'Poco stock');
  assert.equal(estadoDeStock('raro'), 'raro');
  assert.equal(estadoDeStock(undefined), '');
});
