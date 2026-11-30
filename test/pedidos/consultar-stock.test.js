import test from 'node:test';
import assert from 'node:assert/strict';
import { consultarTodos } from '../../src/aplicacion/consultar-stock.js';

// Droguerías de mentira. "libre" busca por nombre y por código; "limitada" solo por código (como Del Sud con la API oficial).
let n = 0;
const libre = (nombre, catalogo) => ({ id: `libre${++n}`, nombre, url: 'x', user: 'u', pass: 'p', http: {
  login: async () => ({}),
  buscar: async (_s, q) => catalogo.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase()) || p.ean === q).map(p => ({ ...p })),
} });
const limitada = (nombre, porEan) => {
  const llamadas = [];
  return { llamadas, sitio: { id: `lim${++n}`, nombre, url: 'x', user: '0001', pass: 'p', soloCodigos: true, http: {
    login: async () => ({}),
    buscar: async (_s, q) => {
      llamadas.push(q);
      if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo busca por código'), { soloCodigos: true });
      return porEan[q] ? [{ nombre: porEan[q][0], stock: porEan[q][1], ean: q }] : [];
    },
  } } };
};
const ASOPRO = [{ nombre: 'AVENO EMULSION X 250', stock: 'Disponible', ean: '7793742004377' }, { nombre: 'AVENO CREMA', stock: 'Sin stock', ean: '7793742005459' }];

test('nombre en una droguería que solo busca por código: usa los códigos de barras que encontró la otra', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([d.sitio, a], ['aveno']);
  const delSud = filas.filter(f => f.drogueria === 'Del Sud');
  assert.deepEqual(delSud.map(f => [f.consulta, f.nombre, f.stock, f.ean]), [['aveno', 'AVENO 250 ML EMUL', 'Disponible', '7793742004377']]);
  assert.ok(!d.llamadas.includes('aveno') || d.llamadas.indexOf('aveno') === 0); // el nombre se intentó una vez (para saber si tiene catálogo)
  assert.deepEqual(d.llamadas.filter(q => /^\d+$/.test(q)).sort(), ['7793742004377', '7793742005459']);
  assert.equal(filas.filter(f => f.drogueria === 'Asoprofarma').length, 2);
  assert.equal(filas[0].drogueria, 'Del Sud');                                       // se conserva el orden pedido
});

test('nombre sin otra droguería que aporte códigos: aviso claro (no un error ni un "sin resultados" engañoso)', async () => {
  const d = limitada('Del Sud', {});
  const filas = await consultarTodos([d.sitio], ['aveno']);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].nombre, '-');
  assert.match(filas[0].stock, /solo busca por código/);
  assert.ok(!filas[0].stock.startsWith('error'));
});

test('nombre que ninguna otra droguería encuentra: Del Sud no pudo buscarlo y lo dice (no "sin resultados")', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([d.sitio, a], ['zzzz']);
  const delSud = filas.find(f => f.drogueria === 'Del Sud');
  assert.match(delSud.stock, /solo busca por código/);   // sin códigos de barras que probar, no se buscó: decir "sin resultados" engañaría
});

test('solo códigos de barras: todas las droguerías van en paralelo, sin esperar a las otras', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([a, d.sitio], ['7793742004377']);
  assert.deepEqual(filas.map(f => [f.drogueria, f.stock]), [['Asoprofarma', 'Disponible'], ['Del Sud', 'Disponible']]);
  assert.deepEqual(d.llamadas, ['7793742004377']);
});

// --- Camino rápido por nombre (catálogo local -> UNA llamada a la API) ---------------------------------------------
test('nombre con catálogo local: una sola llamada con todos los códigos, sin esperar a las otras droguerías ni probar el nombre', async () => {
  const eventos = [];
  const lenta = { id: `lenta${++n}`, nombre: 'Asoprofarma', url: 'x', user: 'u', pass: 'p', http: { login: async () => ({}),
    buscar: async () => { await new Promise(r => setTimeout(r, 250)); eventos.push('otra termina'); return []; } } };
  const delSud = { id: `dds${++n}`, nombre: 'Del Sud', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: { login: async () => ({}),
    buscar: async (_s, q) => { eventos.push(`buscar(${q})`); throw Object.assign(new Error('solo por código'), { soloCodigos: true }); },
    buscarCodigos: async (_s, codigos) => { eventos.push(`lote(${codigos.join(',')})`); return [
      { nombre: 'LOTRIAL 10 MG', stock: 'Disponible', codigo: '150010' }, { nombre: 'LOTRIAL 10 MG', stock: 'Disponible', codigo: '150010', ean: '7795345011608' },   // el mismo producto por dos caminos
      { nombre: 'LOTRIAL 5 MG', stock: 'Sin stock', codigo: '150500' }]; } } };
  const filas = await consultarTodos([delSud, lenta], ['lotrial'], { indice: () => ['150010', '150500', '7795345011608'] });
  const dds = filas.filter(f => f.drogueria === 'Del Sud');
  assert.deepEqual(dds.map(f => [f.consulta, f.nombre, f.stock]), [['lotrial', 'LOTRIAL 10 MG', 'Disponible'], ['lotrial', 'LOTRIAL 5 MG', 'Sin stock']]);   // sin duplicados
  assert.deepEqual(eventos.filter(e => e.startsWith('lote')), ['lote(150010,150500,7795345011608)']);                  // UNA llamada con todos los códigos
  assert.ok(!eventos.includes('buscar(lotrial)'));                                                                     // no se probó el nombre en la API
  assert.ok(eventos.indexOf('lote(150010,150500,7795345011608)') < eventos.indexOf('otra termina'));                  // sin esperar a la otra droguería
});

test('nombre sin coincidencias en el catálogo local: cae al camino de siempre (portal y códigos de las otras droguerías)', async () => {
  let lotes = 0;
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  d.sitio.http.buscarCodigos = async () => { lotes++; return []; };
  const filas = await consultarTodos([d.sitio, a], ['aveno'], { indice: () => [] });
  assert.equal(lotes, 0);
  assert.deepEqual(filas.filter(f => f.drogueria === 'Del Sud').map(f => f.nombre), ['AVENO 250 ML EMUL']);
});
