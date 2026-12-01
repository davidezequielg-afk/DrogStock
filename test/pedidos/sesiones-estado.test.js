import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearHistorialSesiones } from '../../src/aplicacion/historial-sesiones.js';
import { configurarSesiones, estadoSesiones, verificarSesion } from '../../src/aplicacion/sesiones.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };

test('historial de sesiones: anota cuánto duró cada una y resume por droguería', () => {
  let ahora = new Date('2026-12-01T10:00:00Z');
  const h = crearHistorialSesiones(memoria(), { reloj: () => ahora });
  h.abrir('asopro');
  ahora = new Date('2026-12-01T10:30:00Z'); h.abrir('asopro');           // abrir de nuevo no pisa el inicio
  assert.equal(h.desde('asopro'), '2026-12-01T10:00:00.000Z');
  ahora = new Date('2026-12-01T13:10:00Z');
  assert.equal(h.cerrar('asopro', 'Asoprofarma', 'sin sesión: venció').minutos, 190);
  assert.equal(h.cerrar('asopro', 'Asoprofarma'), null);                  // ya estaba cerrada
  h.abrir('asopro'); ahora = new Date('2026-12-01T14:10:00Z'); h.cerrar('asopro', 'Asoprofarma');
  const r = h.resumen().find(x => x.id === 'asopro');
  assert.deepEqual([r.sesiones, r.promedioMin, r.mayorMin, r.ultimasMin, r.activaDesde], [2, 125, 190, [190, 60], null]);
});

test('estado de sesiones: activa → sin sesión, con su duración en el historial, y solo las de login manual', async () => {
  const hist = crearHistorialSesiones(memoria());
  const avisos = [];
  configurarSesiones({ historial: hist, alCambiar: id => avisos.push(id) });
  let falla = false;
  const manual = { id: 'asx', nombre: 'Asox', manual: true, http: { login: async () => { if (falla) throw new Error('Sesión de Asox no iniciada'); return { token: 't' }; } } };
  const api = { id: 'dsx', nombre: 'Api', manual: true, soloCodigos: true, http: { login: async () => ({}) } };
  assert.deepEqual(estadoSesiones([manual, api]).map(s => [s.id, s.estado]), [['asx', 'desconocido']]);
  assert.deepEqual(await verificarSesion(manual), { ok: true });
  assert.equal(estadoSesiones([manual, api])[0].estado, 'activa');
  assert.ok(hist.desde('asx'));
  falla = true;
  const r = await verificarSesion(manual);
  assert.equal(r.ok, false);
  assert.equal(estadoSesiones([manual])[0].estado, 'sin_sesion');
  assert.equal(hist.resumen().find(x => x.id === 'asx').sesiones, 1);
  assert.deepEqual(avisos, ['asx', 'asx']);
  configurarSesiones({});
});

test('HTTP sesiones: el estado es público; iniciar, verificar y el historial son solo del admin', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'jefe', clave: '1234', rol: 'admin' });
  await usuarios.crear({ usuario: 'enc', clave: '1234', rol: 'encargado' });
  const abiertos = [];
  const sitios = () => [{ id: 'aso', nombre: 'Aso', url: 'https://x', manual: true }, { id: 'dds', nombre: 'DDS', url: 'https://y', manual: true, soloCodigos: true }, { id: 'sui', nombre: 'Sui' }];
  const srv = http.createServer(crearManejador({ usuarios, sitios, abrirLogin: async s => { abiertos.push(s.id); return { yaAbierta: false }; }, verificar: async s => ({ ok: true, id: s.id }) }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const entrar = async u => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u, clave: '1234' }) })).headers.get('set-cookie').split(';')[0];
  const llamar = async (ruta, cookie, post) => { const r = await fetch(base + ruta, { method: post ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) }, body: post ? '{}' : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const [jefe, enc] = [await entrar('jefe'), await entrar('enc')];
    const publico = await llamar('/api/sesiones');
    assert.equal(publico.status, 200);
    assert.deepEqual(publico.body.map(s => s.id), ['aso']);                          // solo las de login manual (no la API ni Suizo)
    assert.equal((await llamar('/api/sesiones/aso/iniciar', enc, true)).status, 403);
    assert.equal((await llamar('/api/sesiones/historial', enc)).status, 403);
    assert.equal((await llamar('/api/sesiones/aso/iniciar', undefined, true)).status, 401);
    assert.equal((await llamar('/api/sesiones/aso/iniciar', jefe, true)).status, 200);
    assert.deepEqual(abiertos, ['aso']);
    assert.equal((await llamar('/api/sesiones/dds/iniciar', jefe, true)).status, 404);   // la API de Del Sud no usa ventana
    assert.deepEqual((await llamar('/api/sesiones/aso/verificar', jefe, true)).body, { ok: true, id: 'aso' });
    assert.equal((await llamar('/api/sesiones/historial', jefe)).status, 200);
  } finally { srv.close(); srv.closeAllConnections(); }
});

// --- Abrir el inicio de sesión en la sesión del usuario (el servidor instalado corre como servicio, sin pantalla) ---
test('sesión interactiva: solo en Windows y cuando el servidor es un servicio; el script crea la tarea para el grupo Usuarios y la ejecuta', async () => {
  const { abrirEnSesionDelUsuario, scriptTarea, sesionInteractiva, nombreDeTarea } = await import('../../src/infraestructura/navegador/sesion-interactiva.js');
  const sitio = { id: 'asoprofarma', nombre: 'Asoprofarma' };
  const llamadas = [];
  const ejecutar = async (cmd, args) => { llamadas.push([cmd, args]); return 0; };
  assert.equal(await abrirEnSesionDelUsuario(sitio, { plataforma: 'linux', env: {}, ejecutar }), null);                       // no es Windows
  assert.equal(await abrirEnSesionDelUsuario(sitio, { plataforma: 'win32', env: { SESSIONNAME: 'Console' }, ejecutar }), null); // ya hay pantalla: se abre directo
  assert.equal(sesionInteractiva({ SESSIONNAME: 'RDP-Tcp#3' }), true); assert.equal(sesionInteractiva({ SESSIONNAME: 'Services' }), false); assert.equal(sesionInteractiva({}), false);
  assert.equal(llamadas.length, 0);
  // como servicio (sin SESSIONNAME): crea la tarea, la ejecuta y espera la ventana
  const r = await abrirEnSesionDelUsuario(sitio, { plataforma: 'win32', env: {}, ejecutar, esperar: async () => true });
  assert.deepEqual({ ...r }, { yaAbierta: false, via: 'tarea', abierta: true });
  assert.equal(llamadas[0][0], 'powershell.exe');
  const ps = Buffer.from(llamadas[0][1].at(-1), 'base64').toString('utf16le');
  assert.match(ps, /Register-ScheduledTask -TaskName 'Stock Droguerias - Login asoprofarma'/);
  assert.match(ps, /-GroupId 'BUILTIN\\Users'/);
  assert.match(ps, /abrir-asoprofarma\.bat/);
  assert.match(ps, /Start-ScheduledTask/);
  // si PowerShell falla, se devuelve null y el llamador abre la ventana directo
  assert.equal(await abrirEnSesionDelUsuario(sitio, { plataforma: 'win32', env: {}, ejecutar: async () => 1 }), null);
  // el nombre con comilla simple no rompe el script
  assert.match(scriptTarea({ nombre: "a'b", bat: "C:\\x y\\o'brien.bat" }), /'a''b'.*|o''brien/s);
  assert.equal(nombreDeTarea(sitio), 'Stock Droguerias - Login asoprofarma');
});
