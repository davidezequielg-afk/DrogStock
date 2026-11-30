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

import { ipDe, esHttps, cookieSesion, mismoOrigen } from '../../src/interfaces/web/auth.js';
const pedido = (headers, extra = {}) => ({ headers, socket: { remoteAddress: '10.0.0.2', ...extra } });

test('detrás de un proxy (TRUST_PROXY): IP real, https y cookie Secure; sin proxy no se confía en esas cabeceras', () => {
  const r = pedido({ 'x-forwarded-for': '190.1.2.3, 10.0.0.1', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'stock.ejemplo.com', host: 'stock:3000', origin: 'https://stock.ejemplo.com' });
  assert.equal(ipDe(r, true), '190.1.2.3');
  assert.equal(esHttps(r, true), true);
  assert.equal(mismoOrigen(r, true), true);
  // sin confiar en el proxy, un visitante no puede falsificar su IP ni hacerse pasar por https
  assert.equal(ipDe(r, false), '10.0.0.2');
  assert.equal(esHttps(r, false), false);
  assert.equal(mismoOrigen(r, false), false);
  assert.match(cookieSesion('t', true), /; Secure$/);
  assert.doesNotMatch(cookieSesion('t', false), /Secure/);
  assert.equal(esHttps(pedido({}, { encrypted: true }), false), true);   // https directo
});
