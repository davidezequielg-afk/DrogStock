import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// agrupar.js es un script del navegador (funciones globales, sin imports): se carga en un contexto aparte para probarlo.
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../../public/js/agrupar.js', import.meta.url), 'utf8') + '\nthis.agruparProductos = agruparProductos; this.mismaPresentacion = mismaPresentacion;', ctx);
const { agruparProductos, mismaPresentacion } = ctx;

const f = (drogueria, nombre, stock = 'Disponible', ean) => ({ drogueria, nombre, stock, ...(ean && { ean }) });
const lineas = grupos => JSON.parse(JSON.stringify(grupos.map(g => Object.values(g.celdas).map(c => `${c.drogueria}:${c.nombre}`))));   // (JSON: los arreglos vienen de otro contexto de vm)

test('el mismo producto escrito distinto en cada droguería sale UNA vez (caso real: LOTEMAX)', () => {
  const g = agruparProductos([
    f('Asoprofarma', 'LOTEMAX GTS X 5 ML', 'Disponible', '7790000000011'),
    f('Suizo', 'LOTEMAX 05% SUS OFT X 5ML'),
    f('Del Sud', 'LOTEMAX 0,5% 5 ML SUSP'),
  ]);
  assert.equal(g.length, 1);
  assert.deepEqual(Object.keys(g[0].celdas).sort(), ['Asoprofarma', 'Del Sud', 'Suizo']);
});

test('sin importar el orden en que llegan las droguerías, se juntan igual', () => {
  const filas = [f('Del Sud', 'LOTEMAX 0,5% 5 ML SUSP'), f('Suizo', 'LOTEMAX 05% SUS OFT X 5ML'), f('Asoprofarma', 'LOTEMAX GTS X 5 ML')];
  assert.equal(agruparProductos(filas).length, 1);
  assert.equal(agruparProductos([...filas].reverse()).length, 1);
});

test('presentaciones DISTINTAS no se juntan', () => {
  assert.equal(mismaPresentacion('LACTULON JBE X 120 ML', 'LACTULON JBE X 250 ML'), false);
  assert.equal(mismaPresentacion('LOTRIAL 5 MG X 60', 'LOTRIAL 10 MG X 30'), false);
  assert.equal(mismaPresentacion('ACTRON PED 4%', 'ACTRON 600 CAPS'), false);
  assert.equal(mismaPresentacion('LOTEMAX GTS X 5 ML', 'LOTEMAX 0,5% 10 ML SUSP'), false);      // 5 ml no es 10 ml
  assert.equal(mismaPresentacion('LOTEMAX 0,5% 5 ML', 'LOTEMAX 1% 5 ML'), false);                  // 0,5% no es 1%
  assert.equal(mismaPresentacion('LOTEMAX 0,5% 5 ML', 'LOTRIAL 0,5% 5 ML'), false);                // otra marca
  assert.equal(mismaPresentacion('KIT LACTULON', 'LACTULON JBE X 120'), false);                    // sin números en uno: no se adivina
  // misma marca y mismos números pero distinta forma farmacéutica: son productos distintos
  assert.equal(mismaPresentacion('FOSTRAL 5 MG X 30 COMP', 'FOSTRAL 5 MG X 30 JBE'), false);
  assert.equal(mismaPresentacion('LOTEMAX 0,5% 3,5 GR UNG', 'LOTEMAX 0,5% 3,5 ML SUSP'), false);
  assert.equal(mismaPresentacion('LOTEMAX GTS X 5 ML', 'LOTEMAX 0,5% 5 ML SUSP'), true);              // gotas y suspensión: la misma familia (líquido)
  const g = agruparProductos([f('Suizo', 'LACTULON JBE X 120 ML'), f('Del Sud', 'LACTULON JBE X 250 ML'), f('Suizo', 'LACTULON JBE X 250 ML')]);
  assert.deepEqual(lineas(g), [['Suizo:LACTULON JBE X 120 ML'], ['Del Sud:LACTULON JBE X 250 ML', 'Suizo:LACTULON JBE X 250 ML']]);
});

test('lo de antes sigue igual: por código de barras, abreviaturas y sin pisarse dentro de una misma droguería', () => {
  assert.equal(agruparProductos([f('Asoprofarma', 'A DISTINTO', 'x', '7791111111111'), f('Del Sud', 'OTRO NOMBRE', 'x', '7791111111111')]).length, 1);   // mismo código de barras
  assert.equal(agruparProductos([f('Suizo', 'LACTULON PVO X 8 SOBRES'), f('Del Sud', 'LACTULON PVO X 8 SOB')]).length, 1);
  // dos productos de la MISMA droguería nunca comparten celda
  const g = agruparProductos([f('Suizo', 'LOTEMAX 05% SUS OFT X 5ML'), f('Suizo', 'LOTEMAX 0,5% 5 ML SUSP')]);
  assert.equal(g.length, 2);
  assert.ok(g.every(x => Object.keys(x.celdas).length === 1));
});
