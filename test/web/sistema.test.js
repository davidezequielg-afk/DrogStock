import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

async function levantar(sistema) {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '1234', rol: 'admin' });
  await usuarios.crear({ usuario: 'enc', clave: '1234', rol: 'encargado' });
  const srv = http.createServer(crearManejador({ usuarios, sistema, sitios: () => [] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async usuario => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const post = async (ruta, cookie) => fetch(base + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) }, body: '{}' });
  return { srv, post, entrar };
}
const esperar = async cond => { for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 20)); };

test('apagar y reiniciar: solo el admin, y se ejecuta después de responder', async () => {
  const hechos = [];
  const { srv, post, entrar } = await levantar({ apagar: () => hechos.push('apagar'), reiniciar: () => hechos.push('reiniciar') });
  try {
    assert.equal((await post('/api/sistema/apagar')).status, 401);              // sin sesión
    assert.equal((await post('/api/sistema/apagar', await entrar('enc'))).status, 403); // encargado: no
    assert.deepEqual(hechos, []);
    const admin = await entrar('jefe');
    assert.equal((await post('/api/sistema/reiniciar', admin)).status, 200);
    await esperar(() => hechos.length === 1);
    assert.equal((await post('/api/sistema/apagar', admin)).status, 200);
    await esperar(() => hechos.length === 2);
    assert.deepEqual(hechos, ['reiniciar', 'apagar']);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('sin soporte de proceso (modo de pruebas) responde un error claro', async () => {
  const { srv, post, entrar } = await levantar(null);
  try { assert.equal((await post('/api/sistema/apagar', await entrar('jefe'))).status, 400); }
  finally { srv.close(); srv.closeAllConnections(); }
});

test('eliminar un pedido: solo el admin (el encargado no puede)', async () => {
  const { crearPedidos } = await import('../../src/aplicacion/pedidos.js');
  const pedidos = crearPedidos(memoria());
  pedidos.crear({ usuario: 'enc', items: [{ drogueria: 'Suizo', nombre: 'X', cantidad: 1 }] }, ['Suizo']);
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '1234', rol: 'admin' });
  await usuarios.crear({ usuario: 'enc', clave: '1234', rol: 'encargado' });
  const srv = http.createServer(crearManejador({ usuarios, pedidos, sitios: () => [] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const borrar = async c => fetch(base + '/api/pedidos/1/eliminar', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: c }, body: '{}' });
  try {
    assert.equal((await borrar(await entrar('enc'))).status, 403);
    assert.ok(pedidos.obtener(1));
    assert.equal((await borrar(await entrar('jefe'))).status, 200);
    assert.equal(pedidos.obtener(1), null);
    assert.equal((await borrar(await entrar('jefe'))).status, 400);
  } finally { srv.close(); srv.closeAllConnections(); }
});
