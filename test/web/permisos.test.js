import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { permisosDe, PREDETERMINADOS } from '../../src/dominio/permisos.js';
import { crearPermisos } from '../../src/aplicacion/permisos.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('permisos: sin configurar rigen los de siempre; el admin tiene todo; se guarda por rol y se ignora lo desconocido', () => {
  assert.deepEqual(permisosDe({}, 'encargado'), PREDETERMINADOS.encargado);
  assert.equal(permisosDe({}, 'usuario').pedir, true);
  assert.equal(permisosDe({}, 'usuario').exportar, false);
  assert.ok(Object.values(permisosDe({}, 'admin')).every(Boolean));
  const ps = crearPermisos(memoria());
  ps.guardar('usuario', { exportar: true, inventado: true, pedir: 'si' });
  assert.equal(ps.de('usuario').exportar, true);
  assert.equal(ps.de('usuario').pedir, true);           // un valor que no es verdadero/falso se ignora
  assert.equal('inventado' in ps.de('usuario'), false);
  assert.equal(ps.de('encargado').exportar, true);       // el otro rol no cambió
  assert.throws(() => ps.guardar('admin', { pedir: false }), /no se puede configurar/);
});

test('HTTP: el admin define qué puede cada rol y el servidor lo hace cumplir', async () => {
  const usuarios = crearUsuarios(memoria());
  for (const [u, rol] of [['jefe', 'admin'], ['enc', 'encargado'], ['ana', 'usuario']]) await usuarios.crear({ usuario: u, clave: '1234', rol });
  const pedidos = crearPedidos(memoria());
  const permisos = crearPermisos(memoria());
  const srv = http.createServer(crearManejador({ usuarios, pedidos, permisos, sitios: () => [{ id: 'suizo', nombre: 'Suizo' }] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const pedir = async (ruta, cookie, cuerpo) => { const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: cuerpo && JSON.stringify(cuerpo) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const [jefe, enc, ana] = [await entrar('jefe'), await entrar('enc'), await entrar('ana')];
    const item = { items: [{ drogueria: 'Suizo', nombre: 'X', cantidad: 1 }] };
    // solo el admin ve y cambia los permisos
    assert.equal((await pedir('/api/permisos', enc)).status, 403);
    assert.equal((await pedir('/api/permisos', enc, { rol: 'usuario', permisos: { exportar: true } })).status, 403);
    assert.equal((await pedir('/api/permisos', jefe)).body.permisos.length > 3, true);
    // /api/yo informa los permisos efectivos
    assert.equal((await pedir('/api/yo', ana)).body.permisos.exportar, false);
    assert.equal((await pedir('/api/yo', enc)).body.permisos.exportar, true);
    assert.equal((await pedir('/api/yo', jefe)).body.permisos.productos, true);
    // el encargado ve todos los pedidos; el usuario solo los suyos
    assert.equal((await pedir('/api/pedidos', ana, item)).status, 201);
    assert.equal((await pedir('/api/pedidos', enc, item)).status, 201);
    assert.equal((await pedir('/api/pedidos', enc)).body.length, 2);
    assert.equal((await pedir('/api/pedidos', ana)).body.length, 1);
    assert.equal((await pedir('/api/productos', ana)).status, 403);
    // el admin le da «productos» al usuario y le quita «ver todos» y «resolver» al encargado
    assert.equal((await pedir('/api/permisos', jefe, { rol: 'usuario', permisos: { productos: true } })).status, 200);
    assert.equal((await pedir('/api/permisos', jefe, { rol: 'encargado', permisos: { verTodos: false, resolver: false } })).status, 200);
    assert.equal((await pedir('/api/productos', ana)).status, 200);
    assert.equal((await pedir('/api/pedidos', enc)).body.length, 1);
    assert.equal((await pedir('/api/pedidos/1/resolver', enc, { drogueria: 'Suizo', estado: 'enviado' })).status, 403);
    // sin «pedir» no se puede crear un pedido
    await pedir('/api/permisos', jefe, { rol: 'usuario', permisos: { pedir: false } });
    assert.equal((await pedir('/api/pedidos', ana, item)).status, 403);
    // un rol que no existe no se configura
    assert.equal((await pedir('/api/permisos', jefe, { rol: 'admin', permisos: { pedir: false } })).status, 400);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('HTTP: cancelar un pedido sin trabajar — lo puede su dueño o quien resuelve; otro usuario no', async () => {
  const usuarios = crearUsuarios(memoria());
  for (const [u, rol] of [['enc', 'encargado'], ['ana', 'usuario'], ['luis', 'usuario']]) await usuarios.crear({ usuario: u, clave: '1234', rol });
  const pedidos = crearPedidos(memoria());
  const srv = http.createServer(crearManejador({ usuarios, pedidos, permisos: crearPermisos(memoria()), sitios: () => [{ id: 'suizo', nombre: 'Suizo' }] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const post = async (ruta, cookie, cuerpo = {}) => (await fetch(base + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(cuerpo) })).status;
  try {
    const [enc, ana, luis] = [await entrar('enc'), await entrar('ana'), await entrar('luis')];
    const nuevo = () => post('/api/pedidos', ana, { items: [{ drogueria: 'Suizo', nombre: 'X', cantidad: 1 }] });
    await nuevo(); await nuevo(); await nuevo();
    assert.equal(await post('/api/pedidos/1/cancelar', luis), 403);                 // otro usuario: no
    assert.equal(await post('/api/pedidos/1/cancelar', ana), 200);                  // su dueña: sí
    assert.equal(await post('/api/pedidos/1/cancelar', ana), 400);                  // ya cancelado
    assert.equal(await post('/api/pedidos/2/cancelar', enc), 200);                  // el encargado también
    await post('/api/pedidos/3/resolver', enc, { drogueria: 'Suizo', estado: 'en_carrito' });
    assert.equal(await post('/api/pedidos/3/cancelar', ana), 400);                  // ya lo están trabajando
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('HTTP: «ver los productos en falta» deja a un usuario ver TODOS los faltantes (solo lectura) y se puede quitar', async () => {
  const { crearFaltantes } = await import('../../src/aplicacion/faltantes.js');
  const usuarios = crearUsuarios(memoria());
  for (const [u, rol] of [['jefe', 'admin'], ['ana', 'usuario'], ['luis', 'usuario']]) await usuarios.crear({ usuario: u, clave: '1234', rol });
  const faltantes = crearFaltantes(memoria());
  const pedidos = crearPedidos(memoria());
  const ped = pedidos.crear({ usuario: 'luis', items: [{ drogueria: 'Suizo', nombre: 'LOTRIAL', cantidad: 2, ean: '7795345011608', stock: 'Sin stock' }] }, ['Suizo']);
  faltantes.registrar(ped);
  const srv = http.createServer(crearManejador({ usuarios, pedidos, faltantes, permisos: crearPermisos(memoria()), sitios: () => [{ id: 'suizo', nombre: 'Suizo' }] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const llamar = async (ruta, cookie, cuerpo) => { const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: cuerpo && JSON.stringify(cuerpo) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const [jefe, ana] = [await entrar('jefe'), await entrar('ana')];
    assert.equal((await llamar('/api/faltantes', ana)).body.length, 1);                       // ana no pidió eso, pero lo ve
    assert.equal((await llamar('/api/faltantes/revisar', ana, {})).status, 403);              // y no puede gestionarlo
    await llamar('/api/permisos', jefe, { rol: 'usuario', permisos: { verFaltantes: false } });
    assert.equal((await llamar('/api/faltantes', ana)).body.length, 0);                       // sin el permiso solo ve lo que pidió ella
  } finally { srv.close(); srv.closeAllConnections(); }
});
