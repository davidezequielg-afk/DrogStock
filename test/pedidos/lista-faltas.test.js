import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buscarEnTodas, MAX_CONSULTA } from '../../src/aplicacion/faltas.js';
import { leerArchivo, drogueriaDeArchivo } from '../../src/dominio/importacion.js';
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

test('drogueriaDeArchivo: pedsec = Suizo, DDS.txt = Del Sud, pedido.txt = Asoprofarma; un nombre que no lo dice no se adivina', () => {
  assert.equal(drogueriaDeArchivo('pedsec'), 'suizo');
  assert.equal(drogueriaDeArchivo('PEDSEC.ARCHIVO'), 'suizo');
  assert.equal(drogueriaDeArchivo('faltas2.pdf'), 'suizo');
  assert.equal(drogueriaDeArchivo('DDS.txt'), 'delsud');
  assert.equal(drogueriaDeArchivo('pedido.txt'), 'asoprofarma');
  assert.equal(drogueriaDeArchivo('pedido (1).txt'), 'asoprofarma');
  assert.equal(drogueriaDeArchivo('lista.txt'), null);
  assert.equal(drogueriaDeArchivo(undefined), null);
});

const SUIZO = { id: 'suizo', nombre: 'Suizo' }, DELSUD = { id: 'delsud', nombre: 'Del Sud' };

test('lista de faltas guardada: si tiene stock en la droguería DEL ARCHIVO no entra; si falta ahí, se ve si otra lo tiene; los repetidos se omiten aunque sean de otra droguería', async () => {
  const lista = crearListaFaltas(memoria());
  // Archivo de Suizo: Aderm. hay en Suizo (no está en falta); Actron NO hay en Suizo pero sí en Asoprofarma; «Nadie» no lo tiene nadie
  let r = lista.agregar(await buscarEnTodas([ITEMS[0], ITEMS[1], ITEMS[2]], SITIOS, consultar), { origen: SUIZO, por: 'jefe', archivo: 'pedsec' });
  assert.deepEqual(r, { nuevos: 2, yaEstaban: 0, conStockEnOrigen: 1, nuevosConStockEnOtra: 1, nuevosSinStock: 1, nuevosSinConfirmar: 0 });
  assert.deepEqual(lista.listar().map(i => [i.nombre, i.origen, i.hayStock]), [['ACTRON PED 4%', 'suizo', true], ['NO LO TIENE NADIE', 'suizo', false]]);
  // El mismo archivo otra vez: todo omitido
  r = lista.agregar(await buscarEnTodas([ITEMS[1], ITEMS[2]], SITIOS, consultar), { origen: SUIZO, por: 'jefe', archivo: 'pedsec' });
  assert.deepEqual(r, { nuevos: 0, yaEstaban: 2, conStockEnOrigen: 0, nuevosConStockEnOtra: 0, nuevosSinStock: 0, nuevosSinConfirmar: 0 });
  // Archivo de Del Sud: la Adermicina (poco stock en Del Sud) no entra; Actron YA ESTÁ en la lista (vino del archivo de Suizo) → se omite
  r = lista.agregar(await buscarEnTodas([ITEMS[0], ITEMS[1]], SITIOS, consultar), { origen: DELSUD, por: 'jefe', archivo: 'DDS.txt' });
  assert.deepEqual(r, { nuevos: 0, yaEstaban: 1, conStockEnOrigen: 1, nuevosConStockEnOtra: 0, nuevosSinStock: 0, nuevosSinConfirmar: 0 });
  assert.equal(lista.listar().length, 2);                                                    // no se repite por más que sea de otra droguería
  // Volver a consultar: aparece stock de «Nadie» en SUIZO → ya no está en falta y sale
  CATALOGO.Suizo['7790000000001'] = ['NADIE', 'Disponible'];
  try {
    const act = lista.actualizar(await buscarEnTodas(lista.listar().map(g => ({ ean: g.ean, nombre: g.nombre, cantidad: g.cantidad })), SITIOS, consultar));
    assert.equal(act.resueltos, 1);
    assert.deepEqual(lista.listar().map(i => [i.nombre, i.origen]), [['ACTRON PED 4%', 'suizo']]);
  } finally { delete CATALOGO.Suizo['7790000000001']; }
  lista.quitar('7793640002093');
  assert.deepEqual(lista.listar(), []);
  assert.throws(() => lista.quitar('7793640002093'), /no está en la lista/);
  lista.vaciar();
  assert.deepEqual(lista.listar(), []);
});

test('HTTP: lista de faltas — el archivo es de una droguería (por su nombre o la elegida); importar, no repetir, volver a consultar, quitar y vaciar; sin pedir usuario', async () => {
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
    // formato de Suizo: código + nombre (30) + cantidad (3)
    const suizo = Buffer.from('7796285286644' + 'ADERMICINA crx30 g'.padEnd(30) + '001\r\n7793640002093' + 'ACTRON PED 4% susp'.padEnd(30) + '006\r\n7790000000001' + 'NO LO TIENE NADIE'.padEnd(30) + '002\r\nBASURA\r\n').toString('base64');
    assert.equal((await pedir('/api/faltas', { cookie: ana })).status, 200);                     // cualquier usuario la ve
    assert.equal((await pedir('/api/faltas')).status, 200);                                      // y también quien no inició sesión
    assert.equal((await pedir('/api/faltas/importar', { cuerpo: { nombre: 'pedsec' } })).status, 400);   // sin usuario llega hasta validar el archivo (no es 401)
    assert.equal((await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { nombre: 'pedsec' } })).status, 400);
    const raro = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo: suizo, nombre: 'lista.txt' } });
    assert.equal(raro.status, 400); assert.match(raro.body.error, /No sé de qué droguería/);   // el nombre no lo dice: hay que elegirla
    assert.deepEqual((await pedir('/api/faltas', { cookie: enc })).body.items, []);              // al principio, vacía

    const r = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo: suizo, nombre: 'pedsec' } });   // «pedsec» = Suizo
    assert.equal(r.status, 200);
    assert.equal(r.body.drogueria.nombre, 'Suizo');
    assert.deepEqual([r.body.enArchivo, r.body.conStockEnOrigen, r.body.nuevos, r.body.nuevosConStockEnOtra, r.body.nuevosSinStock, r.body.totalErrores], [3, 1, 2, 1, 1, 1]);
    assert.deepEqual(r.body.items.map(i => [i.nombre, i.hayStock]), [['ACTRON PED 4% susp', true], ['NO LO TIENE NADIE', false]]);   // la Adermicina tiene stock en Suizo: no entra
    assert.deepEqual(r.body.droguerias.map(d => d.nombre), ['Suizo', 'Del Sud', 'Asoprofarma']);

    const otra = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo: suizo, nombre: 'pedsec' } });
    assert.deepEqual([otra.body.nuevos, otra.body.yaEstaban], [0, 2]);                           // los mismos productos: se omiten
    // el mismo contenido pero de Del Sud (lo elegido manda sobre el nombre): Aderm. tiene stock en Del Sud; Actron ya está (de Suizo) → no se repite
    const ds = Buffer.from('7796285286644  1ADERMICINA crx30 g\r\n7793640002093  6ACTRON PED 4% susp\r\n').toString('base64');
    const d = await pedir('/api/faltas/importar', { cookie: enc, cuerpo: { archivo: ds, nombre: 'lista.txt', drogueria: 'delsud' } });
    assert.equal(d.status, 200); assert.equal(d.body.drogueria.nombre, 'Del Sud');
    assert.deepEqual([d.body.conStockEnOrigen, d.body.nuevos, d.body.yaEstaban], [1, 0, 1]);
    assert.equal(d.body.items.length, 2);

    const act = await pedir('/api/faltas/actualizar', { cookie: enc, cuerpo: {} });
    assert.equal(act.status, 200); assert.equal(act.body.resueltos, 0);
    assert.equal((await pedir('/api/faltas/quitar', { cookie: enc, cuerpo: { ean: '9999999999999' } })).status, 400);
    assert.equal((await pedir('/api/faltas/quitar', { cookie: enc, cuerpo: { ean: '7790000000001' } })).body.items.length, 1);
    assert.equal((await pedir('/api/faltas/vaciar', { cookie: enc, cuerpo: {} })).body.items.length, 0);
  } finally { srv.close(); }
});

test('buscarEnTodasPorTandas: un archivo de más de 150 productos se consulta por tandas (antes daba error) y respeta el tope', async () => {
  const { buscarEnTodasPorTandas, MAX_LISTA } = await import('../../src/aplicacion/faltas.js');
  const items = Array.from({ length: 400 }, (_, i) => ({ ean: String(7790000000000 + i), nombre: 'P' + i, cantidad: 1 }));
  items.push({ ...items[0], cantidad: 4 });                                      // repetido: se suma
  const tandas = [];
  const r = await buscarEnTodasPorTandas(items, [SITIOS[0]], async (sitios, qs) => { tandas.push(qs.length); return consultar(sitios, qs); });
  assert.equal(r.length, 400);
  assert.equal(r[0].cantidad, 5);
  assert.ok(tandas.every(n => n <= 150));
  const demasiados = Array.from({ length: MAX_LISTA + 1 }, (_, i) => ({ ean: String(7790000000000 + i), nombre: 'P' + i, cantidad: 1 }));
  await assert.rejects(buscarEnTodasPorTandas(demasiados, SITIOS, consultar), /hasta 1500/);
});

test('lista de faltas: si una droguería no se pudo consultar, el producto queda «sin confirmar» (no «no hay en ninguna»)', async () => {
  const lista = crearListaFaltas(memoria());
  const sinAsopro = async (sitios, qs) => sitios.flatMap(s => s.nombre === 'Asoprofarma' ? qs.map(q => ({ drogueria: s.nombre, consulta: q, nombre: '-', stock: 'error: Sesión de Asoprofarma no iniciada' })) : consultar([s], qs));
  const r = lista.agregar(await buscarEnTodas([ITEMS[2]], SITIOS, sinAsopro), { origen: SUIZO, archivo: 'pedsec' });
  assert.equal(r.nuevosSinConfirmar, 1); assert.equal(r.nuevosSinStock, 0);
  assert.deepEqual(lista.listar().map(i => [i.hayStock, i.sinConfirmar]), [[false, true]]);
  // ya con la droguería disponible, se confirma
  lista.actualizar(await buscarEnTodas([ITEMS[2]], SITIOS, consultar));
  assert.deepEqual(lista.listar().map(i => [i.hayStock, i.sinConfirmar]), [[false, false]]);
});

test('HTTP: la lista de faltas es para cualquiera, sin iniciar sesión: importar, quitar y vaciar funcionan sin usuario (hoy es una sola farmacia)', async () => {
  const srv = http.createServer(crearManejador({ usuarios: crearUsuarios(memoria()), listaFaltas: crearListaFaltas(memoria()), sesiones: crearSesiones(), limite: crearLimite(), sitios: () => SITIOS, consultar }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, cuerpo) => { const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const suizo = Buffer.from('7790000000001' + 'NO LO TIENE NADIE'.padEnd(30) + '001\r\n').toString('base64');
    const importado = await pedir('/api/faltas/importar', { archivo: suizo, nombre: 'pedsec' });
    assert.equal(importado.status, 200);
    assert.equal(importado.body.enArchivo, 1);
    assert.equal(importado.body.items.length, 1);                                                    // quedó en la lista (no hay stock en ninguna)
    assert.equal((await pedir('/api/faltas')).status, 200);
    assert.equal((await pedir('/api/faltas/actualizar', {})).status, 200);
    const quitado = await pedir('/api/faltas/quitar', { ean: '7790000000001' });
    assert.equal(quitado.status, 200); assert.deepEqual(quitado.body.items, []);
    assert.equal((await pedir('/api/faltas/vaciar', {})).status, 200);
    // lo demás sigue pidiendo usuario
    assert.equal((await pedir('/api/productos')).status, 401);
    assert.equal((await pedir('/api/permisos')).status, 401);
  } finally { srv.close(); }
});
