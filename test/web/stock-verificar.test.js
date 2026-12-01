import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('HTTP: /api/stock responde sin verificar y /api/stock/verificar completa con las filas ya mostradas', async () => {
  const llamadas = [];
  const srv = http.createServer(crearManejador({
    usuarios: crearUsuarios(memoria()),
    sitios: () => [{ id: 'suizo', nombre: 'Suizo' }, { id: 'asoprofarma', nombre: 'Asoprofarma' }],
    consultar: async (ss, qs, op) => { llamadas.push(['consultar', op.verificar]); return [{ drogueria: 'Suizo', consulta: qs[0], nombre: 'X 5 ML', stock: 'Disponible' }]; },
    verificarProductos: async (ss, filas, qs) => { llamadas.push(['verificar', filas.length, qs[0]]); return [...filas, { drogueria: 'Asoprofarma', consulta: qs[0], nombre: 'X 5 ML', stock: 'Disponible', ean: '7790000000011' }]; },
  }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, cuerpo) => { const r = await fetch(base + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }); return { status: r.status, body: await r.json() }; };
  try {
    const rapido = await pedir('/api/stock', { productos: ['x'], sitios: ['suizo', 'asoprofarma'] });
    assert.equal(rapido.status, 200);
    assert.deepEqual(llamadas[0], ['consultar', false]);                       // la búsqueda no espera la verificación
    const completa = await pedir('/api/stock/verificar', { productos: ['x'], sitios: ['suizo', 'asoprofarma'], filas: rapido.body.filas });
    assert.equal(completa.status, 200);
    assert.equal(completa.body.filas.length, 2);
    assert.deepEqual(llamadas[1], ['verificar', 1, 'x']);
    assert.equal((await pedir('/api/stock/verificar', { productos: [], sitios: ['suizo'], filas: [] })).status, 400);
    assert.equal((await pedir('/api/stock/verificar', { productos: ['x'], sitios: ['suizo'], filas: 'no' })).status, 400);
    // filas mal formadas que manda el navegador se descartan
    await pedir('/api/stock/verificar', { productos: ['x'], sitios: ['suizo'], filas: [null, 5, { consulta: 'x' }, rapido.body.filas[0]] });
    assert.deepEqual(llamadas[2], ['verificar', 1, 'x']);
  } finally { srv.close(); }
});
