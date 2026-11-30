import test from 'node:test';
import assert from 'node:assert/strict';
import { crearUsuarios, hashClave } from '../../src/aplicacion/usuarios.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
// Cuenta tal como la guardaba la versión anterior: clave más larga y sin el marcador de formato.
const anterior = async (usuario, clave, extra = {}) => ({ usuario, rol: 'usuario', activo: true, clave: await hashClave(clave), creado: '2026-01-01T00:00:00.000Z', ...extra });
const conCuentas = async (...cuentas) => { const alm = memoria(); alm.guardar({ usuarios: cuentas }); return { alm, us: crearUsuarios(alm) }; };

test('versión anterior: entra con la clave sin sus últimos 2 números y queda con esa clave de 4', async () => {
  const { alm, us } = await conCuentas(await anterior('ana', '123456'));
  assert.deepEqual(await us.verificar('ana', '1234'), { usuario: 'ana', rol: 'usuario' });
  assert.equal(alm.leer().usuarios[0].formato, 'pin4');
  // a partir de ahí es una cuenta común de 4 números: la clave larga ya no sirve
  assert.ok(await us.verificar('ana', '1234'));
  assert.equal(await us.verificar('ana', '123456'), null);
  assert.equal(await us.verificar('ana', '1235'), null);
});

test('versión anterior: con la clave completa también entra, y pasa a la de 4 números', async () => {
  const { us } = await conCuentas(await anterior('beto', '987654'));
  assert.ok(await us.verificar('beto', '987654'));
  assert.ok(await us.verificar('beto', '9876'));
  assert.equal(await us.verificar('beto', '987654'), null);
});

test('versión anterior: cualquier final de 2 dígitos sirve (00 a 99), y una clave distinta no', async () => {
  for (const fin of ['00', '07', '99']) {
    const { us } = await conCuentas(await anterior('u' + fin, '5555' + fin));
    assert.ok(await us.verificar('u' + fin, '5555'), fin);
  }
  const { us } = await conCuentas(await anterior('carla', '246810'));
  assert.equal(await us.verificar('carla', '2469'), null);
  assert.equal(await us.verificar('carla', '246'), null);
  assert.equal(await us.verificar('carla', 'abcd'), null);
  assert.ok(await us.verificar('carla', '2468'));                                 // y las equivocadas no la rompieron
});

test('versión anterior: una clave que no es de 6 números sigue sirviendo tal cual y no se convierte', async () => {
  const { alm, us } = await conCuentas(await anterior('dani', 'secreta1'));
  assert.equal(await us.verificar('dani', '1234'), null);
  assert.ok(await us.verificar('dani', 'secreta1'));
  assert.equal(alm.leer().usuarios[0].formato, undefined);
  await us.cambiarClave('dani', '4321');                                           // el administrador se la cambia
  assert.equal(alm.leer().usuarios[0].formato, 'pin4');
  assert.ok(await us.verificar('dani', '4321'));
});

test('versión anterior: un usuario desactivado no entra ni se convierte, y no se toca a los demás', async () => {
  const { alm, us } = await conCuentas(await anterior('eva', '111122', { activo: false }), await anterior('fer', '333344'));
  assert.equal(await us.verificar('eva', '1111'), null);
  assert.equal(alm.leer().usuarios[0].formato, undefined);
  assert.equal(alm.leer().usuarios[1].formato, undefined);                         // fer no entró: sigue igual
  assert.ok(await us.verificar('fer', '3333'));
  assert.equal(alm.leer().usuarios[0].clave === (await anterior('x', 'y')).clave, false);
});

test('versión anterior: la primera vez tarda poco y las cuentas nuevas no hacen la búsqueda extra', async () => {
  const { us } = await conCuentas(await anterior('gus', '121299'));
  const t = Date.now();
  assert.ok(await us.verificar('gus', '1212'));
  assert.ok(Date.now() - t < 5000, `tardó ${Date.now() - t} ms`);
  await us.crear({ usuario: 'hugo', clave: '7777' });
  assert.equal(await us.verificar('hugo', '7778'), null);                          // cuenta nueva: formato pin4, sin fallback
  assert.ok(await us.verificar('hugo', '7777'));
});
