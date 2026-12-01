import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearProductos } from '../../src/aplicacion/productos.js';
import { consultarTodos } from '../../src/aplicacion/consultar-stock.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const SITIOS = [{ id: 'suizo', nombre: 'Suizo' }, { id: 'delsud', nombre: 'Del Sud' }];
// Portales simulados por código de barras.
const CATALOGO = { Suizo: { 7793742004377: ['AVENO 250 ML', 'Disponible'], 7795345011608: ['LOTRIAL 10 MG X 30', 'Sin stock'] }, 'Del Sud': { 7793742004377: ['AVENO 250 ML EMUL', 'Poco stock'], 7795345011608: ['LOTRIAL 10 MG 30 COMP', 'Disponible'] } };
const consultar = async (sitios, qs) => sitios.flatMap(s => qs.map(q => { const h = CATALOGO[s.nombre]?.[q]; return h ? { drogueria: s.nombre, consulta: q, nombre: h[0], stock: h[1], ean: q } : { drogueria: s.nombre, consulta: q, nombre: '-', stock: 'sin resultados' }; }));

test('registrar: solo guarda productos con código de barras y nombre, y suma nombres alternativos', () => {
  const ps = crearProductos(memoria());
  const r = ps.registrar([
    { ean: '7793742004377', nombre: 'AVENO 250 ML EMUL' }, { ean: '7793742004377', nombre: 'Aveno emulsión x250' }, { ean: '7793742004377', nombre: 'aveno 250 ml emul' },
    { ean: '78921733', nombre: 'DOVE' },                    // EAN-8 -> 13 dígitos
    { ean: 'abc', nombre: 'MALO' }, { ean: '7790000000001', nombre: '-' }, { ean: '7790000000002', nombre: '' }, { nombre: 'SIN CODIGO' },
  ]);
  assert.equal(r.nuevos, 2);
  const [a, d] = ps.listar();
  assert.deepEqual(a.otros, ['Aveno emulsión x250']);       // el mismo nombre con otra mayúscula no se repite
  assert.equal(d.ean, '0000078921733');
});

test('registrar: anota el estado por droguería y no reescribe si no cambió nada', () => {
  let escrituras = 0; const alm = memoria(); const g = alm.guardar; alm.guardar = x => { escrituras++; g(x); };
  const ps = crearProductos(alm);
  ps.registrar([{ ean: '7793742004377', nombre: 'AVENO', drogueria: 'suizo', estado: 'Disponible' }]);
  assert.equal(ps.listar()[0].estados.suizo.clase, 'ok');
  ps.registrar([{ ean: '7793742004377', nombre: 'AVENO', drogueria: 'suizo', estado: 'Disponible' }]);
  assert.equal(escrituras, 1);                                // igual que antes: no se vuelve a guardar
  ps.registrar([{ ean: '7793742004377', nombre: 'AVENO', drogueria: 'suizo', estado: 'Sin stock' }]);
  assert.equal(ps.listar()[0].estados.suizo.clase, 'no');
});

test('buscarEans: todas las palabras, sin tildes ni mayúsculas, y el nombre que empieza igual primero', () => {
  const ps = crearProductos(memoria());
  ps.registrar([{ ean: '7795345011608', nombre: 'LOTRIAL 10 MG X 30' }, { ean: '7795345012780', nombre: 'LOTRIAL 5 MG X 60' }, { ean: '7793742004377', nombre: 'AVENO EMULSIÓN', }, { ean: '7790000000003', nombre: 'KIT LOTRIAL' }]);
  assert.deepEqual(ps.buscarEans('lotrial'), ['7795345011608', '7795345012780', '7790000000003']);
  assert.deepEqual(ps.buscarEans('lotrial 10'), ['7795345011608']);
  assert.deepEqual(ps.buscarEans('emulsion'), ['7793742004377']);
  assert.deepEqual(ps.buscarEans('zzz'), []); assert.deepEqual(ps.buscarEans('  '), []);
});

test('actualizar: consulta cada código en las droguerías y guarda el estado de cada una', async () => {
  const ps = crearProductos(memoria());
  ps.registrar([{ ean: '7793742004377', nombre: 'AVENO' }, { ean: '7795345011608', nombre: 'LOTRIAL' }, { ean: '7790000000009', nombre: 'NADIE LO TIENE' }]);
  const r = await ps.actualizar({ sitios: SITIOS, consultar });
  assert.equal(r.total, 3); assert.equal(r.conStock, 2);
  const [a, l, n] = ps.listar();
  assert.deepEqual([a.estados.suizo.estado, a.estados.delsud.estado], ['Disponible', 'Poco stock']);
  assert.deepEqual([l.estados.suizo.clase, l.estados.delsud.clase], ['no', 'ok']);
  assert.equal(n.estados.suizo.estado, 'No aparece');
  assert.ok(a.actualizado && a.estados.suizo.fecha);
  assert.ok(a.otros.includes('AVENO 250 ML EMUL'));                    // aprende el nombre con el que figura en cada droguería
  const solo = await ps.actualizar({ eans: ['7795345011608'], sitios: SITIOS, consultar });
  assert.equal(solo.total, 1);
});

test('actualizar: una droguería caída se informa y las demás se actualizan; lo quitado a mitad no vuelve', async () => {
  const ps = crearProductos(memoria());
  ps.registrar([{ ean: '7793742004377', nombre: 'AVENO' }]);
  const caida = async (sitios, qs) => sitios[0].id === 'delsud' ? qs.map(q => ({ drogueria: 'Del Sud', consulta: q, nombre: '-', stock: 'error: Sesión vencida' })) : consultar(sitios, qs);
  const r = await ps.actualizar({ sitios: SITIOS, consultar: caida });
  assert.deepEqual(r.errores, [{ drogueria: 'Del Sud', motivo: 'Sesión vencida' }]);
  const a = ps.listar()[0];
  assert.equal(a.estados.suizo.estado, 'Disponible'); assert.equal(a.estados.delsud.estado, 'Sin datos');
  const lenta = async (s, qs) => { ps.quitar('7793742004377'); return consultar(s, qs); };
  await ps.actualizar({ sitios: SITIOS, consultar: lenta });
  assert.equal(ps.listar().length, 0);
  assert.throws(() => ps.quitar('7793742004377'), /no está en la lista/);
});

// --- Del Sud (solo códigos) busca por nombre con la lista propia -------------------------------------------------
test('nombre en una droguería que solo busca por código: usa los códigos de la lista propia y consulta su estado actual', async () => {
  const consultadas = [];
  const delSud = { id: 'dsx', nombre: 'Del Sud', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: {
    login: async () => ({}),
    buscar: async (_s, q) => { consultadas.push(q); if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo por código'), { soloCodigos: true }); const h = CATALOGO['Del Sud'][q]; return h ? [{ nombre: h[0], stock: h[1], ean: q }] : []; },
  } };
  const ps = crearProductos(memoria());
  ps.registrar([{ ean: '7795345011608', nombre: 'LOTRIAL 10 MG X 30' }, { ean: '7793742004377', nombre: 'AVENO' }]);
  const filas = await consultarTodos([delSud], ['lotrial'], { indice: q => ps.buscarEans(q) });
  assert.deepEqual(filas.map(f => [f.consulta, f.nombre, f.stock, f.ean]), [['lotrial', 'LOTRIAL 10 MG 30 COMP', 'Disponible', '7795345011608']]);
  assert.deepEqual(consultadas.filter(q => /^\d+$/.test(q)), ['7795345011608']);   // solo el código del producto que coincide
  const sin = await consultarTodos([delSud], ['zzzzz'], { indice: q => ps.buscarEans(q) });
  assert.match(sin[0].stock, /solo por código/);                                    // nada en la lista: el aviso de siempre
});

// --- HTTP ---------------------------------------------------------------------------------------------------------
test('HTTP: la lista solo tiene lo que se agrega a propósito (buscar o pedir no la engrosa, pero actualiza lo que ya está), y se maneja solo con permiso de encargado', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const ps = crearProductos(memoria());
  // Una droguería que solo entiende códigos de barras (como Del Sud con la API), además de las de siempre.
  const soloCodigos = { id: 'solo', nombre: 'Solo códigos', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: { login: async () => ({}),
    buscar: async (_s, q) => { if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo por código'), { soloCodigos: true }); const h = CATALOGO['Del Sud'][q]; return h ? [{ nombre: h[0], stock: h[1], ean: q }] : []; } } };
  const sitios = () => [{ id: 'suizo', nombre: 'Suizo' }, { id: 'delsud', nombre: 'Del Sud' }, soloCodigos];
  const pedidosSvc = crearPedidos(memoria());
  const manejar = crearManejador({ usuarios, pedidos: pedidosSvc, faltantes: crearFaltantes(memoria()), productos: ps, sesiones: crearSesiones(), limite: crearLimite(), sitios, consultar: (ss, qs, op) => ss.some(s => s.http) ? consultarTodos(ss, qs, op) : consultar(ss, qs, op) });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body: await r.json().catch(() => null) };
  };
  const login = async (u, c) => (await pedir('/api/login', { cuerpo: { usuario: u, clave: c } })).cookie;
  try {
    const [enc, ana] = [await login('enc', '3333'), await login('ana', '1111')];
    // buscar o pedir NO agrega nada a la lista
    await pedir('/api/stock', { cuerpo: { productos: ['7793742004377'], sitios: ['suizo', 'delsud'] } });
    pedidosSvc.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'LOTRIAL 10 MG X 30', cantidad: 1, ean: '7795345011608', stock: 'Sin stock' }] }, ['Suizo']);
    assert.equal(ps.listar().length, 0);
    // lo que la persona elige agregar sí entra, y desde ahí se mantiene actualizado con lo que se busca
    assert.equal((await pedir('/api/productos', { cookie: enc, cuerpo: { items: [{ ean: '7793742004377', nombre: 'PLIDEX' }, { ean: '7795345011608', nombre: 'LOTRIAL 10 MG X 30' }] } })).status, 201);
    await pedir('/api/stock', { cuerpo: { productos: ['7793742004377'], sitios: ['suizo', 'delsud'] } });
    assert.equal(ps.listar().length, 2);
    assert.equal(ps.listar().find(p => p.ean === '7793742004377').estados.delsud.estado, 'Poco stock');

    // búsqueda por NOMBRE a través de la ruta web: Del Sud (solo códigos) usa la lista propia
    const porNombre = await pedir('/api/stock', { cuerpo: { productos: ['lotrial'], sitios: ['solo'] } });
    assert.equal(porNombre.status, 200);
    assert.deepEqual(porNombre.body.filas.map(f => [f.drogueria, f.consulta, f.nombre, f.stock]), [['Solo códigos', 'lotrial', 'LOTRIAL 10 MG 30 COMP', 'Disponible']]);

    assert.equal((await pedir('/api/productos')).status, 401);
    assert.equal((await pedir('/api/productos', { cookie: ana })).status, 403);       // un usuario común no ve la lista
    assert.equal((await pedir('/api/productos', { cookie: enc })).body.length, 2);

    assert.equal((await pedir('/api/productos', { cookie: ana, cuerpo: { items: [{ ean: '7790000000010', nombre: 'X' }] } })).status, 403);
    assert.equal((await pedir('/api/productos', { cookie: enc, cuerpo: { items: [{ ean: '7790000000010', nombre: 'PRODUCTO A MANO' }] } })).status, 201);
    assert.equal((await pedir('/api/productos', { cookie: enc, cuerpo: { items: [{ ean: 'mal', nombre: 'X' }] } })).status, 400);
    assert.equal((await pedir('/api/productos', { cookie: enc, cuerpo: { items: [] } })).status, 400);

    const act = await pedir('/api/productos/actualizar', { cookie: enc, cuerpo: {} });
    assert.equal(act.status, 200); assert.equal(act.body.total, 3);
    assert.equal((await pedir('/api/productos/actualizar', { cookie: ana, cuerpo: {} })).status, 403);
    assert.equal(ps.listar().find(p => p.ean === '7795345011608').estados.delsud.estado, 'Disponible');

    assert.equal((await pedir('/api/productos/7790000000010/quitar', { cookie: enc, cuerpo: {} })).status, 200);
    assert.equal((await pedir('/api/productos/7790000000010/quitar', { cookie: enc, cuerpo: {} })).status, 400);
    assert.equal(ps.listar().length, 2);

    // importar un archivo solo a la lista (sin crear pedido)
    const archivo = Buffer.from('7790000000011PRODUCTO DEL ARCHIVO         003\r\n7790000000012OTRO PRODUCTO                 001\r\n').toString('base64');
    const imp = await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'suizo', archivo, modo: 'lista' } });
    assert.equal(imp.status, 200); assert.equal(imp.body.agregados, 2);
    assert.equal(ps.listar().length, 4);
    assert.equal((await pedir('/api/pedidos', { cookie: enc })).body.length, 1);       // no se creó ningún pedido
    assert.equal((await pedir('/api/importar', { cookie: ana, cuerpo: { drogueria: 'suizo', archivo, modo: 'lista' } })).status, 403);
  } finally { srv.close(); }
});
