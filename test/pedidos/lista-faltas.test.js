import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buscarEnTodas, MAX_CONSULTA } from '../../src/aplicacion/faltas.js';
import { leerArchivo } from '../../src/dominio/importacion.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const SITIOS = [{ id: 'suizo', nombre: 'Suizo' }, { id: 'delsud', nombre: 'Del Sud' }, { id: 'asoprofarma', nombre: 'Asoprofarma' }];
const ITEMS = [
  { ean: '7796285286644', nombre: 'ADERMICINA crx30 g', cantidad: 1 },
  { ean: '7793640002093', nombre: 'ACTRON PED 4%', cantidad: 6 },
  { ean: '7790000000001', nombre: 'NO LO TIENE NADIE', cantidad: 2 },
];
// Portales simulados: qué tiene cada droguería (por código de barras) y con qué estado.
const CATALOGO = {
  Suizo: { 7796285286644: ['ADERMICINA CR X 30', 'Disponible'], 7793640002093: ['ACTRON PED', 'Sin stock'] },
  'Del Sud': { 7796285286644: ['ADERMICINA 30G', 'Poco stock'] },
  Asoprofarma: { 7793640002093: ['ACTRON PEDIATRICO', 'Disponible'] },
};
const consultar = async (sitios, qs) => sitios.flatMap(s => qs.map(q => {
  const hit = CATALOGO[s.nombre]?.[q];
  return hit ? { drogueria: s.nombre, consulta: q, nombre: hit[0], stock: hit[1], ean: q } : { drogueria: s.nombre, consulta: q, nombre: '-', stock: 'sin resultados' };
}));

test('buscarEnTodas: dónde aparece cada producto y con qué estado', async () => {
  const r = await buscarEnTodas(ITEMS, SITIOS, consultar);
  const est = p => p.droguerias.map(d => d.encontrado ? d.estado : '—');
  assert.deepEqual(est(r[0]), ['Disponible', 'Poco stock', '—']);
  assert.deepEqual(est(r[1]), ['Sin stock', '—', 'Disponible']);
  assert.deepEqual(est(r[2]), ['—', '—', '—']);
  assert.equal(r[0].droguerias[1].clase, 'low');
  assert.equal(r[0].droguerias[0].nombrePortal, 'ADERMICINA CR X 30');
  assert.equal(r[2].droguerias[0].estado, 'No aparece');
  assert.equal(r[1].cantidad, 6);
});

test('buscarEnTodas: suma los códigos repetidos y limita el tamaño de la lista', async () => {
  const r = await buscarEnTodas([ITEMS[0], { ...ITEMS[0], cantidad: 4 }], SITIOS, consultar);
  assert.equal(r.length, 1); assert.equal(r[0].cantidad, 5);
  const muchos = Array.from({ length: MAX_CONSULTA + 1 }, (_, i) => ({ ean: String(7790000000000 + i), nombre: 'P' + i, cantidad: 1 }));
  await assert.rejects(buscarEnTodas(muchos, SITIOS, consultar), /hasta 150/);
});

test('buscarEnTodas: si una droguería no responde, lo informa y no insiste producto por producto', async () => {
  const llamadas = [];
  const caida = async (sitios, qs) => {
    llamadas.push([sitios[0].nombre, qs.length]);
    if (sitios[0].nombre === 'Del Sud') return qs.map(q => ({ drogueria: 'Del Sud', consulta: q, nombre: '-', stock: 'error: Sesión de Del Sud vencida' }));
    return consultar(sitios, qs);
  };
  const r = await buscarEnTodas(ITEMS, SITIOS, caida);
  assert.equal(r[0].droguerias[1].error, true);
  assert.match(r[0].droguerias[1].estado, /Sesión de Del Sud vencida/);
  assert.deepEqual(llamadas.filter(([n]) => n === 'Del Sud'), [['Del Sud', 1]]);     // una sola consulta de prueba
  assert.equal(r[0].droguerias[0].estado, 'Disponible');                              // las demás siguen andando
  // falla global (por ejemplo, falta configurar la droguería)
  const sinConfig = async s => [{ drogueria: s[0].nombre, consulta: '*', nombre: '-', stock: 'error: Falta completar en el archivo .env: DELSUD_PASS' }];
  const r2 = await buscarEnTodas(ITEMS, SITIOS.slice(0, 1), sinConfig);
  assert.match(r2[0].droguerias[0].estado, /Falta completar/);
});

test('un PDF de verdad se rechaza con un mensaje claro; uno renombrado con formato de texto se lee', () => {
  assert.throws(() => leerArchivo('suizo', Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj')), /PDF de verdad/);
  const linea = '7796285286644ADERMICINA crx30 g            001\r\n';
  assert.equal(leerArchivo('suizo', Buffer.from(linea)).items[0].ean, '7796285286644');   // el nombre "faltas2.pdf" no importa
});

test('HTTP: buscar la lista en todas las droguerías y agregar lo elegido al pedido', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const pedidos = crearPedidos(memoria());
  const manejar = crearManejador({ usuarios, pedidos, faltantes: crearFaltantes(memoria()), sesiones: crearSesiones(), limite: crearLimite(),
    sitios: () => SITIOS, consultar });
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
    const archivo = Buffer.from('7796285286644ADERMICINA crx30 g            001\r\n7793640002093ACTRON PED 4% susp.oral x100 m006\r\nBASURA\r\n').toString('base64');
    assert.equal((await pedir('/api/importar/buscar', { cookie: ana, cuerpo: { archivo } })).status, 403);
    assert.equal((await pedir('/api/importar/buscar', { cuerpo: { archivo } })).status, 401);
    assert.equal((await pedir('/api/importar/buscar', { cookie: enc, cuerpo: {} })).status, 400);

    const r = await pedir('/api/importar/buscar', { cookie: enc, cuerpo: { archivo, nombre: 'faltas2.pdf' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.productos.length, 2); assert.equal(r.body.totalErrores, 1);
    assert.deepEqual(r.body.droguerias.map(d => d.nombre), ['Suizo', 'Del Sud', 'Asoprofarma']);
    assert.equal(pedidos.listar({ usuario: 'x', rol: 'admin' }).length, 0);          // buscar no crea nada

    // Se crea un pedido con los elegidos (ya no se arma desde la pantalla de faltas: se crea directo)
    const items = [
      { drogueria: 'Suizo', nombre: r.body.productos[0].droguerias[0].nombrePortal, cantidad: 1, ean: '7796285286644', stock: 'Disponible' },
      { drogueria: 'Asoprofarma', nombre: r.body.productos[1].droguerias[2].nombrePortal, cantidad: 6, ean: '7793640002093', stock: 'Disponible' },
    ];
    const ped = { status: 201, body: pedidos.crear({ usuario: 'enc', items, nota: 'Desde la lista de faltas faltas2.pdf' }, ['Suizo', 'Asoprofarma']) };
    assert.equal(ped.status, 201);
    const exp = await fetch(`${base}/api/exportar?drogueria=asoprofarma`, { headers: { Cookie: enc } });   // y ya se puede exportar
    assert.equal(await exp.text(), '7793640002093  6ACTRON PEDIATRICO'.padEnd(46) + '\r\n');
  } finally { srv.close(); }
});
