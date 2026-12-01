import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearProductos } from '../../src/aplicacion/productos.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const SITIOS = [{ id: 'suizo', nombre: 'Suizo' }, { id: 'delsud', nombre: 'Del Sud' }, { id: 'asopro', nombre: 'Asoprofarma' }];
const EAN = '7795345011608';
const pedido = (id, usuario, extra = {}) => ({ id, usuario, fecha: 'f', items: [{ drogueria: 'Suizo', nombre: 'LOTRIAL 10 MG X 30', cantidad: 1, stock: 'Sin stock', ...extra }] });

// Estado actual en cada droguería (se puede cambiar durante la prueba) y registro de qué se consultó.
function portales(estados) {
  const llamadas = [];
  const consultar = async (sitios, qs) => sitios.flatMap(s => qs.map(q => {
    llamadas.push([s.nombre, q]);
    const e = estados[s.nombre];
    if (e === 'CAIDA') return { drogueria: s.nombre, consulta: q, nombre: '-', stock: 'error: Sesión vencida' };
    if (e === 'GLOBAL') return { drogueria: s.nombre, consulta: '*', nombre: '-', stock: 'error: Falta completar en el archivo .env: DELSUD_PASS' };
    return e ? { drogueria: s.nombre, consulta: q, nombre: `${s.nombre.toUpperCase()} LOTRIAL`, stock: e, ean: /^\d+$/.test(q) ? q : undefined } : { drogueria: s.nombre, consulta: q, nombre: '-', stock: 'sin resultados' };
  }));
  return { consultar, llamadas };
}

test('con código de barras se ve la disponibilidad en TODAS las droguerías; solo la propia cambia el estado', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana', { ean: EAN }));
  const p = portales({ Suizo: 'Sin stock', 'Del Sud': 'Disponible', Asoprofarma: 'Poco stock' });
  const r = await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  const [f] = fl.listar({ usuario: 'x', rol: 'admin' });
  assert.deepEqual(Object.fromEntries(Object.entries(f.disponibilidad).map(([k, v]) => [k, [v.estado, v.clase]])),
    { suizo: ['Sin stock', 'no'], delsud: ['Disponible', 'ok'], asopro: ['Poco stock', 'low'] });
  assert.equal(f.disponibilidad.delsud.nombre, 'DEL SUD LOTRIAL');
  assert.equal(f.estado, 'en_falta');                      // hay en Del Sud, pero en SU droguería (Suizo) sigue faltando
  assert.deepEqual(r.disponibles, []);
});

test('al aparecer stock en su droguería pasa a "disponible" (como antes) y avisa', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana', { ean: EAN }));
  const estados = { Suizo: 'Sin stock', 'Del Sud': 'Sin stock', Asoprofarma: null };
  const p = portales(estados);
  await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  estados.Suizo = 'Disponible';
  const r = await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  assert.deepEqual(r.ahoraDisponibles, ['LOTRIAL 10 MG X 30']);
  const [f] = fl.listar({ usuario: 'x', rol: 'admin' });
  assert.equal(f.estado, 'disponible');
  assert.equal(f.disponibilidad.asopro.estado, 'No aparece');           // no lo tiene esa droguería
});

test('sin código de barras solo se consulta su droguería (por nombre no se arriesga a confundir productos)', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana'));
  const p = portales({ Suizo: 'Sin stock', 'Del Sud': 'Disponible', Asoprofarma: 'Disponible' });
  await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  assert.deepEqual([...new Set(p.llamadas.map(l => l[0]))], ['Suizo']);
  const [f] = fl.listar({ usuario: 'x', rol: 'admin' });
  assert.deepEqual(Object.keys(f.disponibilidad), ['suizo']);
  // al completarle el código de barras, la próxima revisión ya mira las otras
  fl.ean(f.id, EAN);
  await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  assert.deepEqual(Object.keys(fl.listar({ usuario: 'x', rol: 'admin' })[0].disponibilidad).sort(), ['asopro', 'delsud', 'suizo']);
});

test('una droguería caída o sin configurar se muestra como "Sin datos" con el motivo, sin tumbar a las demás', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana', { ean: EAN }));
  const p = portales({ Suizo: 'Sin stock', 'Del Sud': 'GLOBAL', Asoprofarma: 'CAIDA' });
  await fl.revisar({ sitios: SITIOS, consultar: p.consultar, por: 'sistema' });
  const d = fl.listar({ usuario: 'x', rol: 'admin' })[0].disponibilidad;
  assert.equal(d.suizo.estado, 'Sin stock');
  assert.deepEqual([d.delsud.estado, d.delsud.error], ['Sin datos', 'Falta completar en el archivo .env: DELSUD_PASS']);
  assert.deepEqual([d.asopro.estado, d.asopro.error], ['Sin datos', 'Sesión vencida']);
});

test('fresco: varias pantallas pidiendo lo mismo comparten una sola revisión', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana', { ean: EAN })); fl.registrar({ id: 2, usuario: 'beto', fecha: 'f', items: [{ drogueria: 'Suizo', nombre: 'OTRO', cantidad: 1, stock: 'No', ean: '7790000000002' }] });
  const p = portales({ Suizo: 'Sin stock', 'Del Sud': 'Disponible', Asoprofarma: null });
  const args = { sitios: SITIOS, consultar: p.consultar, por: 'x', fresco: 15_000 };
  await Promise.all([fl.revisar(args), fl.revisar(args), fl.revisar(args)]);
  const primeras = p.llamadas.length;
  assert.equal(primeras, 6);                                          // 2 productos x 3 droguerías, una sola vez
  await fl.revisar(args);
  assert.equal(p.llamadas.length, primeras);                          // reutiliza la revisión de hace segundos
  await fl.revisar({ ...args, ids: [1] });
  assert.ok(p.llamadas.length > primeras);                            // otro pedido distinto: sí consulta
  const antes = p.llamadas.length;
  await fl.revisar({ ...args, fresco: 0, ids: [1] });
  assert.ok(p.llamadas.length > antes);                               // sin fresco (el botón o el seguimiento automático): siempre consulta
});

test('ean(): valida, evita duplicados y no deja cambiar lo que no existe', () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana')); fl.registrar({ id: 2, usuario: 'ana', fecha: 'f', items: [{ drogueria: 'Suizo', nombre: 'OTRO', cantidad: 1, stock: 'No' }] });
  const [a, b] = fl.listar({ usuario: 'x', rol: 'admin' });
  assert.throws(() => fl.ean(a.id, '123'), /8 y 13/);
  assert.throws(() => fl.ean(999, EAN), /no existe/);
  assert.equal(fl.ean(a.id, EAN).ean, EAN);
  assert.throws(() => fl.ean(b.id, EAN), /Ya hay un seguimiento/);
  fl.registrar(pedido(3, 'beto', { ean: EAN }));                      // el mismo producto, ahora con código: se suma al seguimiento existente
  assert.equal(fl.listar({ usuario: 'x', rol: 'admin' }).filter(f => f.ean === EAN).length, 1);
});

test('HTTP: el encargado ve y refresca la disponibilidad en vivo; el usuario ve lo suyo; completar el código es del encargado', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const estados = { Suizo: 'Sin stock', 'Del Sud': 'Sin stock', Asoprofarma: null };
  const p = portales(estados);
  const fl = crearFaltantes(memoria());
  const pedidosSvc = crearPedidos(memoria());
  const manejar = crearManejador({ usuarios, pedidos: pedidosSvc, faltantes: fl, productos: crearProductos(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => SITIOS, consultar: p.consultar });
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
    fl.registrar(pedidosSvc.crear({ usuario: 'ana', items: [{ drogueria: 'Suizo', nombre: 'LOTRIAL 10 MG X 30', cantidad: 1, ean: EAN, stock: 'No' }] }, ['Suizo']));
    assert.equal((await pedir('/api/faltantes/revisar', { cookie: ana, cuerpo: { vivo: true } })).status, 403);   // consultar a las droguerías: solo el encargado
    assert.equal((await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: { vivo: true } })).status, 200);
    estados['Del Sud'] = 'Disponible';
    const antes = p.llamadas.length;
    await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: { vivo: true } });
    assert.equal(p.llamadas.length, antes);                                                                        // pedido "en vivo" repetido: se reutiliza
    await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: {} });                                            // el botón siempre consulta
    const vista = (await pedir('/api/faltantes', { cookie: ana })).body[0];                                        // y el usuario lo ve en lo suyo
    assert.equal(vista.disponibilidad.delsud.estado, 'Disponible');
    assert.equal((await pedir(`/api/faltantes/${vista.id}/ean`, { cookie: ana, cuerpo: { ean: EAN } })).status, 403);
    assert.equal((await pedir(`/api/faltantes/${vista.id}/ean`, { cookie: enc, cuerpo: { ean: 'mal' } })).status, 400);
  } finally { srv.close(); }
});
