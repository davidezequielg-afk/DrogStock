import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearCatalogoExterno, cargarCatalogoDeDrogueria } from '../../src/aplicacion/catalogo-externo.js';
import { asoprofarma } from '../../src/infraestructura/portales/asoprofarma.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearProductos } from '../../src/aplicacion/productos.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const CAT = [
  { ean: '7795345011608', nombre: 'LOTRIAL 10 MG X 30' }, { ean: '7795345012780', nombre: 'LOTRIAL 5 MG X 60' },
  { ean: '7793742004377', nombre: 'AVENO EMULSIÓN X 250' }, { ean: '7790000000003', nombre: 'KIT LOTRIAL' },
  { ean: 'mal', nombre: 'SIN CODIGO' }, { ean: '7790000000004', nombre: '' }, { ean: '7795345011608', nombre: 'REPETIDO' },
];

test('catálogo de consulta: guarda compacto, descarta lo inválido y busca por nombre', () => {
  const alm = memoria(); const c = crearCatalogoExterno(alm, { reloj: () => new Date('2026-11-06T10:00:00Z') });
  assert.deepEqual(c.resumen(), { total: 0, origen: null, fecha: null });
  assert.deepEqual(c.cargar({ items: CAT, origen: 'Asoprofarma' }), { total: 4, origen: 'Asoprofarma', fecha: '2026-11-06T10:00:00.000Z' });
  assert.deepEqual(alm.leer().items[0], ['7795345011608', 'LOTRIAL 10 MG X 30']);          // formato compacto [código, nombre]
  assert.deepEqual(c.buscarEans('lotrial'), ['7795345011608', '7795345012780', '7790000000003']);   // los que empiezan igual, primero
  assert.deepEqual(c.buscarEans('emulsion'), ['7793742004377']);                            // sin tildes
  assert.deepEqual(c.buscarEans('lotrial 10'), ['7795345011608']);
  assert.deepEqual(c.buscarEans('zzz'), []); assert.deepEqual(c.buscarEans(' '), []);
  assert.equal(c.buscarEans('lotrial', 2).length, 2);
  // se reconstruye desde el archivo al reiniciar
  assert.deepEqual(crearCatalogoExterno(alm).buscarEans('aveno'), ['7793742004377']);
});

test('catálogo de consulta: 27.000 productos se cargan y se buscan rápido', () => {
  const items = Array.from({ length: 27000 }, (_, i) => ({ ean: String(7790000000000 + i), nombre: `PRODUCTO ${i} ${i % 7 === 0 ? 'LOTRIAL' : 'OTRO'} X ${i % 90}` }));
  const c = crearCatalogoExterno(memoria());
  let t = Date.now(); c.cargar({ items, origen: 'X' }); const carga = Date.now() - t;
  t = Date.now(); const r = c.buscarEans('lotrial'); const primera = Date.now() - t;
  t = Date.now(); c.buscarEans('lotrial 14'); const segunda = Date.now() - t;
  assert.equal(r.length, 20);
  assert.ok(carga < 3000 && primera < 1500 && segunda < 500, `carga ${carga} ms, primera ${primera} ms, segunda ${segunda} ms`);
});

test('Asoprofarma entrega su catálogo: un producto por código de barras (cb y cb1), sin vacíos ni repetidos', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([
    { t: 1, cb: '7793742005459', cb1: '7793742005459', n: 'AVENO ACO INFANTIL X 250  ', d: '' },
    { t: 2, cb: '7790000000002', cb1: '7790000000099', n: 'DOBLE CODIGO', d: '' },
    { t: 3, cb: '', cb1: '', n: 'SIN CODIGO', d: '' }, { t: 4, cb: '7790000000005', cb1: '', n: '  ', d: '' },
  ]));
  try {
    const r = await asoprofarma.http.catalogoProductos({ token: 't' });
    assert.deepEqual(r, [{ ean: '7793742005459', nombre: 'AVENO ACO INFANTIL X 250' }, { ean: '7790000000002', nombre: 'DOBLE CODIGO' }, { ean: '7790000000099', nombre: 'DOBLE CODIGO' }]);
  } finally { globalThis.fetch = original; }
});

test('cargarCatalogoDeDrogueria: usa la droguería que lo ofrece y avisa si no hay ninguna configurada', async () => {
  const catalogo = crearCatalogoExterno(memoria());
  const aso = { id: 'a', nombre: 'Asoprofarma', url: 'x', manual: true, http: { catalogoProductos: async ses => { assert.equal(ses.ok, true); return CAT; } } };
  const sinCatalogo = { id: 'b', nombre: 'Suizo', url: 'x', user: 'u', pass: 'p', http: {} };
  const r = await cargarCatalogoDeDrogueria({ sitios: [sinCatalogo, aso], catalogo, sesion: async () => ({ ok: true }) });
  assert.equal(r.total, 4); assert.equal(r.origen, 'Asoprofarma');
  await assert.rejects(cargarCatalogoDeDrogueria({ sitios: [sinCatalogo], catalogo, sesion: async () => ({}) }), /Ninguna droguería con catálogo/);
  await assert.rejects(cargarCatalogoDeDrogueria({ sitios: [{ ...aso, url: '' }], catalogo, sesion: async () => ({}) }), /Ninguna droguería con catálogo/);   // sin configurar
  await assert.rejects(cargarCatalogoDeDrogueria({ sitios: [{ ...aso, http: { catalogoProductos: async () => [] } }], catalogo, sesion: async () => ({}) }), /no devolvió productos/);
});

test('HTTP: cualquiera busca por nombre en una droguería de solo códigos gracias al catálogo; cargarlo es solo del encargado', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const catalogoExterno = crearCatalogoExterno(memoria());
  const consultadas = [];
  const delSud = { id: 'dsx', nombre: 'Del Sud', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: { login: async () => ({}),
    buscar: async (_s, q) => { consultadas.push(q); if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo por código'), { soloCodigos: true });
      return CAT.some(p => p.ean === q) ? [{ nombre: `DDS ${q.slice(-5)}`, stock: 'Disponible', ean: q }] : []; } } };
  const manejar = crearManejador({ usuarios, pedidos: crearPedidos(memoria()), faltantes: crearFaltantes(memoria()), productos: crearProductos(memoria()), catalogoExterno,
    sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [delSud], cargarCatalogo: async () => catalogoExterno.cargar({ items: CAT, origen: 'Asoprofarma' }) });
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
    const buscar = (cookie) => pedir('/api/stock', { cookie, cuerpo: { productos: ['lotrial'], sitios: ['dsx'] } });
    assert.match((await buscar()).body.filas[0].stock, /Cargar catálogo de Asoprofarma/);   // antes de cargar: dice qué hacer
    assert.equal((await pedir('/api/productos/catalogo', { cookie: ana, cuerpo: {} })).status, 403);
    assert.equal((await pedir('/api/productos/catalogo', { cookie: ana })).status, 403);
    assert.equal((await pedir('/api/productos/catalogo', { cookie: enc, cuerpo: {} })).body.total, 4);
    assert.equal((await pedir('/api/productos/catalogo', { cookie: enc })).body.origen, 'Asoprofarma');
    const sinCoincidencia = await pedir('/api/stock', { cuerpo: { productos: ['zzzz'], sitios: ['dsx'] } });
    assert.match(sinCoincidencia.body.filas[0].stock, /No encontré "zzzz" en el catálogo cargado/);   // con catálogo cargado, el aviso cambia
    for (const cookie of [undefined, ana, enc]) {                                       // sin sesión, usuario común y encargado
      const filas = (await buscar(cookie)).body.filas;
      assert.deepEqual(filas.map(f => [f.nombre, f.stock]).sort(), [['DDS 11608', 'Disponible'], ['DDS 12780', 'Disponible'], ['DDS 00003', 'Disponible']].sort());
    }
  } finally { srv.close(); }
});
