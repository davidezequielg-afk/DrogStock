import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extraerProductos, estadoDeStock, urlBusqueda,
  estadoDeStockApiOficial, extraerProductosApiOficial, esApiOficial, URL_API_OFICIAL
} from '../../src/infraestructura/portales/delsud.js';

const hay = { productName: 'AVENO 250 ML EMUL        ', stockStatus: ' ', stock: [{ centroId: 'BSAS', estadoStockId: ' ', disponible: 1 }] };
const falta = { productName: 'NIVEA ATOPIC CONTROL SPRAY', stockStatus: 'F', stock: [{ centroId: 'BSAS', estadoStockId: 'F', disponible: 0 }] };

test('estadoDeStock: disponible > 0 en algún centro = Disponible; faltante = Sin stock', () => {
  assert.equal(estadoDeStock(hay), 'Disponible');
  assert.equal(estadoDeStock(falta), 'Sin stock');
  assert.equal(estadoDeStock({ stock: [{ disponible: 0 }, { disponible: 3 }] }), 'Disponible');
  assert.equal(estadoDeStock({}), 'Sin stock');
});

test('extraerProductos limpia nombres y descarta filas vacías', () => {
  assert.deepEqual(extraerProductos({ result: [hay, falta, { productName: '  ' }] }), [
    { nombre: 'AVENO 250 ML EMUL', stock: 'Disponible' },
    { nombre: 'NIVEA ATOPIC CONTROL SPRAY', stock: 'Sin stock' },
  ]);
  assert.deepEqual(extraerProductos({}), []);
  assert.deepEqual(extraerProductos(null), []);
});

test('urlBusqueda codifica la consulta', () => {
  const u = new URL(urlBusqueda('ibu evanol 400&x'));
  assert.equal(u.searchParams.get('descripcion'), 'ibu evanol 400&x');
  assert.equal(u.hostname, 'apib2b.delsud.com.ar');
});

test('API Oficial: esApiOficial detecta endpoint o usuario numérico sin @', () => {
  assert.equal(esApiOficial({ url: URL_API_OFICIAL, user: '0000010840' }), true);
  assert.equal(esApiOficial({ url: 'https://pedidos.delsud.com.ar/login', user: '0000010840' }), true);
  assert.equal(esApiOficial({ url: 'https://pedidos.delsud.com.ar/login', user: 'farmacia@gmail.com' }), false);
});

test('API Oficial: estadoDeStockApiOficial mapea códigos de DDS', () => {
  assert.equal(estadoDeStockApiOficial(''), 'Disponible');
  assert.equal(estadoDeStockApiOficial(' '), 'Disponible');
  assert.equal(estadoDeStockApiOficial('C'), 'Poco stock');
  assert.equal(estadoDeStockApiOficial('F'), 'Sin stock');
  assert.equal(estadoDeStockApiOficial('N'), 'Sin stock');
  assert.equal(estadoDeStockApiOficial('I'), 'Sin stock');
});

test('API Oficial: extraerProductosApiOficial extrae productos válidos y omite inexistentes', () => {
  const respuesta = {
    Materiales: [
      { EstadoMaterial: 'I', CodigoBarra: '123' },
      { EstadoMaterial: '', DescripcionMaterial: 'ASEPTOBRON FORTE', CodigoBarra: '7795337907308', CodigoMaterial: '000000000000133368' },
      { EstadoMaterial: 'C', DescripcionMaterial: 'DIUREX 25 MG', CodigoMaterial: '000000000000112816' }
    ]
  };
  assert.deepEqual(extraerProductosApiOficial(respuesta), [
    { nombre: 'ASEPTOBRON FORTE', stock: 'Disponible', ean: '7795337907308', codigo: '000000000000133368' },
    { nombre: 'DIUREX 25 MG', stock: 'Poco stock', codigo: '000000000000112816' }
  ]);
});

// --- API oficial: respuestas reales de DDS (cuenta de prueba) y catálogo según el manual -------------------------
import { delsud, extraerCatalogo, filtrarCatalogoDds, reiniciarCatalogoDds } from '../../src/infraestructura/portales/delsud.js';

const REAL = { // respuesta real de ObtenerStock (códigos de barras de la farmacia)
  Cliente: { NumeroCliente: '0000010840', Centro: 'AVLL' },
  Materiales: [
    { EstadoMaterial: 'I', CodigoBarra: '7791969003630' },
    { EstadoMaterial: '', DescripcionMaterial: 'AVENO 250 ML EMUL', CodigoMaterial: '000000000000228278', CodigoBarra: '7793742004377' },
    { EstadoMaterial: '', DescripcionMaterial: 'MODATON 5 MG 20 COMP REC', CodigoMaterial: '000000000000115589', CodigoBarra: '7795378001119' },
  ],
};
const CATALOGO_DOC = { Productos: [ // ejemplo del manual de ObtenerCatalogoProductos
  { CodigoMaterialDDS: '000000000000100010', Descripcion: 'ANFOLIC 5 MG CPR X 10', CodigosBarra: [{ EAN: '857371000735', EsPrincipal: true }, { EAN: '857371000654', EsPrincipal: false }] },
  { CodigoMaterialDDS: '000000000000228278', Descripcion: 'AVENO 250 ML EMUL', CodigosBarra: [{ EAN: '7793742004377', EsPrincipal: true }] },
  { CodigoMaterialDDS: '000000000000100011', Descripcion: 'VARTALON DUO X 30 SOB', CodigosBarra: [] },
] };
const ses = { oficial: true, url: URL_API_OFICIAL, auth: 'x', usuario: '0000010840' };

// Reemplaza fetch por un servicio de mentira que registra los pedidos.
function conServicio(rutas) {
  const original = globalThis.fetch; const pedidos = [];
  globalThis.fetch = async (url, opts) => {
    const cuerpo = JSON.parse(opts.body); pedidos.push({ url: String(url), cuerpo });
    const r = rutas(String(url), cuerpo, pedidos.length);
    const texto = r.body === undefined ? '' : JSON.stringify(r.body);
    return new Response(r.status === 204 ? null : texto, { status: r.status ?? 200, headers: r.headers });
  };
  return { pedidos, restaurar: () => { globalThis.fetch = original; reiniciarCatalogoDds(); } };
}

test('API oficial por código: devuelve lo que existe y descarta los materiales inexistentes', async () => {
  const s = conServicio(() => ({ body: REAL }));
  try {
    const r = await delsud.http.buscar(ses, '7793742004377');
    assert.deepEqual(r.map(p => [p.nombre, p.stock, p.ean]), [['AVENO 250 ML EMUL', 'Disponible', '7793742004377'], ['MODATON 5 MG 20 COMP REC', 'Disponible', '7795378001119']]);
    // se pregunta por código de barras Y por código de material (un número de 5+ dígitos puede ser cualquiera de los dos)
    assert.deepEqual(s.pedidos[0].cuerpo, { Cliente: { NumeroCliente: '0000010840' }, Materiales: [{ CodigoBarra: '7793742004377' }, { CodigoMaterial: '7793742004377' }] });
  } finally { s.restaurar(); }
});

test('API oficial: HTTP 204 y errores se manejan (antes el 204 rompía con "Unexpected end of JSON")', async () => {
  let s = conServicio(() => ({ status: 204 }));
  try { assert.deepEqual(await delsud.http.buscar(ses, '7790000000000'), []); } finally { s.restaurar(); }
  s = conServicio(() => ({ status: 403, body: { Message: 'Acceso denegado' } }));
  try { await assert.rejects(delsud.http.buscar(ses, '7790000000000'), /Credenciales de Del Sud inválidas/); } finally { s.restaurar(); }
  s = conServicio(() => ({ status: 400, body: { Message: 'Los parametros proporcionados no son correctos' } }));
  try { await assert.rejects(delsud.http.buscar(ses, '7790000000000'), /HTTP 400: Los parametros/); } finally { s.restaurar(); }
});

test('API oficial por nombre, sin permiso de catálogo: avisa que solo busca por código y no insiste', async () => {
  const s = conServicio(url => url.endsWith('obtenerCatalogoProductos') ? { status: 403, body: { Message: 'Acceso denegado' } } : { body: REAL });
  try {
    const e1 = await delsud.http.buscar(ses, 'aveno').catch(e => e);
    assert.equal(e1.soloCodigos, true);
    assert.match(e1.message, /solo busca por código de barras o de material/);
    await delsud.http.buscar(ses, 'modaton').catch(() => {});
    assert.equal(s.pedidos.filter(p => p.url.endsWith('obtenerCatalogoProductos')).length, 1);   // el 403 se recuerda por unas horas
    assert.equal(s.pedidos.filter(p => p.url.endsWith('obtenerStock')).length, 0);                // y jamás se manda un nombre como si fuera un código
  } finally { s.restaurar(); }
});

test('API oficial por nombre, con catálogo habilitado: busca en el catálogo y consulta el stock por código de material', async () => {
  const pag = { 1: { Productos: CATALOGO_DOC.Productos.slice(0, 2) }, 2: { Productos: CATALOGO_DOC.Productos.slice(2) } };
  const s = conServicio((url, cuerpo) => url.endsWith('obtenerCatalogoProductos')
    ? { body: pag[cuerpo.Pagina], headers: { 'Last-Page': '2' } }
    : { body: { Materiales: [{ EstadoMaterial: 'C', DescripcionMaterial: 'AVENO 250 ML EMUL', CodigoMaterial: '000000000000228278' }] } });
  try {
    const r = await delsud.http.buscar(ses, 'AVENO emul');
    assert.deepEqual(r, [{ nombre: 'AVENO 250 ML EMUL', stock: 'Poco stock', codigo: '000000000000228278', ean: '7793742004377' }]); // el catálogo aporta el código de barras
    const stock = s.pedidos.find(p => p.url.endsWith('obtenerStock'));
    assert.deepEqual(stock.cuerpo.Materiales, [{ CodigoMaterial: '000000000000228278' }]);
    assert.deepEqual(s.pedidos.filter(p => p.url.endsWith('obtenerCatalogoProductos')).map(p => p.cuerpo.Pagina), ['1', '2']);   // cada página, una vez
    await delsud.http.buscar(ses, 'vartalon');
    assert.equal(s.pedidos.filter(p => p.url.endsWith('obtenerCatalogoProductos')).length, 2);        // catálogo en memoria
    assert.deepEqual(await delsud.http.buscar(ses, 'zzzz'), []);
  } finally { s.restaurar(); }
});

test('catálogo: lectura según el manual y filtro por nombre sin tildes ni orden de palabras', () => {
  const c = extraerCatalogo(CATALOGO_DOC);
  assert.deepEqual(c[0], { c: '000000000000100010', n: 'ANFOLIC 5 MG CPR X 10', e: ['857371000735', '857371000654'] });
  assert.deepEqual(extraerCatalogo({}), []);
  assert.deepEqual(filtrarCatalogoDds(c, 'x 10 anfolic').map(p => p.n), ['ANFOLIC 5 MG CPR X 10']);
  assert.deepEqual(filtrarCatalogoDds(c, 'ÁVENO').map(p => p.n), ['AVENO 250 ML EMUL']);
  assert.deepEqual(filtrarCatalogoDds(c, '  '), []);
});

test('soloCodigos: solo la API oficial (cuenta numérica) busca únicamente por código', () => {
  assert.equal(delsud.soloCodigos({ user: '0000010840', url: '' }), true);
  assert.equal(delsud.soloCodigos({ user: 'farmacia@correo.com', url: 'https://pedidos.delsud.com.ar/login' }), false);
});

// --- Modo combinado: API para códigos + portal web para nombres -------------------------------------------------
import { crearPortalDelsud } from '../../src/infraestructura/portales/delsud.js';

const RESPUESTA_WEB = { result: [
  { productName: 'LOTRIAL 5 MG X 60  ', stock: [{ centroId: 'BSAS', disponible: 3 }] },
  { productName: 'LOTRIAL 10 MG X 30', stock: [{ centroId: 'BSAS', disponible: 0 }], stockStatus: 'F' },
] };

test('combinado: los códigos van por la API y los nombres por el portal web', async () => {
  const llamadasWeb = [];
  const portal = crearPortalDelsud({ loginWeb: async sitio => { llamadasWeb.push(sitio); return { token: 'TOKEN-WEB', exp: Date.now() + 3_600_000 }; } });
  const sitio = { id: 'delsud', user: '0000010840', pass: 'clave-api', url: 'https://pedidos.delsud.com.ar/login', webUser: 'farmacia@correo.com', webPass: 'clave-web' };
  const original = globalThis.fetch; const pedidos = [];
  globalThis.fetch = async (url, opts) => {
    pedidos.push({ url: String(url), auth: opts.headers.Authorization });
    return String(url).includes('apib2b') ? new Response(JSON.stringify(RESPUESTA_WEB)) : new Response(JSON.stringify(REAL));
  };
  try {
    const ses = await portal.http.login(sitio);
    assert.equal(llamadasWeb.length, 0);                                            // el login web no se pide hasta que hace falta
    assert.equal((await portal.http.buscar(ses, '7793742004377')).length, 2);        // código -> API oficial (Basic)
    assert.match(pedidos[0].auth, /^Basic /); assert.ok(pedidos[0].url.includes('obtenerStock'));

    const r = await portal.http.buscar(ses, 'lotrial');                              // nombre -> portal web (Bearer)
    assert.deepEqual(r.map(p => [p.nombre, p.stock]), [['LOTRIAL 5 MG X 60', 'Disponible'], ['LOTRIAL 10 MG X 30', 'Sin stock']]);
    const web = pedidos.at(-1);
    assert.ok(web.url.includes('apib2b.delsud.com.ar')); assert.equal(web.auth, 'Bearer TOKEN-WEB');
    // para el login web se usan las credenciales web, JAMÁS el número de cliente de la API
    assert.equal(llamadasWeb[0].user, 'farmacia@correo.com'); assert.equal(llamadasWeb[0].pass, 'clave-web');
    await portal.http.buscar(ses, 'lotrial 10');
    assert.equal(llamadasWeb.length, 1);                                            // la sesión web se reutiliza
  } finally { globalThis.fetch = original; reiniciarCatalogoDds(); }
});

test('combinado sin sesión web iniciada: el nombre cae al catálogo / aviso, y nunca se prueba el número de cliente en el login web', async () => {
  const llamadasWeb = [];
  const portal = crearPortalDelsud({ loginWeb: async sitio => { llamadasWeb.push(sitio); throw new Error('Sesión de Del Sud no iniciada: abrí scripts\\abrir-delsud.bat'); } });
  const sitio = { id: 'delsud', user: '0000010840', pass: 'clave-api', url: 'https://pedidos.delsud.com.ar/login' };   // sin WEB_USER
  const s = conServicio(url => url.endsWith('obtenerCatalogoProductos') ? { status: 403, body: { Message: 'Acceso denegado' } } : { body: REAL });
  try {
    const ses = await portal.http.login(sitio);
    const e = await portal.http.buscar(ses, 'lotrial').catch(e => e);
    assert.equal(e.soloCodigos, true);
    assert.match(e.message, /abrir-delsud\.bat/);                                    // el aviso explica cómo habilitar el nombre
    assert.equal(llamadasWeb[0].user, ''); assert.equal(llamadasWeb[0].pass, '');     // sin credenciales web -> sin intento de autologin
    assert.equal(s.pedidos.filter(p => p.url.endsWith('obtenerStock')).length, 0);
  } finally { s.restaurar(); }
});

test('solo portal web (DELSUD_USER es un correo): funciona como antes, con sus credenciales', async () => {
  const llamadasWeb = [];
  const portal = crearPortalDelsud({ loginWeb: async sitio => { llamadasWeb.push(sitio); return { token: 'T', exp: Date.now() + 3_600_000 }; } });
  const sitio = { id: 'delsud', user: 'farmacia@correo.com', pass: 'clave', url: 'https://pedidos.delsud.com.ar/login' };
  assert.equal(portal.soloCodigos(sitio), false);
  assert.equal(portal.manual, true);                                                // abrir-delsud.bat puede abrir la ventana
  const ses = await portal.http.login(sitio);
  assert.equal(ses.token, 'T'); assert.equal(llamadasWeb[0].user, 'farmacia@correo.com');
});

test('buscarCodigos: varios códigos (barras y material) en UNA llamada, sin repetidos y solo con la API oficial', async () => {
  const s = conServicio(() => ({ body: { Materiales: [{ EstadoMaterial: 'F', DescripcionMaterial: 'AVENO 250 ML EMUL', CodigoMaterial: '000000000000228278', CodigoBarra: '7793742004377' }, { EstadoMaterial: 'I', CodigoMaterial: '000000000000999999' }] } }));
  try {
    const r = await delsud.http.buscarCodigos(ses, ['228278', '7793742004377', '228278', ' 150010 ', '']);
    assert.equal(s.pedidos.length, 1);                                                      // una sola llamada a la API
    assert.deepEqual(s.pedidos[0].cuerpo.Materiales, [{ CodigoMaterial: '228278' }, { CodigoBarra: '7793742004377' }, { CodigoMaterial: '150010' }]);
    assert.deepEqual(r, [{ nombre: 'AVENO 250 ML EMUL', stock: 'Sin stock', ean: '7793742004377', codigo: '000000000000228278' }]);
    assert.deepEqual(await delsud.http.buscarCodigos(ses, []), []); assert.equal(s.pedidos.length, 1);   // lista vacía: ni llama
    await assert.rejects(delsud.http.buscarCodigos({ token: 'x' }, ['1']), /requiere la API oficial/);
  } finally { s.restaurar(); }
});
