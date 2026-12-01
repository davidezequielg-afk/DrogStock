import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generarArchivo, normalizarEan, aAscii } from '../../src/dominio/exportacion.js';
import { clasificarStock } from '../../src/dominio/resultado.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

// Líneas tomadas tal cual de los archivos de ejemplo de cada droguería (46 caracteres).
const DELSUD = ['7791600659479  3CARO CUORE  LATA (EDT60 +DEO12', '7791969003630 12NIVEA CREME LATA X 150        ', '0650240051647  3TEATRICAL ag.micelar hum. x600'];
const ASOPRO = ['7509552979558  2ELVIVE TRAT DREAM LISO X 100ML', '7790064001909 10ESTRELLA DISCOS DESMAQ X 80   ', '0000078921733  2DOVE ROLLON W INVISIBLE DRY X '];
const SUIZO = ['7796285286644ADERMICINA crx30 g            001', '7793094000508FARM-X CR crx50 g             001', '7793640002093ACTRON PED 4% susp.oral x100 m006'];
const aItems = (ls, f) => ls.map(l => f(l));
const dsItems = ls => aItems(ls, l => ({ ean: l.slice(0, 13), cantidad: Number(l.slice(13, 16)), nombre: l.slice(16).trim() }));
const szItems = ls => aItems(ls, l => ({ ean: l.slice(0, 13), nombre: l.slice(13, 43).trim(), cantidad: Number(l.slice(43)) }));

test('exportar reproduce exactamente las líneas de los archivos de ejemplo', () => {
  assert.equal(generarArchivo('delsud', dsItems(DELSUD)).texto, DELSUD.join('\r\n') + '\r\n\r\n'); // el ejemplo de Del Sud cierra con línea en blanco
  assert.equal(generarArchivo('asoprofarma', dsItems(ASOPRO)).texto, ASOPRO.join('\r\n') + '\r\n');
  assert.equal(generarArchivo('suizo', szItems(SUIZO)).texto, SUIZO.join('\r\n') + '\r\n');
  for (const l of [...DELSUD, ...ASOPRO, ...SUIZO]) assert.equal(l.length, 46);
});

test('exportar: suma repetidos, completa el código a 13 dígitos, omite sin código y limpia tildes', () => {
  const r = generarArchivo('suizo', [
    { nombre: 'Aspirina', cantidad: 2, ean: '78921733' },        // EAN-8 -> 13 dígitos
    { nombre: 'Aspirina', cantidad: 3, ean: '0000078921733' },   // mismo producto: se suman
    { nombre: 'Sin código', cantidad: 1 },
    { nombre: 'Crema ñandú ÁÉ', cantidad: 1, ean: '7791234567890' },
  ]);
  assert.equal(r.lineas, 2);
  assert.deepEqual(r.omitidos, ['Sin código']);
  const [a, b] = r.texto.split('\r\n');
  assert.equal(a, '0000078921733' + 'Aspirina'.padEnd(30) + '005');
  assert.equal(b, '7791234567890' + 'Crema nandu AE'.padEnd(30) + '001');
  assert.equal(generarArchivo('delsud', [{ nombre: 'X'.repeat(50), cantidad: 1, ean: '7791234567890' }]).texto.split('\r\n')[0].length, 46); // nombre recortado
  assert.equal(generarArchivo('suizo', []).texto, '');
  assert.throws(() => generarArchivo('otra', []), /desconocido/);
  assert.equal(normalizarEan('abc'), null); assert.equal(normalizarEan('1234567'), null); assert.equal(normalizarEan('12345678901234'), null);
  assert.equal(aAscii('AÑO X'), 'ANO X');
});

test('clasificarStock', () => {
  for (const [t, r] of [['Si', 'ok'], ['Disponible', 'ok'], ['Pocos', 'low'], ['No', 'no'], ['Sin stock', 'no'], ['Falta', 'no'], ['Poco stock', 'low'], ['error: x', 'neu'], ['sin resultados', 'neu']]) assert.equal(clasificarStock(t), r, t);
});

test('faltantes: lo pedido sin stock se anota una vez, suma solicitudes y se re-chequea', async () => {
  const fl = crearFaltantes(memoria());
  const ped = (id, usuario, n) => ({ id, usuario, fecha: 'f', items: [{ drogueria: 'D1', nombre: 'AVENO', cantidad: n, ean: '7793742005459', stock: 'Sin stock' }, { drogueria: 'D1', nombre: 'OTRO', cantidad: 1, stock: 'Si' }] });
  fl.registrar(ped(1, 'ana', 2)); fl.registrar(ped(2, 'beto', 1));
  const [f] = fl.listar({ usuario: 'x', rol: 'encargado' });
  assert.equal(fl.listar({ usuario: 'x', rol: 'encargado' }).length, 1);      // OTRO tenía stock
  assert.equal(f.solicitudes.length, 2);
  assert.equal(fl.listar({ usuario: 'ana', rol: 'usuario' }).length, 1);       // ve lo que pidió
  assert.equal(fl.listar({ usuario: 'carlos', rol: 'usuario' }).length, 0);

  const sitios = [{ id: 'd1', nombre: 'D1' }];
  let stock = 'Sin stock';
  const consultar = async (_s, qs) => qs.map(q => ({ drogueria: 'D1', consulta: q, nombre: 'AVENO', stock, ean: '7793742005459' }));
  let r = await fl.revisar({ sitios, consultar, por: 'enc' });
  assert.deepEqual(r.ahoraDisponibles, []);
  stock = 'Si';
  r = await fl.revisar({ sitios, consultar, por: 'enc' });
  assert.deepEqual(r.ahoraDisponibles, ['AVENO']);
  assert.equal(fl.listar({ usuario: 'x', rol: 'admin' })[0].estado, 'disponible');
  fl.estado(f.id, 'resuelto', 'enc');
  assert.equal(fl.abiertos().length, 0);
  fl.registrar(ped(3, 'ana', 1));                                              // vuelve a faltar -> se reabre
  assert.equal(fl.listar({ usuario: 'x', rol: 'admin' })[0].estado, 'en_falta');
  assert.throws(() => fl.nota(f.id, '  ', 'enc'), /nota/);
  assert.throws(() => fl.estado(f.id, 'raro', 'enc'), /inválido/);
});

test('HTTP: exportar y seguimiento de faltantes, solo para encargados y admins', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '2222', rol: 'admin' });
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const sitios = () => [{ id: 'suizo', nombre: 'Suizo' }, { id: 'delsud', nombre: 'Del Sud' }];
  let stockAhora = 'Sin stock';
  const consultar = async (_s, qs) => qs.map(q => ({ drogueria: 'Suizo', consulta: q, nombre: 'ASPIRINA X 10', stock: stockAhora, ean: '7791234567890' }));
  const ps = crearPedidos(memoria()), fl = crearFaltantes(memoria());
  const nuevoPedido = (ps, fl, usuario, items, nota = '') => { const p = ps.crear({ usuario, items, nota }, [...new Set(items.map(i => i.drogueria))]); fl?.registrar(p); return { status: 201, body: p }; };
  const manejar = crearManejador({ usuarios, pedidos: ps, faltantes: fl, sesiones: crearSesiones(), limite: crearLimite(), sitios, consultar });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    const texto = await r.text();
    let body = null; try { body = JSON.parse(texto); } catch { body = texto; }
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body, h: r.headers };
  };
  const login = async (u, c) => (await pedir('/api/login', { cuerpo: { usuario: u, clave: c } })).cookie;
  try {
    const [jefe, enc, ana] = [await login('jefe', '2222'), await login('enc', '3333'), await login('ana', '1111')];
    const p = nuevoPedido(ps, fl, 'ana', [
      { drogueria: 'Suizo', nombre: 'ASPIRINA X 10', cantidad: 2, ean: '7791234567890', stock: 'No' },
      { drogueria: 'Suizo', nombre: 'IBUPROFENO', cantidad: 1, stock: 'Si' },            // sin código de barras
    ]);
    assert.equal(p.status, 201);

    // Exportar: usuario común no; encargado y admin sí
    assert.equal((await pedir('/api/exportar?drogueria=suizo', { cookie: ana })).status, 403);
    const x = await pedir('/api/exportar?drogueria=suizo', { cookie: enc });
    assert.equal(x.status, 200);
    assert.equal(x.body, '7791234567890' + 'ASPIRINA X 10'.padEnd(30) + '002\r\n');
    assert.deepEqual(JSON.parse(decodeURIComponent(x.h.get('x-omitidos'))), ['IBUPROFENO']);
    assert.equal(x.h.get('content-disposition'), 'attachment; filename="pedsec"');       // Suizo: sin extensión
    assert.equal(x.h.get('content-type'), 'application/octet-stream');
    const sinPedidos = await pedir('/api/exportar?drogueria=delsud', { cookie: jefe });
    assert.equal(sinPedidos.status, 404);     // nada pendiente ahí
    assert.equal((await pedir('/api/exportar?drogueria=otra', { cookie: jefe })).status, 400);

    // El encargado completa el código y ahora entra todo
    assert.equal((await pedir(`/api/pedidos/${p.body.id}/ean`, { cookie: ana, cuerpo: { drogueria: 'Suizo', nombre: 'IBUPROFENO', ean: '7790000000002' } })).status, 403);
    assert.equal((await pedir(`/api/pedidos/${p.body.id}/ean`, { cookie: enc, cuerpo: { drogueria: 'Suizo', nombre: 'IBUPROFENO', ean: '12' } })).status, 400);
    assert.equal((await pedir(`/api/pedidos/${p.body.id}/ean`, { cookie: enc, cuerpo: { drogueria: 'Suizo', nombre: 'IBUPROFENO', ean: '7790000000002' } })).status, 200);
    const x2 = await pedir(`/api/exportar?drogueria=suizo&pedido=${p.body.id}`, { cookie: jefe });
    assert.equal(x2.body.split('\r\n').filter(Boolean).length, 2);

    // Lo que se pidió sin stock quedó en seguimiento; el usuario lo ve, pero no lo gestiona
    const lista = (await pedir('/api/faltantes', { cookie: ana })).body;
    assert.equal(lista.length, 1);
    assert.equal(lista[0].nombre, 'ASPIRINA X 10');
    assert.equal(lista[0].solicitudes[0].usuario, 'ana');
    assert.equal((await pedir('/api/faltantes/revisar', { cookie: ana, cuerpo: {} })).status, 403);
    assert.equal((await pedir('/api/faltantes', { cookie: jefe })).body.length, 1);

    // El encargado re-consulta: sigue en falta, y luego aparece stock
    assert.deepEqual((await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: {} })).body.ahoraDisponibles, []);
    stockAhora = 'Si';
    assert.deepEqual((await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: {} })).body.ahoraDisponibles, ['ASPIRINA X 10']);
    const id = lista[0].id;
    assert.equal((await pedir(`/api/faltantes/${id}/nota`, { cookie: enc, cuerpo: { texto: 'Llamé al viajante' } })).body.notas.at(-1).texto, 'Llamé al viajante');
    assert.equal((await pedir(`/api/faltantes/${id}/estado`, { cookie: enc, cuerpo: { estado: 'resuelto' } })).body.estado, 'resuelto');

    // Marcar a mano un producto de un pedido como faltante
    assert.equal((await pedir(`/api/pedidos/${p.body.id}/falta`, { cookie: enc, cuerpo: { drogueria: 'Suizo', nombre: 'IBUPROFENO' } })).status, 201);
    assert.equal((await pedir('/api/faltantes', { cookie: enc })).body.length, 2);
  } finally { srv.close(); }
});

test('nombres de archivo de cada droguería', async () => {
  const { NOMBRES_ARCHIVO } = await import('../../src/dominio/exportacion.js');
  assert.deepEqual(NOMBRES_ARCHIVO, { delsud: 'DDS.txt', asoprofarma: 'pedido.txt', suizo: 'pedsec' });
});
