import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrarCatalogo, estadoDeStock, combinar, normalizar } from '../../src/infraestructura/portales/asoprofarma.js';

const catalogo = () => [
  { t: 8000201, cb: '7793742005459', cb1: '7793742005459', n: 'AVENO ACO INFANTIL X 250  ', d: 'ACONDICIONADOR' },
  { t: 8000202, cb: '7790000000002', cb1: '', n: 'AVENO CR FAC HIDRA X 50 G', d: '' },
  { t: 9000001, cb: '7791111111111', cb1: '', n: 'NIVEA CREMA ÓLEO', d: 'Crema X 100 ML' },
  { t: 9000002, cb: '7792222222222', cb1: '', n: 'IBUEVANOL 400', d: 'COMP X 20' },
];

test('normalizar quita acentos y mayúsculas', () => {
  assert.equal(normalizar('ÓLEO Crémé'), 'oleo creme');
});

test('filtrarCatalogo: por palabras (todas deben estar), sin importar acentos ni mayúsculas', () => {
  assert.deepEqual(filtrarCatalogo(catalogo(), 'aveno').map(p => p.t), [8000201, 8000202]);
  assert.deepEqual(filtrarCatalogo(catalogo(), 'nivea oleo').map(p => p.t), [9000001]);
  assert.deepEqual(filtrarCatalogo(catalogo(), 'crema 100').map(p => p.t), [9000001]); // también mira la presentación
  assert.deepEqual(filtrarCatalogo(catalogo(), 'aveno nivea'), []);
  assert.deepEqual(filtrarCatalogo(catalogo(), '   '), []);
});

test('filtrarCatalogo: los que tienen las palabras en el nombre van antes que los que solo las tienen en la presentación', () => {
  const cat = [
    { t: 1, cb: '', cb1: '', n: 'LABELLO PROT LAB', d: 'NIVEA STICK' },
    { t: 2, cb: '', cb1: '', n: 'NIVEA CREMA', d: '' },
  ];
  assert.deepEqual(filtrarCatalogo(cat, 'nivea').map(p => p.t), [2, 1]);
});

test('filtrarCatalogo: por código de barras o troquel', () => {
  assert.deepEqual(filtrarCatalogo(catalogo(), '7793742005459').map(p => p.t), [8000201]);
  assert.deepEqual(filtrarCatalogo(catalogo(), '9000002').map(p => p.t), [9000002]);
});

test('filtrarCatalogo respeta el máximo', () => {
  assert.equal(filtrarCatalogo(catalogo(), 'x', 2).length, 2);
});

test('estadoDeStock: 2 = Disponible, 1 = Sin stock, otros se informan tal cual', () => {
  assert.equal(estadoDeStock(2), 'Disponible');
  assert.equal(estadoDeStock(1), 'Sin stock');
  assert.equal(estadoDeStock(0), 'Stock código 0');
  assert.equal(estadoDeStock(undefined), 'Sin dato');
});

test('combinar une candidatos con los precios por troquel y limpia el nombre', () => {
  const cands = filtrarCatalogo(catalogo(), 'aveno');
  assert.deepEqual(combinar(cands, [{ troquel: 8000201, stock: 2 }, { troquel: 8000202, stock: 1 }]), [
    { nombre: 'AVENO ACO INFANTIL X 250', stock: 'Disponible', ean: '7793742005459' },
    { nombre: 'AVENO CR FAC HIDRA X 50 G', stock: 'Sin stock', ean: '7790000000002' },
  ]);
  assert.equal(combinar(cands, undefined)[0].stock, 'Sin dato');
});

test('filtrarCatalogo: lo que EMPIEZA con lo escrito va primero (buscando «lot» antes LOTRIAL que AUSTRALIAN GOLD LOTION)', () => {
  const cat = [{ n: 'AUSTRALIAN GOLD LOTION INST', d: '' }, { n: 'BROWN BEE TAN LOTION', d: '' }, { n: 'LOTRIAL 10 MG', d: '' }, { n: 'CHER BODY LOT X100', d: '' }, { n: 'LOTUS CREMA', d: '' }, { n: 'ÁLOTO X', d: '' }];
  assert.deepEqual(filtrarCatalogo(cat, 'lot').map(p => p.n), ['LOTRIAL 10 MG', 'LOTUS CREMA', 'ÁLOTO X', 'AUSTRALIAN GOLD LOTION INST', 'BROWN BEE TAN LOTION', 'CHER BODY LOT X100']);
  assert.deepEqual(filtrarCatalogo(cat, 'LÓT').map(p => p.n).slice(0, 2), ['LOTRIAL 10 MG', 'LOTUS CREMA']);   // sin tildes ni mayúsculas
});
