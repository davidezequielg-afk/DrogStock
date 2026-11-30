import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearCatalogoDds, HASTA_MAXIMO } from '../../src/aplicacion/catalogo-dds.js';
import { extraerMateriales } from '../../src/infraestructura/portales/delsud.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearProductos } from '../../src/aplicacion/productos.js';
import { crearCatalogoExterno } from '../../src/aplicacion/catalogo-externo.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const esperar = async (cond, ms = 3000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('tiempo agotado'); await new Promise(r => setTimeout(r, 5)); } };

// Droguería de mentira: los materiales que "existen" están en un mapa código -> nombre.
const EXISTEN = { 150003: 'PLIDEX 200 MG 60 COMP', 150010: 'LOTRIAL 10 MG X 30', 150500: 'LOTRIAL 5 MG X 60', 151200: 'AVENO 250 ML EMUL', 152900: 'KIT LOTRIAL' };
function sitioFalso({ falla = [] } = {}) {
  const llamadas = [];
  return { llamadas, sitio: { id: 'dsx', nombre: 'Del Sud', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: {
    login: async () => ({ oficial: true }),
    explorarMateriales: async (_s, a, b) => {
      llamadas.push([a, b]);
      const f = falla.shift(); if (f) throw new Error(f);
      return Object.entries(EXISTEN).filter(([c]) => c >= a && c <= b).map(([c, n]) => ({ codigo: c, nombre: n, estado: 'Disponible' }));
    },
  } } };
}
const crear = (extra = {}) => { const alm = memoria(); let t = 0; const cambios = []; return { alm, cambios, cat: crearCatalogoDds(alm, { sesion: async () => ({}), dormir: async () => {}, pausaMs: 0, lote: 1000, alCambiar: () => cambios.push(1), reloj: () => new Date(`2026-11-07T10:00:${String(t++).padStart(2, '0')}Z`), ...extra }) }; };
const preparar = (alm, desde = 150000, hasta = 153999) => alm.guardar({ origen: 'Del Sud', desde, hasta, siguiente: desde, fecha: null, items: [] });

test('extraerMateriales: nombre, código sin ceros y estado; descarta inexistentes y sin nombre', () => {
  assert.deepEqual(extraerMateriales({ Materiales: [
    { EstadoMaterial: '', DescripcionMaterial: 'AVENO 250 ML EMUL', CodigoMaterial: '000000000000228278' },
    { EstadoMaterial: 'C', DescripcionMaterial: 'PLIDEX 200 MG 60 COMP', CodigoMaterial: '000000000000150003' },
    { EstadoMaterial: 'I', CodigoMaterial: '000000000000150004' }, { EstadoMaterial: '', CodigoMaterial: '000000000000150005' },
  ] }), [{ codigo: '228278', nombre: 'AVENO 250 ML EMUL', estado: 'Disponible' }, { codigo: '150003', nombre: 'PLIDEX 200 MG 60 COMP', estado: 'Poco stock' }]);
  assert.deepEqual(extraerMateriales(null), []);
});

test('descarga: recorre el rango por lotes, guarda el progreso y termina', async () => {
  const { alm, cat, cambios } = crear(); preparar(alm);
  const { sitio, llamadas } = sitioFalso();
  const e0 = cat.iniciar({ sitios: [sitio] });
  assert.equal(e0.corriendo, true);
  await esperar(() => !cat.estado().corriendo);
  const e = cat.estado();
  assert.deepEqual(llamadas, [[150000, 150999], [151000, 151999], [152000, 152999], [153000, 153999]]);   // 4 lotes seguidos
  assert.equal(e.completo, true); assert.equal(e.porcentaje, 100); assert.equal(e.productos, 5); assert.equal(e.ultimoError, null);
  assert.equal(alm.leer().items.length, 5);                       // quedó guardado en disco
  assert.ok(cambios.length >= 4);                                 // avisó cada avance (la pantalla se actualiza en vivo)
  assert.deepEqual(cat.buscarCodigos('lotrial'), ['150010', '150500', '152900']);   // los que empiezan igual, primero
  assert.deepEqual(cat.buscarCodigos('aveno'), ['151200']); assert.deepEqual(cat.buscarCodigos('zzz'), []);
  const j = cat.exportar();
  assert.equal(j.completo, true); assert.deepEqual(j.productos[0], { codigo: '150003', nombre: 'PLIDEX 200 MG 60 COMP', estado: 'Disponible' });
  assert.throws(() => cat.iniciar({ sitios: [sitio] }), /ya está completa/);
});

test('descarga: se puede pausar y retoma donde quedó (también con un servicio nuevo, como tras reiniciar)', async () => {
  const { alm, cat } = crear(); preparar(alm);
  const { sitio } = sitioFalso();
  let lotes = 0;
  sitio.http.explorarMateriales = (orig => async (...a) => { const r = await orig(...a); if (++lotes === 2) cat.detener(); return r; })(sitio.http.explorarMateriales);
  cat.iniciar({ sitios: [sitio] });
  await esperar(() => !cat.estado().corriendo);
  assert.equal(cat.estado().siguiente, 152000); assert.equal(cat.estado().completo, false); assert.equal(cat.estado().porcentaje, 50);
  const { cat: cat2 } = (() => { let t = 0; return { cat: crearCatalogoDds(alm, { sesion: async () => ({}), dormir: async () => {}, pausaMs: 0, lote: 1000 }) }; })();
  assert.equal(cat2.estado().siguiente, 152000);                  // el servicio nuevo sabe dónde había quedado
  const { sitio: s2, llamadas } = sitioFalso();
  cat2.iniciar({ sitios: [s2] }); await esperar(() => !cat2.estado().corriendo);
  assert.deepEqual(llamadas, [[152000, 152999], [153000, 153999]]);   // no repite lo ya descargado
  assert.equal(cat2.estado().productos, 5);
});

test('descarga: reintenta los errores pasajeros y se detiene si DDS rechaza o limita', async () => {
  let c = crear(); preparar(c.alm, 150000, 150999);
  let f = sitioFalso({ falla: ['Del Sud respondió HTTP 500', 'timeout'] });
  c.cat.iniciar({ sitios: [f.sitio] }); await esperar(() => !c.cat.estado().corriendo);
  assert.equal(c.cat.estado().completo, true); assert.equal(f.llamadas.length, 3);              // 2 fallos + el intento que anduvo

  c = crear(); preparar(c.alm, 150000, 150999);
  f = sitioFalso({ falla: ['Del Sud respondió HTTP 500', 'Del Sud respondió HTTP 500', 'Del Sud respondió HTTP 500'] });
  c.cat.iniciar({ sitios: [f.sitio] }); await esperar(() => !c.cat.estado().corriendo);
  assert.match(c.cat.estado().ultimoError, /HTTP 500/); assert.equal(c.cat.estado().completo, false); assert.equal(f.llamadas.length, 3);   // 3 intentos y se detiene

  for (const motivo of ['Credenciales de Del Sud inválidas o sin permiso', 'Del Sud respondió HTTP 429']) {
    c = crear(); preparar(c.alm, 150000, 150999);
    f = sitioFalso({ falla: [motivo] });
    c.cat.iniciar({ sitios: [f.sitio] }); await esperar(() => !c.cat.estado().corriendo);
    assert.equal(f.llamadas.length, 1, motivo);                    // no se insiste si rechaza o limita
    assert.match(c.cat.estado().ultimoError, /Credenciales|429/);
  }
});

test('descarga: pide Del Sud con la API oficial, no corre dos a la vez y el rango tiene tope', async () => {
  const { alm, cat } = crear(); preparar(alm, 150000, 150999);
  assert.throws(() => cat.iniciar({ sitios: [{ id: 'x', nombre: 'X', http: {} }] }), /API oficial configurada/);
  assert.throws(() => cat.iniciar({ sitios: [{ ...sitioFalso().sitio, soloCodigos: false }] }), /API oficial configurada/);   // portal web: no sirve
  assert.throws(() => cat.iniciar({ sitios: [{ ...sitioFalso().sitio, pass: '' }] }), /API oficial configurada/);              // sin configurar
  const lento = sitioFalso(); let soltar; lento.sitio.http.explorarMateriales = () => new Promise(r => { soltar = () => r([]); });
  cat.iniciar({ sitios: [lento.sitio] });
  assert.throws(() => cat.iniciar({ sitios: [lento.sitio] }), /Ya hay una descarga en curso/);
  await esperar(() => soltar); cat.detener(); soltar(); await esperar(() => !cat.estado().corriendo);   // pausa con un lote en vuelo
  const ampliado = sitioFalso(); let soltar2; ampliado.sitio.http.explorarMateriales = () => new Promise(r => { soltar2 = () => r([]); });
  cat.iniciar({ sitios: [ampliado.sitio], hasta: 5_000_000, desdeCero: true });                  // ampliar (con tope) y empezar de cero
  assert.equal(cat.estado().hasta, HASTA_MAXIMO); assert.equal(cat.estado().siguiente, 150000);
  await esperar(() => soltar2); cat.detener(); soltar2(); await esperar(() => !cat.estado().corriendo);
});

// --- Rutas y búsqueda por nombre -----------------------------------------------------------------------------------
test('HTTP: el encargado inicia y descarga el catálogo de Del Sud; cualquiera busca por nombre con él', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const { alm, cat } = crear(); preparar(alm);
  const consultadas = [];
  const { sitio } = sitioFalso();
  sitio.http.buscar = async (_s, q) => { consultadas.push(q); if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo por código'), { soloCodigos: true });
    return EXISTEN[q] ? [{ nombre: `DDS ${EXISTEN[q]}`, stock: 'Disponible', codigo: q }] : []; };
  const manejar = crearManejador({ usuarios, pedidos: crearPedidos(memoria()), faltantes: crearFaltantes(memoria()), productos: crearProductos(memoria()), catalogoExterno: crearCatalogoExterno(memoria()), catalogoDds: cat,
    sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [sitio] });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie, crudo } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], cabecera: r.headers.get('content-disposition'), body: crudo ? await r.text() : await r.json().catch(() => null) };
  };
  const login = async (u, c) => (await pedir('/api/login', { cuerpo: { usuario: u, clave: c } })).cookie;
  try {
    const [enc, ana] = [await login('enc', '3333'), await login('ana', '1111')];
    const buscar = cookie => pedir('/api/stock', { cookie, cuerpo: { productos: ['lotrial'], sitios: ['dsx'] } });
    assert.match((await buscar()).body.filas[0].stock, /todavía no hay con qué traducir/);          // antes: explica qué hacer
    assert.equal((await pedir('/api/productos/catalogo-delsud', { cookie: ana })).status, 403);
    assert.equal((await pedir('/api/productos/catalogo-delsud', { cookie: ana, cuerpo: { accion: 'iniciar' } })).status, 403);
    assert.equal((await pedir('/api/productos/catalogo-delsud/descargar', { cookie: ana })).status, 403);
    assert.equal((await pedir('/api/productos/catalogo-delsud', { cookie: enc, cuerpo: { accion: 'raro' } })).status, 400);
    const ini = await pedir('/api/productos/catalogo-delsud', { cookie: enc, cuerpo: { accion: 'iniciar' } });
    assert.equal(ini.status, 200); assert.equal(ini.body.corriendo, true);
    await esperar(() => !cat.estado().corriendo);
    const est = (await pedir('/api/productos/catalogo-delsud', { cookie: enc })).body;
    assert.equal(est.completo, true); assert.equal(est.productos, 5);

    const archivo = await pedir('/api/productos/catalogo-delsud/descargar', { cookie: enc, crudo: true });
    assert.match(archivo.cabecera, /catalogo-delsud\.json/);
    assert.equal(JSON.parse(archivo.body).productos.length, 5);

    for (const cookie of [undefined, ana, enc]) {                                                  // cualquiera, con o sin usuario
      const filas = (await buscar(cookie)).body.filas;
      assert.deepEqual(filas.map(f => f.nombre).sort(), ['DDS KIT LOTRIAL', 'DDS LOTRIAL 10 MG X 30', 'DDS LOTRIAL 5 MG X 60']);
    }
    assert.deepEqual([...new Set(consultadas.filter(q => /^\d+$/.test(q)))].sort(), ['150010', '150500', '152900']);   // por código de material
    assert.equal((await pedir('/api/productos/catalogo-delsud', { cookie: enc, cuerpo: { accion: 'detener' } })).status, 200);
  } finally { srv.close(); }
});

test('importar: carga un catálogo exportado (lo que se descarga con «Descargar JSON») y se puede buscar por nombre', () => {
  const origen = crearCatalogoDds(memoria());
  origen.importar({ productos: [{ codigo: '150003', nombre: 'PLIDEX 200 MG', estado: '' }, { codigo: '0150010', nombre: 'LOTRIAL 10 MG', estado: 'C' }, { codigo: '150003', nombre: 'repetido' }, { codigo: 'x', nombre: 'malo' }, { codigo: '9', nombre: '' }] });
  const archivo = origen.exportar();
  const destino = crearCatalogoDds(memoria());
  const e = destino.importar(JSON.parse(JSON.stringify(archivo)));
  assert.equal(e.productos, 2);
  assert.equal(e.completo, true);
  assert.deepEqual(destino.buscarCodigos('lotrial'), ['150010']);
});

test('importar: rechaza archivos sin lista de productos o sin ninguno válido', () => {
  const c = crearCatalogoDds(memoria());
  assert.throws(() => c.importar({}), /formato/);
  assert.throws(() => c.importar({ productos: [{ codigo: 'a', nombre: 'b' }] }), /válidos/);
});
