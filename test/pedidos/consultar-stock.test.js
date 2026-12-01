import test from 'node:test';
import assert from 'node:assert/strict';
import { consultarTodos, verificarFilas } from '../../src/aplicacion/consultar-stock.js';

// Droguerías de mentira. "libre" busca por nombre y por código; "limitada" solo por código (como Del Sud con la API oficial).
let n = 0;
const libre = (nombre, catalogo) => ({ id: `libre${++n}`, nombre, url: 'x', user: 'u', pass: 'p', http: {
  login: async () => ({}),
  buscar: async (_s, q) => catalogo.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase()) || p.ean === q).map(p => ({ ...p })),
} });
const limitada = (nombre, porEan) => {
  const llamadas = [];
  return { llamadas, sitio: { id: `lim${++n}`, nombre, url: 'x', user: '0001', pass: 'p', soloCodigos: true, http: {
    login: async () => ({}),
    buscar: async (_s, q) => {
      llamadas.push(q);
      if (!/^\d{5,}$/.test(q)) throw Object.assign(new Error('solo busca por código'), { soloCodigos: true });
      return porEan[q] ? [{ nombre: porEan[q][0], stock: porEan[q][1], ean: q }] : [];
    },
  } } };
};
const ASOPRO = [{ nombre: 'AVENO EMULSION X 250', stock: 'Disponible', ean: '7793742004377' }, { nombre: 'AVENO CREMA', stock: 'Sin stock', ean: '7793742005459' }];

test('nombre en una droguería que solo busca por código: usa los códigos de barras que encontró la otra', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([d.sitio, a], ['aveno']);
  const delSud = filas.filter(f => f.drogueria === 'Del Sud');
  assert.deepEqual(delSud.map(f => [f.consulta, f.nombre, f.stock, f.ean]), [['aveno', 'AVENO 250 ML EMUL', 'Disponible', '7793742004377']]);
  assert.ok(!d.llamadas.includes('aveno') || d.llamadas.indexOf('aveno') === 0); // el nombre se intentó una vez (para saber si tiene catálogo)
  assert.deepEqual(d.llamadas.filter(q => /^\d+$/.test(q)).sort(), ['7793742004377', '7793742005459']);
  assert.equal(filas.filter(f => f.drogueria === 'Asoprofarma').length, 2);
  assert.equal(filas[0].drogueria, 'Del Sud');                                       // se conserva el orden pedido
});

test('nombre sin otra droguería que aporte códigos: aviso claro (no un error ni un "sin resultados" engañoso)', async () => {
  const d = limitada('Del Sud', {});
  const filas = await consultarTodos([d.sitio], ['aveno']);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].nombre, '-');
  assert.match(filas[0].stock, /solo busca por código/);
  assert.ok(!filas[0].stock.startsWith('error'));
});

test('nombre que ninguna otra droguería encuentra: Del Sud no pudo buscarlo y lo dice (no "sin resultados")', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([d.sitio, a], ['zzzz']);
  const delSud = filas.find(f => f.drogueria === 'Del Sud');
  assert.match(delSud.stock, /solo busca por código/);   // sin códigos de barras que probar, no se buscó: decir "sin resultados" engañaría
});

test('solo códigos de barras: todas las droguerías van en paralelo, sin esperar a las otras', async () => {
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  const filas = await consultarTodos([a, d.sitio], ['7793742004377']);
  assert.deepEqual(filas.map(f => [f.drogueria, f.stock]), [['Asoprofarma', 'Disponible'], ['Del Sud', 'Disponible']]);
  assert.deepEqual(d.llamadas, ['7793742004377']);
});

// --- Camino rápido por nombre (catálogo local -> UNA llamada a la API) ---------------------------------------------
test('nombre con catálogo local: una sola llamada con todos los códigos, sin esperar a las otras droguerías ni probar el nombre', async () => {
  const eventos = [];
  const lenta = { id: `lenta${++n}`, nombre: 'Asoprofarma', url: 'x', user: 'u', pass: 'p', http: { login: async () => ({}),
    buscar: async () => { await new Promise(r => setTimeout(r, 250)); eventos.push('otra termina'); return []; } } };
  const delSud = { id: `dds${++n}`, nombre: 'Del Sud', url: 'x', user: '1', pass: 'p', soloCodigos: true, http: { login: async () => ({}),
    buscar: async (_s, q) => { eventos.push(`buscar(${q})`); throw Object.assign(new Error('solo por código'), { soloCodigos: true }); },
    buscarCodigos: async (_s, codigos) => { eventos.push(`lote(${codigos.join(',')})`); return [
      { nombre: 'LOTRIAL 10 MG', stock: 'Disponible', codigo: '150010' }, { nombre: 'LOTRIAL 10 MG', stock: 'Disponible', codigo: '150010', ean: '7795345011608' },   // el mismo producto por dos caminos
      { nombre: 'LOTRIAL 5 MG', stock: 'Sin stock', codigo: '150500' }]; } } };
  const filas = await consultarTodos([delSud, lenta], ['lotrial'], { indice: () => ['150010', '150500', '7795345011608'] });
  const dds = filas.filter(f => f.drogueria === 'Del Sud');
  assert.deepEqual(dds.map(f => [f.consulta, f.nombre, f.stock]), [['lotrial', 'LOTRIAL 10 MG', 'Disponible'], ['lotrial', 'LOTRIAL 5 MG', 'Sin stock']]);   // sin duplicados
  assert.deepEqual(eventos.filter(e => e.startsWith('lote')), ['lote(150010,150500,7795345011608)']);                  // UNA llamada con todos los códigos
  assert.ok(!eventos.includes('buscar(lotrial)'));                                                                     // no se probó el nombre en la API
  assert.ok(eventos.indexOf('lote(150010,150500,7795345011608)') < eventos.indexOf('otra termina'));                  // sin esperar a la otra droguería
});

test('nombre sin coincidencias en el catálogo local: cae al camino de siempre (portal y códigos de las otras droguerías)', async () => {
  let lotes = 0;
  const a = libre('Asoprofarma', ASOPRO);
  const d = limitada('Del Sud', { 7793742004377: ['AVENO 250 ML EMUL', 'Disponible'] });
  d.sitio.http.buscarCodigos = async () => { lotes++; return []; };
  const filas = await consultarTodos([d.sitio, a], ['aveno'], { indice: () => [] });
  assert.equal(lotes, 0);       // el índice local no se usó; (la verificación por código usa el camino de los códigos, no el lote del índice)
  assert.deepEqual(filas.filter(f => f.drogueria === 'Del Sud').map(f => f.nombre), ['AVENO 250 ML EMUL']);
});

test('si una droguería llega al máximo de resultados se avisa que puede haber más (y no se avisa si no llegó)', async () => {
  const { MAX_RESULTADOS } = await import('../../src/dominio/resultado.js');
  const sitio = n => ({ id: 'x', nombre: 'X', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async () => Array.from({ length: n }, (_, i) => ({ nombre: 'P' + i, stock: 'Disponible' })) } });
  const lleno = await consultarTodos([sitio(MAX_RESULTADOS)], ['lot']);
  assert.equal(lleno.filter(f => f.nombre === '-' && /primeros 30/.test(f.stock)).length, 1);
  const pocos = await consultarTodos([sitio(5)], ['lot']);
  assert.equal(pocos.some(f => f.nombre === '-'), false);
  const porCodigo = await consultarTodos([sitio(MAX_RESULTADOS)], ['7796285286644']);
  assert.equal(porCodigo.some(f => f.nombre === '-'), false);       // por código no hay «más resultados»
});

test('verificación por código de barras: lo que Asoprofarma informa con su código se confirma en las demás droguerías por CÓDIGO', async () => {
  const consultas = [];
  // Asoprofarma informa el código de cada producto; Suizo no (por nombre) pero sí encuentra un producto por código.
  const asopro = { id: 'asoprofarma', nombre: 'Asoprofarma', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async (_s, q) => (consultas.push(['asopro', q]), [{ nombre: 'LOTEMAX GTS X 5 ML', stock: 'Disponible', ean: '7790000000011' }, { nombre: 'LOTEMAX UNGUENTO 3,5 G', stock: 'Sin stock', ean: '7790000000028' }]) } };
  const suizo = { id: 'suizo', nombre: 'Suizo', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async (_s, q) => {
    consultas.push(['suizo', q]);
    if (q === '7790000000011') return [{ nombre: 'LOTEMAX 05% SUS OFT X 5ML', stock: 'Disponible' }];       // el mismo producto, confirmado por código
    if (q === '7790000000028') return [];                                                                  // Suizo no tiene el ungüento
    return [{ nombre: 'LOTEMAX 05% SUS OFT X 5ML', stock: 'Disponible' }, { nombre: 'LOTEMAX 05% UNG X 3,5 GR', stock: 'Poco stock' }];   // por nombre
  } } };
  const filas = await consultarTodos([suizo, asopro], ['lotemax']);
  assert.ok(consultas.some(([s, q]) => s === 'suizo' && q === '7790000000011'));                          // se verificó por código
  assert.ok(!consultas.some(([s, q]) => s === 'asopro' && /^\d{13}$/.test(q)));                             // Asoprofarma no se vuelve a preguntar por lo que ella misma informó
  const verificada = filas.filter(f => f.drogueria === 'Suizo' && /SUS OFT/.test(f.nombre));
  assert.equal(verificada.length, 1);                                                                       // sin repetir el hallado por nombre
  assert.equal(verificada[0].ean, '7790000000011');                                                        // y ahora con su código de barras
  assert.ok(filas.some(f => f.drogueria === 'Suizo' && /UNG/.test(f.nombre) && !f.ean));                    // lo que no se pudo verificar queda como estaba
});

test('verificación por código: una droguería que falló no se vuelve a consultar y sin códigos no se hace nada extra', async () => {
  let llamadas = 0;
  const rota = { id: 'r', nombre: 'Rota', url: 'u', user: 'u', pass: 'p', http: { login: async () => { llamadas++; throw new Error('sin sesión'); }, buscar: async () => [] } };
  const sinCodigo = { id: 's', nombre: 'S', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async () => [{ nombre: 'X 5 ML', stock: 'Disponible' }] } };
  const filas = await consultarTodos([rota, sinCodigo], ['x']);
  assert.equal(filas.filter(f => f.drogueria === 'S').length, 1);
  assert.ok(llamadas <= 2);                                                                                  // el intento normal (con su reintento), no uno por código
});

// --- Búsqueda en dos pasos: primero lo que responden las droguerías, después la confirmación por código de barras ---
const lotemax = () => {
  const consultas = [];
  const asopro = { id: 'asoprofarma', nombre: 'Asoprofarma', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async (_s, q) => (consultas.push(['asopro', q]), [{ nombre: 'LOTEMAX GTS X 5 ML', stock: 'Disponible', ean: '7790000000011' }]) } };
  const suizo = { id: 'suizo', nombre: 'Suizo', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async (_s, q) => {
    consultas.push(['suizo', q]);
    return q === '7790000000011' ? [{ nombre: 'LOTEMAX 05% SUS OFT X 5ML', stock: 'Disponible' }] : [{ nombre: 'LOTEMAX 05% SUS OFT X 5ML', stock: 'Disponible' }];
  } } };
  return { consultas, sitios: [suizo, asopro] };
};

test('verificar:false devuelve lo hallado por nombre sin consultas extra por código de barras', async () => {
  const { consultas, sitios } = lotemax();
  const filas = await consultarTodos(sitios, ['lotemax'], { verificar: false });
  assert.equal(consultas.length, 2);                                       // una búsqueda por droguería, nada más
  assert.ok(filas.every(f => !f.ean || f.drogueria === 'Asoprofarma'));    // Suizo sigue sin código: todavía no se verificó
});

test('verificarFilas completa después: el resultado es el mismo que verificando en la misma búsqueda', async () => {
  const rapido = lotemax();
  const filasRapidas = await consultarTodos(rapido.sitios, ['lotemax'], { verificar: false });
  const dos = await verificarFilas(rapido.sitios, filasRapidas, ['lotemax']);
  const junto = await consultarTodos(lotemax().sitios, ['lotemax']);
  const clave = f => `${f.drogueria}|${f.nombre}|${f.ean ?? ''}|${f.stock}`;
  assert.deepEqual(dos.map(clave).sort(), junto.map(clave).sort());
  assert.ok(rapido.consultas.some(([s, q]) => s === 'suizo' && q === '7790000000011'));   // recién en el segundo paso se consultó por código
});

test('verificarFilas sin nada que verificar (una sola droguería o búsqueda por código) devuelve las filas tal cual', async () => {
  const { sitios } = lotemax();
  const filas = await consultarTodos([sitios[0]], ['lotemax'], { verificar: false });
  assert.deepEqual(await verificarFilas([sitios[0]], filas, ['lotemax']), filas);
  assert.deepEqual(await verificarFilas(sitios, filas, ['7790000000011']), filas);
});

test('verificarFilas con soloEans confirma únicamente los códigos pedidos (los de la página que se mira)', async () => {
  const consultas = [];
  const asopro = { id: 'asoprofarma', nombre: 'Asoprofarma', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async () => [] } };
  const suizo = { id: 'suizo', nombre: 'Suizo', url: 'u', user: 'u', pass: 'p', http: { login: async () => ({}), buscar: async (_s, q) => (consultas.push(q), [{ nombre: `PRODUCTO ${q.slice(-2)} X 30`, stock: 'Disponible' }]) } };
  const filas = ['11', '22', '33'].map(n => ({ drogueria: 'Asoprofarma', consulta: 'prod', nombre: `PRODUCTO ${n} COMP`, stock: 'Disponible', ean: `77900000000${n}` }));
  const r = await verificarFilas([suizo, asopro], filas, ['prod'], ['7790000000022', '  ', 'x']);
  assert.deepEqual(consultas, ['7790000000022']);                                                  // solo ese código, no los otros dos
  assert.equal(r.filter(f => f.drogueria === 'Suizo').length, 1);
  assert.equal(r.find(f => f.drogueria === 'Suizo').ean, '7790000000022');
  consultas.length = 0;
  await verificarFilas([suizo, asopro], filas, ['prod']);                                          // sin soloEans: todos, como antes
  assert.equal(consultas.length, 3);
});
