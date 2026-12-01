import test from 'node:test';
import assert from 'node:assert/strict';
import { suizo, extraerProductos, formularioBusqueda, estadoDeStock, unirResultados } from '../../src/infraestructura/portales/suizo.js';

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

test('sin URL en el .env (instalación con setup.exe) cada portal usa su dirección de siempre y queda configurado', async () => {
  const { cargarSitios } = await import('../../src/aplicacion/catalogo.js');
  const { sitioConfigurado } = await import('../../src/dominio/resultado.js');
  const guardado = { s: process.env.SUIZO_URL, a: process.env.ASOPROFARMA_URL };
  delete process.env.SUIZO_URL; delete process.env.ASOPROFARMA_URL;
  const previo = { su: process.env.SUIZO_USER, sp: process.env.SUIZO_PASS };
  process.env.SUIZO_USER = 'u'; process.env.SUIZO_PASS = 'p';
  try {
    const sitios = Object.fromEntries(cargarSitios(true).map(s => [s.id, s]));
    assert.match(sitios.suizo.url, /^https:\/\/web1\.suizoargentina\.com\/login$/);
    assert.equal(sitios.asoprofarma.url, 'https://id.asoprofarma.com.ar/login');
    assert.equal(sitioConfigurado(sitios.suizo), true);
    assert.equal(sitioConfigurado(sitios.asoprofarma), true);      // antes decía «FALTA completar en .env: ASOPROFARMA_URL»
  } finally {
    for (const [k, v] of [['SUIZO_URL', guardado.s], ['ASOPROFARMA_URL', guardado.a], ['SUIZO_USER', previo.su], ['SUIZO_PASS', previo.sp]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

// --- Buscar por las primeras letras: lo que EMPIEZA con lo escrito va primero (el portal devuelve pocos y en orden alfabético) ---
const tabla = nombres => `<table><tbody id="tbl-art">${nombres.map(([n, st]) => fila(`<td class="t1"><a class="fbox" href="https://x/stock/verArticuloDetalle&amp;codigo=1">${n}</a></td>`, st)).join('')}</tbody></table>`;
const ALFABETICO = [['AUSTRALIAN GOLD LOTION INST', 'No'], ['BROWN BEE GRADUAL TAN LOTION', 'Si'], ['CHER ONYX BODY LOT X100', 'No']]; // «contiene lot», en orden alfabético
const CON_LOT = [['LOTRIAL 5 MG X 60', 'Si'], ['LOTRIAL 10 MG X 30', 'No'], ['LOTUS CREMA', 'Pocos']];                     // «empieza con lot»

function sesionFalsa({ empieza = CON_LOT, contiene = ALFABETICO, falla = false } = {}) {
  const pedidos = [];
  return { pedidos, base: 'https://x/', pedir: async (_url, { form }) => {
    pedidos.push(form);
    if (form['buscar[empieza_con]']) { if (falla) throw new Error('el portal no entendió'); return { html: tabla(empieza) }; }
    return { html: tabla(contiene) };
  } };
}

test('buscar por nombre: se piden «empieza con» y «contiene», y lo que EMPIEZA con lo escrito sale primero', async () => {
  const ses = sesionFalsa();
  const r = await suizo.http.buscar(ses, 'lot');
  assert.equal(ses.pedidos.length, 2);
  assert.ok(ses.pedidos.some(f => f['buscar[empieza_con]'] === 'lot' && f['buscar[contiene]'] === ''));
  assert.ok(ses.pedidos.some(f => f['buscar[contiene]'] === 'lot' && f['buscar[empieza_con]'] === ''));
  assert.deepEqual(r.map(p => p.nombre), ['LOTRIAL 5 MG X 60', 'LOTRIAL 10 MG X 30', 'LOTUS CREMA', 'AUSTRALIAN GOLD LOTION INST', 'BROWN BEE GRADUAL TAN LOTION', 'CHER ONYX BODY LOT X100']);
});

test('buscar por nombre: si la búsqueda «empieza con» falla o el portal la ignora, no se muestra nada de más ni se pierde lo demás', async () => {
  assert.deepEqual((await suizo.http.buscar(sesionFalsa({ falla: true }), 'lot')).map(p => p.nombre), ALFABETICO.map(x => x[0]));   // falla: queda la de «contiene»
  // el portal ignora el campo y devuelve cualquier cosa: solo valen los que de verdad empiezan con lo escrito
  const r = await suizo.http.buscar(sesionFalsa({ empieza: ALFABETICO }), 'lot');
  assert.deepEqual(r.map(p => p.nombre), ALFABETICO.map(x => x[0]));
});

test('buscar por código: una sola consulta, sin «empieza con»', async () => {
  const ses = sesionFalsa({ contiene: [['ADERMICINA CR X 30', 'Si']] });
  const r = await suizo.http.buscar(ses, '7796285286644');
  assert.equal(ses.pedidos.length, 1);
  assert.equal(r.length, 1);
});

test('unirResultados: sin repetidos, ignora tildes y mayúsculas, y respeta el máximo', () => {
  const emp = [{ nombre: 'LÓTRIAL 5', stock: 'x' }, { nombre: 'OTRA COSA', stock: 'x' }];
  const con = [{ nombre: 'lotrial 5', stock: 'y' }, ...Array.from({ length: 40 }, (_, i) => ({ nombre: 'Z LOT ' + i, stock: 'y' }))];
  const r = unirResultados(emp, con, 'lot');
  assert.equal(r[0].stock, 'x');                      // el que empieza con «lot» va primero y no se repite
  assert.equal(r.filter(p => p.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === 'lotrial 5').length, 1);
  assert.ok(!r.some(p => p.nombre === 'OTRA COSA'));  // no empieza con «lot»: no entra por «empieza con»
  assert.equal(r.length, 30);
});
