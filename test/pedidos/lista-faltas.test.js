import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buscarEnTodas, MAX_CONSULTA } from '../../src/aplicacion/faltas.js';
import { leerArchivo } from '../../src/dominio/importacion.js';
import { crearListaFaltas } from '../../src/aplicacion/lista-faltas.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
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

test('lista de faltas guardada: entran todos, separados entre «hay en alguna» y «en ninguna»; los repetidos se omiten y se completa con cada archivo', async () => {
  const lista = crearListaFaltas(memoria());
  let r = lista.agregar(await buscarEnTodas([ITEMS[0], ITEMS[1], ITEMS[2]], SITIOS, consultar), { por: 'jefe', archivo: 'faltas1.txt' });
  assert.deepEqual(r, { nuevos: 3, yaEstaban: 0, nuevosConStock: 2, nuevosSinStock: 1 });   // Aderm. y Actron hay en alguna; «Nadie» en ninguna
  assert.deepEqual(lista.listar().map(i => [i.nombre, i.hayStock]), [['ADERMICINA crx30 g', true], ['ACTRON PED 4%', true], ['NO LO TIENE NADIE', false]]);
  assert.equal(lista.listar()[0].por, 'jefe');
  // otro archivo: dos que ya estaban (se omiten) y uno nuevo que tampoco tiene nadie
  const otro = { ean: '7790000000002', nombre: 'OTRO SIN STOCK', cantidad: 3 };
  r = lista.agregar(await buscarEnTodas([ITEMS[2], otro, ITEMS[0]], SITIOS, consultar), { por: 'jefe', archivo: 'faltas2.txt' });
  assert.deepEqual(r, { nuevos: 1, yaEstaban: 2, nuevosConStock: 0, nuevosSinStock: 1 });
  assert.equal(lista.listar().length, 4);                                                    // se fue guardando
  // volver a consultar: aparece stock de uno de los que no había → pasa a la sección «hay en alguna»
  CATALOGO.Suizo['7790000000002'] = ['OTRO', 'Disponible'];
  try {
    const guardados = lista.listar();
    const act = lista.actualizar(await buscarEnTodas(guardados.map(g => ({ ean: g.ean, nombre: g.nombre, cantidad: g.cantidad })), SITIOS, consultar));
    assert.equal(act.conStock, 3);
    assert.equal(lista.listar().find(i => i.ean === '7790000000002').hayStock, true);
  } finally { delete CATALOGO.Suizo['7790000000002']; }
  lista.quitar('7790000000001');
  assert.equal(lista.listar().length, 3);
  assert.throws(() => lista.quitar('7790000000001'), /no está en la lista/);
  lista.vaciar();
  assert.deepEqual(lista.listar(), []);
});

test('HTTP: lista de faltas — importar, dos grupos, no repetir, volver a consultar, quitar y vaciar; solo para quien tiene el permiso', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const manejar = crearManejador({ usuarios, listaFaltas: crearListaFaltas(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => SITIOS, consultar });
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
    const archivo = Buffer.from('7796285286644ADERMICINA crx30 g            001\r\n7790000000001NO LO TIENE NADIE             002\r\nBASURA\r\n').toString('base64');
    assert.equal((await pedir('/api/faltas', { cookie: ana })).status, 403);                     // sin el permiso
    assert.equal((await pedir('/api/faltas/importar', { cookie: ana, cuerpo: { archivo } })).status, 403);
    assert.equal((await pedir('/api/faltas')).status, 401);
    assert.equal((await pedir('/api/faltas/importar', { cookie: enc, cuerpo: {} })).status, 400);
    assert.deepEqual((await pedir('/api/faltas', { cookie: enc })).body.items, []);              // al principio, vacía

    const r = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo, nombre: 'faltas1.txt' } });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.enArchivo, r.body.nuevos, r.body.yaEstaban, r.body.nuevosConStock, r.body.nuevosSinStock, r.body.totalErrores], [2, 2, 0, 1, 1, 1]);
    assert.deepEqual(r.body.droguerias.map(d => d.nombre), ['Suizo', 'Del Sud', 'Asoprofarma']);
    assert.deepEqual(r.body.items.map(i => [i.nombre, i.hayStock]), [['ADERMICINA crx30 g', true], ['NO LO TIENE NADIE', false]]);   // ambos quedan; uno con stock en alguna, otro en ninguna
    assert.equal(r.body.items[1].estados.suizo.estado, 'No aparece');

    const otra = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo, nombre: 'faltas2.txt' } });
    assert.deepEqual([otra.body.nuevos, otra.body.yaEstaban], [0, 2]);                           // los mismos productos: se omiten
    assert.equal(otra.body.items.length, 2);

    const act = await pedir('/api/faltas/actualizar', { cookie: enc, cuerpo: {} });
    assert.equal(act.status, 200); assert.equal(act.body.conStock, 1);
    assert.equal((await pedir('/api/faltas/quitar', { cookie: enc, cuerpo: { ean: '9999999999999' } })).status, 400);
    assert.equal((await pedir('/api/faltas/quitar', { cookie: enc, cuerpo: { ean: '7790000000001' } })).body.items.length, 1);
    await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo } });
    assert.equal((await pedir('/api/faltas/vaciar', { cookie: enc, cuerpo: {} })).body.items.length, 0);
  } finally { srv.close(); }
});
