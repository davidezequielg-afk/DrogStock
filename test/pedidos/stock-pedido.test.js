import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearProductos } from '../../src/aplicacion/productos.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const ITEMS = [
  { drogueria: 'Suizo', nombre: 'FUNGOCOP pvo x60 g', cantidad: 1, ean: '7798006300202' },
  { drogueria: 'Suizo', nombre: 'RELIVERAN comp x20', cantidad: 2, ean: '7792183002324' },
  { drogueria: 'Suizo', nombre: 'ATENOLOL 50 mg', cantidad: 1, ean: '7792183487961' },
  { drogueria: 'Suizo', nombre: 'SIN CODIGO', cantidad: 1 },
];
const HAY = { 7798006300202: 'Disponible', 7792183002324: 'Sin stock', 7792183487961: 'Poco stock' };   // lo que tiene Suizo ahora

test('guardarStock: deja el estado visto ahora en cada producto con código; los demás no se tocan', () => {
  const ps = crearPedidos(memoria(), { reloj: () => new Date('2026-11-07T12:00:00Z') });
  const p = ps.crear({ usuario: 'david', items: ITEMS }, ['Suizo']);
  ps.guardarStock(p.id, 'Suizo', { 7798006300202: { estado: 'Disponible' }, 7792183002324: { estado: 'Sin datos', error: 'Sesión vencida' } });
  const [a, b, c, d] = ps.obtener(p.id).items;
  assert.deepEqual([a.stock, a.stockFecha], ['Disponible', '2026-11-07T12:00:00.000Z']);
  assert.deepEqual([b.stock, b.stockError], ['Sin datos', 'Sesión vencida']);
  assert.equal(c.stock, undefined); assert.equal(d.stock, undefined);
  ps.guardarStock(p.id, 'Suizo', { 7792183002324: { estado: 'Disponible' } });                     // se corrige en la próxima consulta
  assert.equal(ps.obtener(p.id).items[1].stockError, undefined);
  assert.throws(() => ps.guardarStock(99, 'Suizo', {}), /no existe/);
});

test('itemsParaExportar con soloConStock: solo lo que hay (Disponible o Poco stock)', () => {
  const ps = crearPedidos(memoria());
  const p = ps.crear({ usuario: 'david', items: ITEMS }, ['Suizo']);
  assert.equal(ps.itemsParaExportar('Suizo', p.id).length, 4);
  assert.equal(ps.itemsParaExportar('Suizo', p.id, { soloConStock: true }).length, 0);              // sin consultar: nada confirmado
  ps.guardarStock(p.id, 'Suizo', { 7798006300202: { estado: 'Disponible' }, 7792183002324: { estado: 'Sin stock' }, 7792183487961: { estado: 'Poco stock' } });
  assert.deepEqual(ps.itemsParaExportar('Suizo', p.id, { soloConStock: true }).map(i => i.nombre), ['FUNGOCOP pvo x60 g', 'ATENOLOL 50 mg']);
});

test('HTTP: «Ver stock ahora» consulta por código de barras, muestra qué hay y permite exportar solo eso', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'david', clave: '1111' });
  const consultadas = [];
  const consultar = async (sitios, qs) => sitios.flatMap(s => qs.map(q => { consultadas.push(q); const e = HAY[q]; return e ? { drogueria: s.nombre, consulta: q, nombre: 'X', stock: e, ean: q } : { drogueria: s.nombre, consulta: q, nombre: '-', stock: 'sin resultados' }; }));
  const ps = crearPedidos(memoria()); const prod = crearProductos(memoria());
  const manejar = crearManejador({ usuarios, pedidos: ps, faltantes: crearFaltantes(memoria()), productos: prod, sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [{ id: 'suizo', nombre: 'Suizo' }], consultar });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie, crudo } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body: crudo ? await r.text() : await r.json().catch(() => null) };
  };
  const login = async (u, c) => (await pedir('/api/login', { cuerpo: { usuario: u, clave: c } })).cookie;
  try {
    const [enc, david] = [await login('enc', '3333'), await login('david', '1111')];
    const p = (await pedir('/api/pedidos', { cookie: david, cuerpo: { items: ITEMS } })).body;
    assert.equal((await pedir(`/api/pedidos/${p.id}/stock`, { cookie: david, cuerpo: { drogueria: 'Suizo' } })).status, 403);   // consultar a la droguería: encargado
    assert.equal((await pedir(`/api/pedidos/${p.id}/stock`, { cookie: enc, cuerpo: { drogueria: 'Nadie' } })).status, 400);
    const r = await pedir(`/api/pedidos/${p.id}/stock`, { cookie: enc, cuerpo: { drogueria: 'Suizo' } });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.revisados, r.body.conStock, r.body.sinCodigo], [3, 2, 1]);
    assert.deepEqual([...consultadas].sort(), ['7792183002324', '7792183487961', '7798006300202']);                    // solo los que tienen código, una vez cada uno
    assert.deepEqual(r.body.pedido.items.map(i => i.stock), ['Disponible', 'Sin stock', 'Poco stock', undefined]);
    assert.equal(prod.listar().length, 0);                                                                              // un pedido no engrosa la lista de productos: solo lo que se agrega a propósito

    const todo = await pedir(`/api/exportar?drogueria=suizo&pedido=${p.id}`, { cookie: enc, crudo: true });
    assert.equal(todo.body.split('\r\n').filter(Boolean).length, 3);                                                   // sin código: no sale
    const solo = await pedir(`/api/exportar?drogueria=suizo&pedido=${p.id}&soloStock=1`, { cookie: enc, crudo: true });
    assert.equal(solo.status, 200);
    assert.deepEqual(solo.body.split('\r\n').filter(Boolean).map(l => l.slice(0, 13)), ['7798006300202', '7792183487961']);   // solo lo que hay
    const p2 = (await pedir('/api/pedidos', { cookie: david, cuerpo: { items: [ITEMS[0]] } })).body;
    const nada = await pedir(`/api/exportar?drogueria=suizo&pedido=${p2.id}&soloStock=1`, { cookie: enc });
    assert.equal(nada.status, 404); assert.match(nada.body.error, /Ver stock ahora/);                                    // sin consultar: explica qué hacer
  } finally { srv.close(); }
});
