import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { normalizarItems } from '../../src/dominio/pedido.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('normalizarItems suma repetidos y descarta inválidos', () => {
  const r = normalizarItems([
    { drogueria: 'A', nombre: 'X', cantidad: 2 }, { drogueria: 'A', nombre: 'X', cantidad: 1 },
    { drogueria: 'A', nombre: '-', cantidad: 1 }, { drogueria: 'A', nombre: 'Y', cantidad: 0 }, { drogueria: 'A', nombre: 'Z', cantidad: 1.5 },
  ]);
  assert.deepEqual(r, [{ drogueria: 'A', nombre: 'X', cantidad: 3 }]);
  assert.throws(() => normalizarItems([]), /válidos/);
  assert.throws(() => normalizarItems('x'), /productos/);
});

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

test('pedidos: cada usuario ve los suyos, el admin todos; solo se resuelve con estado válido', () => {
  const ps = crearPedidos(memoria());
  const a = ps.crear({ usuario: 'ana', items: [{ drogueria: 'D1', nombre: 'P1', cantidad: 2 }, { drogueria: 'D2', nombre: 'P2', cantidad: 1 }] }, ['D1', 'D2']);
  ps.crear({ usuario: 'beto', items: [{ drogueria: 'D1', nombre: 'P3', cantidad: 1 }] }, ['D1', 'D2']);
  assert.deepEqual(Object.keys(a.envios), ['D1', 'D2']);
  assert.equal(ps.listar({ usuario: 'ana', rol: 'usuario' }).length, 1);
  assert.equal(ps.listar({ usuario: 'jefe', rol: 'admin' }).length, 2);
  assert.throws(() => ps.crear({ usuario: 'ana', items: [{ drogueria: 'XX', nombre: 'P', cantidad: 1 }] }, ['D1']), /desconocida/);
  const r = ps.resolver(a.id, 'D1', 'rechazado', { por: 'jefe' });
  assert.equal(r.envios.D1.por, 'jefe');
  assert.throws(() => ps.resolver(a.id, 'D1', 'raro', { por: 'jefe' }), /Estado/);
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
test('HTTP: login, pedido de un usuario, el encargado lo resuelve', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '2222', rol: 'admin' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  const sitios = () => [{ id: 'd1', nombre: 'D1' }, { id: 'd2', nombre: 'D2' }];
  const manejar = crearManejador({ usuarios, pedidos: crearPedidos(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios });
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
    assert.equal((await pedir('/api/pedidos')).status, 401);                       // pedir sí exige iniciar sesión
    assert.equal((await pedir('/api/pedidos', { cuerpo: { items: [{ drogueria: 'D1', nombre: 'P', cantidad: 1 }] } })).status, 401);
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'ana', clave: 'mala' } })).status, 401);
    const ana = (await pedir('/api/login', { cuerpo: { usuario: 'ana', clave: '1111' } })).cookie;
    const jefe = (await pedir('/api/login', { cuerpo: { usuario: 'jefe', clave: '2222' } })).cookie;
    assert.ok(ana && jefe);

    const nuevo = await pedir('/api/pedidos', { cookie: ana, cuerpo: { items: [{ drogueria: 'D1', nombre: 'Aspirina', cantidad: 3 }, { drogueria: 'D2', nombre: 'Ibu', cantidad: 1 }] } });
    assert.equal(nuevo.status, 201);
    assert.equal(nuevo.body.usuario, 'ana');                                       // queda registrado quién pidió
    assert.equal(nuevo.body.envios.D1.estado, 'pendiente');                        // nada se envía solo

    assert.equal((await pedir('/api/pedidos', { cookie: jefe })).body.length, 1);  // el admin lo ve
    assert.equal((await pedir(`/api/pedidos/${nuevo.body.id}/resolver`, { cookie: ana, cuerpo: { drogueria: 'D1', estado: 'enviado' } })).status, 403); // un usuario no resuelve
    assert.equal((await pedir('/api/usuarios', { cookie: ana })).status, 403);

    // El encargado ve y resuelve pedidos, pero no administra usuarios.
    const enc = (await pedir('/api/login', { cuerpo: { usuario: 'enc', clave: '3333' } })).cookie;
    assert.equal((await pedir('/api/pedidos', { cookie: enc })).body.length, 1);
    assert.equal((await pedir('/api/usuarios', { cookie: enc })).status, 403);
    assert.equal((await pedir('/api/usuarios', { cookie: enc, cuerpo: { usuario: 'x1x', clave: '9999', rol: 'admin' } })).status, 403);
    assert.equal((await pedir('/api/usuarios', { cookie: jefe, cuerpo: { usuario: 'nuevo', clave: '9999', rol: 'inventado' } })).status, 400);
    assert.equal((await pedir('/api/usuarios', { cookie: jefe, cuerpo: { usuario: 'nuevo', clave: '9999', rol: 'encargado' } })).status, 201);

    const ok = await pedir(`/api/pedidos/${nuevo.body.id}/resolver`, { cookie: jefe, cuerpo: { drogueria: 'D1', estado: 'en_carrito' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.envios.D1.estado, 'en_carrito');                          // cargado a mano en el portal
    assert.equal(ok.body.envios.D1.por, 'jefe');
    assert.equal((await pedir(`/api/pedidos/${nuevo.body.id}/carrito`, { cookie: jefe, cuerpo: { drogueria: 'D1' } })).status, 404); // la carga automática ya no existe

    assert.equal((await pedir(`/api/pedidos/${nuevo.body.id}/resolver`, { cookie: jefe, cuerpo: { drogueria: 'D1', estado: 'enviado' } })).body.envios.D1.estado, 'enviado');

    // Desactivar a un usuario le corta la sesión al instante.
    assert.equal((await pedir('/api/usuarios/ana/activo', { cookie: jefe, cuerpo: { activo: false } })).status, 200);
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, null);
    assert.equal((await pedir('/api/pedidos', { cookie: ana })).status, 401);
  } finally { srv.close(); }
});

test('HTTP: con ACCESO_CLAVE se pide la clave compartida para todo, incluso ver el stock', async () => {
  const manejar = crearManejador({ usuarios: crearUsuarios(memoria()), pedidos: crearPedidos(memoria()), sitios: () => [], accesoOk: req => req.headers.authorization === 'Basic ok' });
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

test('pedidos: renombrar un usuario mantiene su historial', () => {
  const ps = crearPedidos(memoria());
  const a = ps.crear({ usuario: 'ana', items: [{ drogueria: 'D1', nombre: 'P1', cantidad: 1 }] }, ['D1']);
  ps.resolver(a.id, 'D1', 'rechazado', { por: 'ana' });
  ps.renombrarUsuario('ana', 'anita');
  const [p] = ps.listar({ usuario: 'anita', rol: 'usuario' });
  assert.equal(p.usuario, 'anita');
  assert.equal(p.envios.D1.por, 'anita');
  assert.equal(ps.listar({ usuario: 'ana', rol: 'usuario' }).length, 0);
});

test('HTTP: el admin renombra y elimina usuarios; no puede eliminarse a sí mismo', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '2222', rol: 'admin' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const manejar = crearManejador({ usuarios, pedidos: crearPedidos(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [{ id: 'd1', nombre: 'D1' }] });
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
    const pedido = await pedir('/api/pedidos', { cookie: ana, cuerpo: { items: [{ drogueria: 'D1', nombre: 'P', cantidad: 1 }] } });
    assert.equal(pedido.status, 201);

    assert.equal((await pedir('/api/usuarios/ana/nombre', { cookie: ana, cuerpo: { nuevo: 'otro' } })).status, 403); // solo admin
    assert.equal((await pedir('/api/usuarios/ana/nombre', { cookie: jefe, cuerpo: { nuevo: 'anita' } })).body.usuario, 'anita');
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, 'anita');                // su sesión sigue abierta
    assert.equal((await pedir('/api/pedidos', { cookie: ana })).body[0].usuario, 'anita');         // y su historial la acompaña
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'anita', clave: '1111' } })).status, 200);

    assert.equal((await pedir('/api/usuarios/jefe/eliminar', { cookie: jefe, cuerpo: {} })).status, 400);  // no a sí mismo
    assert.equal((await pedir('/api/usuarios/anita/eliminar', { cookie: jefe, cuerpo: {} })).status, 200);
    assert.equal((await pedir('/api/yo', { cookie: ana })).body.usuario, null);                    // se le cierra la sesión
    assert.equal((await pedir('/api/login', { cuerpo: { usuario: 'anita', clave: '1111' } })).status, 401);
    assert.deepEqual((await pedir('/api/usuarios', { cookie: jefe })).body.map(u => u.usuario), ['jefe']);
  } finally { srv.close(); }
});

test('HTTP: la pantalla entrega sus estilos y scripts, y nada fuera de public/css y public/js', async () => {
  const manejar = crearManejador({ usuarios: crearUsuarios(memoria()), pedidos: crearPedidos(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [] });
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

test('pedidos: eliminar borra solo ese pedido y falla si no existe', () => {
  const ps = crearPedidos(memoria());
  const a = ps.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'X', cantidad: 1 }] }, ['Suizo']);
  const b = ps.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'Y', cantidad: 1 }] }, ['Suizo']);
  ps.eliminar(a.id);
  assert.deepEqual(ps.listar({ usuario: 'ana', rol: 'usuario' }).map(p => p.id), [b.id]);
  assert.throws(() => ps.eliminar(a.id), /no existe/);
});

test('pedidos: cancelar solo mientras todo está pendiente, y queda quién lo hizo', () => {
  const ps = crearPedidos(memoria());
  const a = ps.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'X', cantidad: 1 }] }, ['Suizo']);
  const b = ps.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'Y', cantidad: 1 }] }, ['Suizo']);
  ps.resolver(b.id, 'Suizo', 'en_carrito', { por: 'enc' });
  assert.throws(() => ps.cancelar(b.id, { por: 'ana' }), /ya no se puede cancelar/);
  const c = ps.cancelar(a.id, { por: 'ana' });
  assert.equal(c.envios.Suizo.estado, 'cancelado');
  assert.equal(c.envios.Suizo.por, 'ana');
  assert.deepEqual(ps.itemsParaExportar('Suizo').map(i => i.nombre), []);   // lo cancelado no se exporta como pendiente (b ya está «en carrito»)
  assert.throws(() => ps.cancelar(99, { por: 'ana' }), /no existe/);
});
