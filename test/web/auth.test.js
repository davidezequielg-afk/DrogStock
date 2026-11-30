import test from 'node:test';
import assert from 'node:assert/strict';
import { autorizado } from '../../src/interfaces/web/auth.js';

const basic = (u, p) => ({ headers: { authorization: 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64') } });
const cfg = { usuario: 'stock', clave: 'secreta:con:dos puntos' };

test('sin clave configurada no se pide autenticación', () => {
  assert.equal(autorizado({ headers: {} }, { usuario: 'stock', clave: '' }), true);
});

test('con clave: acepta credenciales correctas (incluida una clave con ":")', () => {
  assert.equal(autorizado(basic('stock', 'secreta:con:dos puntos'), cfg), true);
});

test('con clave: rechaza incorrectas, ausentes o malformadas', () => {
  assert.equal(autorizado(basic('stock', 'mala'), cfg), false);
  assert.equal(autorizado(basic('otro', 'secreta:con:dos puntos'), cfg), false);
  assert.equal(autorizado({ headers: {} }, cfg), false);
  assert.equal(autorizado({ headers: { authorization: 'Basic ' + Buffer.from('sinpuntos').toString('base64') } }, cfg), false);
});
