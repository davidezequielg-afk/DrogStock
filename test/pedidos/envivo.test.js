import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearEventos } from '../../src/interfaces/web/eventos.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const esperar = async (cond, ms = 2000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('tiempo agotado'); await new Promise(r => setTimeout(r, 10)); } };

async function escuchar(base, cookie) {
  const ctl = new AbortController(); const recibidos = [];
  const r = await fetch(`${base}/api/eventos`, { headers: { Cookie: cookie }, signal: ctl.signal });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/event-stream/);
  (async () => {
    const lector = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    try { for (;;) { const { done, value } = await lector.read(); if (done) break; buf += dec.decode(value);
      let i; while ((i = buf.indexOf('\n\n')) >= 0) { const bloque = buf.slice(0, i); buf = buf.slice(i + 2); const l = bloque.split('\n').find(x => x.startsWith('data: ')); if (l) recibidos.push(JSON.parse(l.slice(6))); } } } catch { /* cerrado */ }
  })();
  return { recibidos, cerrar: () => ctl.abort() };
}

test('HTTP en vivo: solo escucha quien inició sesión, todos reciben los avisos y un usuario desactivado deja de recibir', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '1111', rol: 'admin' });
  await usuarios.crear({ usuario: 'beto', clave: '2222' });
  const eventos = crearEventos({ vigente: u => usuarios.obtener(u) });
  const srv = http.createServer(crearManejador({ usuarios, eventos, sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [] }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const login = async (u, c) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: c }) })).headers.get('set-cookie').split(';')[0];
  const oyentes = [];
  try {
    const [jefe, beto] = [await login('jefe', '1111'), await login('beto', '2222')];
    assert.equal((await fetch(`${base}/api/eventos`)).status, 401);             // sin sesión no se escucha
    const [oJefe, oBeto] = [await escuchar(base, jefe), await escuchar(base, beto)];
    oyentes.push(oJefe, oBeto);
    eventos.publicar({ tipo: 'sesiones', aviso: 'Asoprofarma: sesión iniciada' });
    await esperar(() => oJefe.recibidos.length >= 1 && oBeto.recibidos.length >= 1);
    assert.equal(oJefe.recibidos[0].tipo, 'sesiones');
    assert.equal(oBeto.recibidos[0].aviso, 'Asoprofarma: sesión iniciada');       // el aviso le llega a todos los conectados

    usuarios.setActivo('beto', false);                                            // un usuario desactivado deja de recibir
    const antes = oBeto.recibidos.length;
    eventos.publicar({ tipo: 'productos' });
    await new Promise(r => setTimeout(r, 150));
    assert.equal(oBeto.recibidos.length, antes);
    assert.ok(oJefe.recibidos.some(e => e.tipo === 'productos'));
  } finally { oyentes.forEach(o => o.cerrar()); srv.closeAllConnections?.(); srv.close(); }
});

test('eventos: sin vigente un usuario eliminado se desconecta', () => {
  let cerrado = false; const escrituras = [];
  const res = { writeHead() {}, write: t => escrituras.push(t), end: () => { cerrado = true; }, on() {} };
  const ev = crearEventos({ vigente: () => null, pingMs: 1e9 });
  ev.suscribir(res, 'fantasma');
  ev.publicar({ tipo: 'pedidos', aviso: 'secreto' });
  assert.equal(cerrado, true);
  assert.ok(!escrituras.join('').includes('secreto'));
});
