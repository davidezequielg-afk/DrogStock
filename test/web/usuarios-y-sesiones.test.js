import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('usuarios: crea, verifica, no guarda la clave en claro y protege al único admin', async () => {
  const alm = memoria();
  const us = crearUsuarios(alm);
  await us.crear({ usuario: 'Ana', clave: '1234', rol: 'admin' });
  assert.ok(!JSON.stringify(alm.leer()).includes('1234'));
  assert.deepEqual(await us.verificar('ana', '1234'), { usuario: 'ana', rol: 'admin' });
  assert.equal(await us.verificar('ana', 'mala'), null);
  assert.equal(await us.verificar('nadie', '1234'), null);
  await assert.rejects(us.crear({ usuario: 'ana', clave: '5678' }), /ya existe/);
  await assert.rejects(us.crear({ usuario: 'b', clave: '5678' }), /usuario debe/);
  await assert.rejects(us.crear({ usuario: 'beto', clave: '123' }), /4 números/);
  await assert.rejects(us.crear({ usuario: 'beto', clave: 'abcd' }), /4 números/);
  await assert.rejects(us.crear({ usuario: 'beto', clave: '12345' }), /4 números/);
  assert.throws(() => us.setActivo('ana', false), /único administrador/);
  await us.crear({ usuario: 'beto', clave: '4321' });
  us.setActivo('beto', false);
  assert.equal(await us.verificar('beto', '4321'), null);
  assert.equal(us.obtener('beto'), null);
});

test('límite de intentos y vencimiento de sesión', () => {
  let t = 0;
  const lim = crearLimite({ intentos: 2, ventanaMs: 100, reloj: () => t });
  lim.fallo('k'); assert.equal(lim.bloqueado('k'), false);
  lim.fallo('k'); assert.equal(lim.bloqueado('k'), true);
  t = 500; assert.equal(lim.bloqueado('k'), false);
  const s = crearSesiones({ reloj: () => t });
  const tok = s.crear('ana'); assert.equal(s.usuarioDe(tok), 'ana');
  t += 13 * 3600 * 1000; assert.equal(s.usuarioDe(tok), null);
});

// --- Recorrido completo por HTTP -------------------------------------------------------------------------
test('HTTP: ver el stock no pide usuario; el login, la sesión y los permisos de usuarios', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '2222', rol: 'admin' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  const sitios = () => [{ id: 'd1', nombre: 'D1' }, { id: 'd2', nombre: 'D2' }];
  const manejar = crearManejador({ usuarios, sesiones: crearSesiones(), limite: crearLimite(), sitios });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie } = {}) => {
    const r = await fetch(base + ruta, { redirect: 'manual', method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body: await r.json().catch(() => null) };
  };
  try {
    assert.equal((await pedir('/api/sitios')).status, 200);                       // ver el stock NO pide usuario
    assert.equal((await pedir('/')).status, 200);
    assert.equal((await pedir('/api/yo')).body.usuario, null);                     // anónimo: sin usuario
    assert.equal((await pedir('/api/usuarios')).status, 401);                      // administrar sí exige iniciar sesión
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'ana', clave: 'mala' } })).status, 401);
    const ana = (await pedir('/api/login', { cuerpo: { usuario: 'ana', clave: '1111' } })).cookie;
    const jefe = (await pedir('/api/login', { cuerpo: { usuario: 'jefe', clave: '2222' } })).cookie;
    assert.ok(ana && jefe);
    assert.equal((await pedir('/api/usuarios', { cookie: ana })).status, 403);

    // El encargado no administra usuarios.
    const enc = (await pedir('/api/login', { cuerpo: { usuario: 'enc', clave: '3333' } })).cookie;
    assert.equal((await pedir('/api/usuarios', { cookie: enc })).status, 403);
    assert.equal((await pedir('/api/usuarios', { cookie: enc, cuerpo: { usuario: 'x1x', clave: '9999', rol: 'admin' } })).status, 403);
    assert.equal((await pedir('/api/usuarios', { cookie: jefe, cuerpo: { usuario: 'nuevo', clave: '9999', rol: 'inventado' } })).status, 400);
    assert.equal((await pedir('/api/usuarios', { cookie: jefe, cuerpo: { usuario: 'nuevo', clave: '9999', rol: 'encargado' } })).status, 201);

    // Desactivar a un usuario le corta la sesión al instante.
    assert.equal((await pedir('/api/usuarios/ana/activo', { cookie: jefe, cuerpo: { activo: false } })).status, 200);
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, null);
    assert.equal((await pedir('/api/usuarios', { cookie: ana })).status, 401);
  } finally { srv.close(); }
});

test('HTTP: con ACCESO_CLAVE se pide la clave compartida para todo, incluso ver el stock', async () => {
  const manejar = crearManejador({ usuarios: crearUsuarios(memoria()), sitios: () => [], accesoOk: req => req.headers.authorization === 'Basic ok' });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${srv.address().port}/api/sitios`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: 'Basic ok' } })).status, 200);
  } finally { srv.close(); }
});

test('usuarios: renombrar y eliminar, con las protecciones necesarias', async () => {
  const us = crearUsuarios(memoria());
  await us.crear({ usuario: 'jefe', clave: '1234', rol: 'admin' });
  await us.crear({ usuario: 'ana', clave: '4321' });
  assert.equal(us.renombrar('ana', 'Anita'), 'anita');
  assert.deepEqual(await us.verificar('anita', '4321'), { usuario: 'anita', rol: 'usuario' }); // conserva la clave
  assert.equal(await us.verificar('ana', '4321'), null);
  assert.throws(() => us.renombrar('anita', 'jefe'), /ya existe/);
  assert.throws(() => us.renombrar('anita', 'x'), /usuario debe/);
  assert.throws(() => us.renombrar('nadie', 'otro'), /no existe/);
  assert.throws(() => us.eliminar('jefe'), /único administrador/);
  us.eliminar('anita');
  assert.deepEqual(us.listar().map(u => u.usuario), ['jefe']);
  assert.equal(await us.verificar('anita', '4321'), null);
});

test('HTTP: el admin renombra y elimina usuarios; no puede eliminarse a sí mismo', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '2222', rol: 'admin' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const manejar = crearManejador({ usuarios, sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [{ id: 'd1', nombre: 'D1' }] });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body: await r.json().catch(() => null) };
  };
  try {
    const jefe = (await pedir('/api/login', { cuerpo: { usuario: 'jefe', clave: '2222' } })).cookie;
    const ana = (await pedir('/api/login', { cuerpo: { usuario: 'ana', clave: '1111' } })).cookie;

    assert.equal((await pedir('/api/usuarios/ana/nombre', { cookie: ana, cuerpo: { nuevo: 'otro' } })).status, 403); // solo admin
    assert.equal((await pedir('/api/usuarios/ana/nombre', { cookie: jefe, cuerpo: { nuevo: 'anita' } })).body.usuario, 'anita');
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, 'anita');                // su sesión sigue abierta
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'anita', clave: '1111' } })).status, 200);

    assert.equal((await pedir('/api/usuarios/jefe/eliminar', { cookie: jefe, cuerpo: {} })).status, 400);  // no a sí mismo
    assert.equal((await pedir('/api/usuarios/anita/eliminar', { cookie: jefe, cuerpo: {} })).status, 200);
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, null);                    // se le cierra la sesión
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'anita', clave: '1111' } })).status, 401);
    assert.deepEqual((await pedir('/api/usuarios', { cookie: jefe })).body.map(u => u.usuario), ['jefe']);
  } finally { srv.close(); }
});

test('HTTP: la pantalla entrega sus estilos y scripts, y nada fuera de public/css y public/js', async () => {
  const manejar = crearManejador({ usuarios: crearUsuarios(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [] });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async ruta => { const r = await fetch(base + ruta, { redirect: 'manual' }); return { status: r.status, tipo: r.headers.get('content-type'), texto: await r.text() }; };
  try {
    const css = await pedir('/css/estilos.css');
    assert.equal(css.status, 200); assert.match(css.tipo, /text\/css/); assert.ok(css.texto.length > 1000);
    const js = await pedir('/js/comun.js');
    assert.equal(js.status, 200); assert.match(js.tipo, /javascript/); assert.match(js.texto, /const \$ =/);
    for (const mala of ['/js/../package.json', '/js/%2e%2e/package.json', '/css/../../.env', '/js/', '/js/noexiste.js', '/js/comun.txt', '/src/server.js', '/public/index.html', '/css/estilos.css/x'])
      assert.notEqual((await pedir(mala)).status, 200, mala);
    assert.notEqual((await pedir('/js/%2e%2e%2fpackage.json')).status, 200);   // codificado: tampoco se sirve
  } finally { srv.close(); }
});

