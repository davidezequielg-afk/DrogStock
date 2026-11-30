import test from 'node:test';
import assert from 'node:assert/strict';
import { esCodigo, filaError, filaSinResultados, filaProducto, sitioConfigurado, faltantesDeConfiguracion } from '../../src/dominio/resultado.js';

test('esCodigo: solo dígitos y 5 o más', () => {
  assert.equal(esCodigo('7793742005565'), true);
  assert.equal(esCodigo('1234'), false);
  assert.equal(esCodigo('aveno'), false);
  assert.equal(esCodigo('aveno 400'), false);
});

test('filas de resultado', () => {
  assert.deepEqual(filaProducto('D', 'q', { nombre: 'N', stock: 'Si' }), { drogueria: 'D', consulta: 'q', nombre: 'N', stock: 'Si' });
  assert.equal(filaSinResultados('D', 'q').stock, 'sin resultados');
  assert.equal(filaError('D', 'q', new Error('falló\nlínea 2')).stock, 'error: falló');
});

test('sitioConfigurado: la API directa por cuenta (soloCodigos) no necesita URL', () => {
  assert.equal(sitioConfigurado({ soloCodigos: true, url: '', user: '0000010840', pass: 'x' }), true);
  assert.equal(sitioConfigurado({ soloCodigos: true, url: 'u', user: '0000010840', pass: '' }), false);
  assert.equal(sitioConfigurado({ url: '', user: 'a', pass: 'b' }), false);   // el resto sigue exigiendo la URL
});

test('sitioConfigurado exige url, usuario y clave', () => {
  assert.equal(sitioConfigurado({ url: 'u', user: 'a', pass: 'b' }), true);
  assert.equal(sitioConfigurado({ url: 'u', user: 'a', pass: '' }), false);
});

test('faltantesDeConfiguracion dice exactamente qué variable del .env falta', () => {
  assert.deepEqual(faltantesDeConfiguracion({ id: 'delsud', soloCodigos: true, user: '0000010840', pass: '' }), ['DELSUD_PASS']);
  assert.deepEqual(faltantesDeConfiguracion({ id: 'delsud', soloCodigos: true, user: '', pass: '' }), ['DELSUD_USER', 'DELSUD_PASS']);
  assert.deepEqual(faltantesDeConfiguracion({ id: 'delsud', soloCodigos: true, user: '1', pass: 'x' }), []);       // sin URL: bien
  assert.deepEqual(faltantesDeConfiguracion({ id: 'suizo', url: '', user: 'a', pass: 'b' }), ['SUIZO_URL']);
  assert.deepEqual(faltantesDeConfiguracion({ id: 'asoprofarma', manual: true, url: '' }), ['ASOPROFARMA_URL']);
  assert.deepEqual(faltantesDeConfiguracion({ id: 'asoprofarma', manual: true, url: 'x' }), []);
});
