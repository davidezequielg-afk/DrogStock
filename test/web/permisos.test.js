import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { permisosDe, PREDETERMINADOS, PERMISOS } from '../../src/dominio/permisos.js';
import { crearPermisos } from '../../src/aplicacion/permisos.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('permisos: solo existe «Lista de faltas»; sin configurar el encargado la ve y el usuario no; el admin tiene todo', () => {
  assert.deepEqual(PERMISOS.map(p => p.id), ['faltas']);
  assert.deepEqual(permisosDe({}, 'encargado'), PREDETERMINADOS.encargado);
  assert.equal(permisosDe({}, 'encargado').faltas, true);
  assert.equal(permisosDe({}, 'usuario').faltas, false);
  assert.ok(Object.values(permisosDe({}, 'admin')).every(Boolean));
  const ps = crearPermisos(memoria());
  ps.guardar('usuario', { faltas: true, inventado: true });
  assert.equal(ps.de('usuario').faltas, true);
  assert.equal('inventado' in ps.de('usuario'), false);   // lo desconocido se ignora
  ps.guardar('usuario', { faltas: 'si' });                // un valor que no es verdadero/falso se ignora
  assert.equal(ps.de('usuario').faltas, true);
  assert.equal(ps.de('encargado').faltas, true);          // el otro rol no cambió
  assert.throws(() => ps.guardar('admin', { faltas: false }), /no se puede configurar/);
});

test('HTTP: el admin define quién ve la lista de faltas; la lista de productos es solo del admin', async () => {
  const usuarios = crearUsuarios(memoria());
  for (const [u, rol] of [['jefe', 'admin'], ['enc', 'encargado'], ['ana', 'usuario']]) await usuarios.crear({ usuario: u, clave: '1234', rol });
  const srv = http.createServer(crearManejador({ usuarios, permisos: crearPermisos(memoria()), sitios: () => [{ id: 'suizo', nombre: 'Suizo' }] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const llamar = async (ruta, cookie, cuerpo) => { const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: cuerpo && JSON.stringify(cuerpo) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const archivo = Buffer.from('7796285286644ADERMICINA crx30 g            001\r\n').toString('base64');
  try {
    const [jefe, enc, ana] = [await entrar('jefe'), await entrar('enc'), await entrar('ana')];
    // solo el admin ve y cambia los permisos
    assert.equal((await llamar('/api/permisos', enc)).status, 403);
    assert.equal((await llamar('/api/permisos', enc, { rol: 'usuario', permisos: { faltas: true } })).status, 403);
    assert.deepEqual((await llamar('/api/permisos', jefe)).body.permisos.map(p => p.id), ['faltas']);
    // /api/yo informa los permisos efectivos
    assert.equal((await llamar('/api/yo', ana)).body.permisos.faltas, false);
    assert.equal((await llamar('/api/yo', enc)).body.permisos.faltas, true);
    // el servidor hace cumplir el permiso de la lista de faltas
    assert.equal((await llamar('/api/faltas/buscar', ana, { archivo })).status, 403);
    assert.equal((await llamar('/api/faltas/buscar', enc, { archivo })).status, 200);
    assert.equal((await llamar('/api/permisos', jefe, { rol: 'usuario', permisos: { faltas: true } })).status, 200);
    assert.equal((await llamar('/api/permisos', jefe, { rol: 'encargado', permisos: { faltas: false } })).status, 200);
    assert.equal((await llamar('/api/faltas/buscar', ana, { archivo })).status, 200);
    assert.equal((await llamar('/api/faltas/buscar', enc, { archivo })).status, 403);
    // la lista de productos y los catálogos son solo del administrador: no hay permiso que lo cambie
    assert.equal((await llamar('/api/productos', enc)).status, 403);
    assert.equal((await llamar('/api/productos', ana)).status, 403);
    assert.equal((await llamar('/api/productos', jefe)).status, 200);
    // un rol que no existe no se configura
    assert.equal((await llamar('/api/permisos', jefe, { rol: 'admin', permisos: { faltas: false } })).status, 400);
    // ya no existen las rutas de pedidos
    for (const ruta of ['/api/pedidos', '/api/exportar?drogueria=suizo', '/api/faltantes', '/api/seguimiento']) assert.equal((await llamar(ruta, jefe)).status, 404);
  } finally { srv.close(); srv.closeAllConnections(); }
});
