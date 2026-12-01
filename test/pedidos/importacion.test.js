import test from 'node:test';
import assert from 'node:assert/strict';
import { leerArchivo, decodificar } from '../../src/dominio/importacion.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const L = (...ls) => Buffer.from(ls.join('\r\n') + '\r\n', 'latin1');

// Líneas tomadas de los archivos de ejemplo de cada droguería.
const DELSUD = ['7791600659479  3CARO CUORE  LATA (EDT60 +DEO12', '7791969003630 12NIVEA CREME LATA X 150        '];
const SUIZO = ['7796285286644ADERMICINA crx30 g            001', '7793640002093ACTRON PED 4% susp.oral x100 m006'];

test('importar: lee los tres formatos (la cantidad y el nombre en su columna)', () => {
  assert.deepEqual(leerArchivo('delsud', L(...DELSUD)).items, [
    { ean: '7791600659479', cantidad: 3, nombre: 'CARO CUORE  LATA (EDT60 +DEO12' },
    { ean: '7791969003630', cantidad: 12, nombre: 'NIVEA CREME LATA X 150' },
  ]);
  assert.deepEqual(leerArchivo('asoprofarma', L(...DELSUD)).items.map(i => i.cantidad), [3, 12]);
  assert.deepEqual(leerArchivo('suizo', L(...SUIZO)).items, [
    { ean: '7796285286644', cantidad: 1, nombre: 'ADERMICINA crx30 g' },
    { ean: '7793640002093', cantidad: 6, nombre: 'ACTRON PED 4% susp.oral x100 m' },
  ]);
});

test('importar: tolera saltos LF, líneas en blanco y espacios finales recortados', () => {
  const r = leerArchivo('delsud', Buffer.from(`${DELSUD[0].trimEnd()}\n\n${DELSUD[1].trimEnd()}\n\n\n`, 'latin1'));
  assert.equal(r.items.length, 2); assert.equal(r.errores.length, 0);
});

test('importar: informa las líneas inválidas y no las carga', () => {
  const r = leerArchivo('delsud', L(DELSUD[0], 'ABC0000000000  1SIN CODIGO', '7791969003630  0CANTIDAD CERO', DELSUD[1]));
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.errores.map(e => e.linea), [2, 3]);
  assert.match(r.errores[0].motivo, /código de barras/);
  assert.match(r.errores[1].motivo, /cantidad/);
});

test('importar: avisa si se eligió la droguería equivocada o el archivo está vacío', () => {
  assert.throws(() => leerArchivo('suizo', L(...DELSUD)), /no tiene el formato de esta droguería/);
  assert.throws(() => leerArchivo('delsud', L(...SUIZO)), /no tiene el formato/);
  assert.throws(() => leerArchivo('delsud', Buffer.from('\r\n\r\n')), /vacío/);
  assert.throws(() => leerArchivo('otra', L(...DELSUD)), /no tiene formato/);
});

test('importar: interpreta las tildes de cada codificación', () => {
  // Suizo / Del Sud: cp850 (á = 0xA0, í = 0xA1, ó = 0xA2, Ó = 0xE0, 0xFF = espacio duro)
  assert.equal(decodificar(Buffer.from([0x63, 0xa0, 0x70, 0x73, 0xa1, 0xa2, 0xe0, 0xff, 0x58]), 'suizo'), 'cápsíóÓ X');
  // Asoprofarma mezcla cp850 (Ñ = 0xA5) y Windows (Ñ = 0xD1)
  assert.equal(decodificar(Buffer.from([0x50, 0xa5, 0x41, 0x20, 0x53, 0xd1, 0x4f]), 'asoprofarma'), 'PÑA SÑO');
  assert.equal(decodificar(Buffer.from('BAÑO', 'utf8'), 'delsud'), 'BAÑO');                // UTF-8 válido también sirve
  assert.equal(decodificar(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ABC')]), 'suizo'), 'ABC'); // sin BOM
});
