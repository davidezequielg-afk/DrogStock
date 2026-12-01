import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { iniciarSeguimiento } from '../../src/aplicacion/seguimiento.js';
import { crearEventos } from '../../src/interfaces/web/eventos.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const pedido = (id, usuario) => ({ id, usuario, fecha: 'f', items: [{ drogueria: 'D1', nombre: 'AVENO', cantidad: 1, ean: '7793742005459', stock: 'Sin stock' }] });
const esperar = async (cond, ms = 2000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('tiempo agotado'); await new Promise(r => setTimeout(r, 10)); } };

test('faltantes: aparece stock, vuelve a faltar, y revisiones simultáneas no se pisan', async () => {
  const fl = crearFaltantes(memoria());
  fl.registrar(pedido(1, 'ana')); fl.registrar(pedido(2, 'beto'));
  let stock = 'Si', llamadas = 0;
  const consultar = async (_s, qs) => { llamadas++; await new Promise(r => setTimeout(r, 20)); return qs.map(q => ({ drogueria: 'D1', consulta: q, nombre: 'AVENO', stock, ean: '7793742005459' })); };
  const sitios = [{ id: 'd1', nombre: 'D1' }];
  const [a, b] = await Promise.all([fl.revisar({ sitios, consultar, por: 'sistema' }), fl.revisar({ sitios, consultar, por: 'enc' })]);
  assert.equal(a.disponibles.length + b.disponibles.length, 1);               // se avisa una sola vez
  assert.deepEqual((a.disponibles[0] ?? b.disponibles[0]).usuarios.sort(), ['ana', 'beto']); // a quienes lo pidieron
  assert.equal(fl.listar({ usuario: 'x', rol: 'admin' })[0].estado, 'disponible');
  stock = 'Sin stock';
  const c = await fl.revisar({ sitios, consultar, por: 'sistema' });
  assert.deepEqual(c.volvieronAFaltar, ['AVENO']);
  assert.equal(fl.listar({ usuario: 'x', rol: 'admin' })[0].estado, 'en_falta');
  assert.ok(llamadas >= 3);
});

test('seguimiento automático: revisa solo si hay faltantes, avisa y no se superpone', async () => {
  const fl = crearFaltantes(memoria());
  let avisos = 0, consultas = 0;
  const consultar = async (_s, qs) => { consultas++; return qs.map(q => ({ drogueria: 'D1', consulta: q, nombre: 'AVENO', stock: 'Si', ean: '7793742005459' })); };
  const job = iniciarSeguimiento({ faltantes: fl, sitios: () => [{ id: 'd1', nombre: 'D1' }], consultar, alCambiar: () => { avisos++; }, minutos: 0 });
  assert.equal(await job.ciclo(), null);                                       // sin faltantes: no consulta nada
  assert.equal(consultas, 0);
  assert.equal(job.estado().minutos, 0); assert.equal(job.estado().proximo, null); // desactivado: no programa nada
  fl.registrar(pedido(1, 'ana'));
  const [r1, r2] = await Promise.all([job.ciclo(), job.ciclo()]);              // dos a la vez: solo corre una
  assert.equal([r1, r2].filter(Boolean).length, 1);
  assert.equal(avisos, 1);
  assert.equal(consultas, 1);
  assert.ok(job.estado().ultimo);
});

test('seguimiento automático: una revisión colgada se abandona y la siguiente puede correr', async () => {
  const fl = crearFaltantes(memoria(), { limiteMs: 50 });
  fl.registrar(pedido(1, 'ana'));
  let colgar = true;
  const consultar = (_s, qs) => colgar ? new Promise(() => {}) : Promise.resolve(qs.map(q => ({ drogueria: 'D1', consulta: q, nombre: 'AVENO', stock: 'Si', ean: '7793742005459' })));
  const job = iniciarSeguimiento({ faltantes: fl, sitios: () => [{ id: 'd1', nombre: 'D1' }], consultar, minutos: 0 });
  const err = console.error; console.error = () => {};
  try { assert.equal(await job.ciclo(), null); } finally { console.error = err; }
  assert.equal(job.estado().enCurso, false);
  colgar = false;                                                               // el portal vuelve: la siguiente revisión anda
  assert.equal((await job.ciclo()).disponibles.length, 1);
});

test('seguimiento automático programado: usa los minutos configurados', () => {
  const job = iniciarSeguimiento({ faltantes: crearFaltantes(memoria()), sitios: () => [], consultar: async () => [], minutos: 10, reloj: () => 1000 });
  assert.equal(job.estado().proximo, 1000 + 60_000);
  job.detener();
});

// --- Avisos en vivo --------------------------------------------------------------------------------------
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

test('HTTP en vivo: cada pantalla recibe el aviso que le corresponde y solo ese', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  await usuarios.crear({ usuario: 'beto', clave: '2222' });
  const consultar = async (_s, qs) => qs.map(q => ({ drogueria: 'D1', consulta: q, nombre: 'AVENO', stock: 'Si', ean: '7793742005459' }));
  const ps = crearPedidos(memoria()), fl = crearFaltantes(memoria());
  const eventos = crearEventos({ vigente: u => usuarios.obtener(u) });
  const manejar = crearManejador({ usuarios, pedidos: ps, faltantes: fl, eventos, sesiones: crearSesiones(), limite: crearLimite(), sitios: () => [{ id: 'd1', nombre: 'D1' }], consultar });
  const srv = http.createServer(manejar);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const pedir = async (ruta, { cuerpo, cookie } = {}) => {
    const r = await fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], body: await r.json().catch(() => null) };
  };
  const login = async (u, c) => (await pedir('/api/login', { cuerpo: { usuario: u, clave: c } })).cookie;
  const oyentes = [];
  try {
    const [enc, ana, beto] = [await login('enc', '3333'), await login('ana', '1111'), await login('beto', '2222')];
    assert.equal((await fetch(`${base}/api/eventos`)).status, 401);             // sin sesión no se escucha
    const [oEnc, oAna, oBeto] = [await escuchar(base, enc), await escuchar(base, ana), await escuchar(base, beto)];
    oyentes.push(oEnc, oAna, oBeto);

    // Se crea un pedido (en la app se crea al importar un archivo) y se avisa a quien corresponde.
    const ped = ps.crear({ usuario: 'ana', items: [{ drogueria: 'D1', nombre: 'AVENO', cantidad: 1, ean: '7793742005459', stock: 'No' }] }, ['D1']);
    fl.registrar(ped);
    eventos.publicar({ tipo: 'pedidos', aviso: `Nuevo pedido #${ped.id} de ${ped.usuario}` });
    eventos.publicar({ tipo: 'faltantes' });
    await esperar(() => oEnc.recibidos.some(e => e.tipo === 'pedidos') && oAna.recibidos.length >= 2);
    assert.match(oEnc.recibidos.find(e => e.tipo === 'pedidos').aviso, /Nuevo pedido #1 de ana/); // el encargado se entera
    assert.equal(oAna.recibidos.find(e => e.tipo === 'pedidos').aviso, undefined);                // ana no recibe el aviso del encargado
    assert.equal(oBeto.recibidos.some(e => e.aviso), false);

    await pedir('/api/faltantes/revisar', { cookie: enc, cuerpo: {} });          // aparece stock
    await esperar(() => oAna.recibidos.some(e => e.aviso?.includes('Hay stock')));
    assert.match(oAna.recibidos.find(e => e.aviso?.includes('Hay stock')).aviso, /AVENO \(D1\)/);   // quien lo pidió, enterado
    assert.ok(oEnc.recibidos.some(e => e.aviso?.includes('Hay stock')));                              // y el encargado
    await new Promise(r => setTimeout(r, 100));
    assert.equal(oBeto.recibidos.some(e => e.aviso), false);                      // beto no pidió nada: sin aviso

    // Un usuario desactivado deja de recibir
    const admin = await usuarios.crear({ usuario: 'jefe', clave: '9999', rol: 'admin' });
    usuarios.setActivo('beto', false);
    const antes = oBeto.recibidos.length;
    await pedir('/api/faltantes/1/nota', { cookie: enc, cuerpo: { texto: 'x' } });
    await new Promise(r => setTimeout(r, 150));
    assert.equal(oBeto.recibidos.length, antes);
    assert.ok(admin);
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
