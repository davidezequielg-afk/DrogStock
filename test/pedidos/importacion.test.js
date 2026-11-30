import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { leerArchivo, decodificar } from '../../src/dominio/importacion.js';
import { generarArchivo } from '../../src/dominio/exportacion.js';
import { crearUsuarios } from '../../src/aplicacion/usuarios.js';
import { crearPedidos } from '../../src/aplicacion/pedidos.js';
import { crearFaltantes } from '../../src/aplicacion/faltantes.js';
import { crearSesiones, crearLimite } from '../../src/interfaces/web/auth.js';
import { crearManejador } from '../../src/interfaces/web/rutas.js';

const memoria = () => { let d = null; return { leer: () => d && JSON.parse(JSON.stringify(d)), guardar: x => { d = JSON.parse(JSON.stringify(x)); } }; };
const L = (...ls) => Buffer.from(ls.join('\r\n') + '\r\n', 'latin1');

// Líneas tomadas de los archivos de ejemplo de cada droguería.
const DELSUD = ['7791600659479  3CARO CUORE  LATA (EDT60 +DEO12', '7791969003630 12NIVEA CREME LATA X 150        '];
const SUIZO = ['7796285286644ADERMICINA crx30 g            001', '7793640002093ACTRON PED 4% susp.oral x100 m006'];

test('importar: lee los tres formatos (la cantidad y el nombre en su columna)', () => {
  assert.deepEqual(leerArchivo('delsud', L(...DELSUD)).items, [
    { ean: '7791600659479', cantidad: 3, nombre: 'CARO CUORE  LATA (EDT60 +DEO12' },
    { ean: '7791969003630', cantidad: 12, nombre: 'NIVEA CREME LATA X 150' },
  ]);
  assert.deepEqual(leerArchivo('asoprofarma', L(...DELSUD)).items.map(i => i.cantidad), [3, 12]);
  assert.deepEqual(leerArchivo('suizo', L(...SUIZO)).items, [
    { ean: '7796285286644', cantidad: 1, nombre: 'ADERMICINA crx30 g' },
    { ean: '7793640002093', cantidad: 6, nombre: 'ACTRON PED 4% susp.oral x100 m' },
  ]);
});

test('importar: tolera saltos LF, líneas en blanco y espacios finales recortados', () => {
  const r = leerArchivo('delsud', Buffer.from(`${DELSUD[0].trimEnd()}\n\n${DELSUD[1].trimEnd()}\n\n\n`, 'latin1'));
  assert.equal(r.items.length, 2); assert.equal(r.errores.length, 0);
});

test('importar: informa las líneas inválidas y no las carga', () => {
  const r = leerArchivo('delsud', L(DELSUD[0], 'ABC0000000000  1SIN CODIGO', '7791969003630  0CANTIDAD CERO', DELSUD[1]));
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.errores.map(e => e.linea), [2, 3]);
  assert.match(r.errores[0].motivo, /código de barras/);
  assert.match(r.errores[1].motivo, /cantidad/);
});

test('importar: avisa si se eligió la droguería equivocada o el archivo está vacío', () => {
  assert.throws(() => leerArchivo('suizo', L(...DELSUD)), /no tiene el formato de esta droguería/);
  assert.throws(() => leerArchivo('delsud', L(...SUIZO)), /no tiene el formato/);
  assert.throws(() => leerArchivo('delsud', Buffer.from('\r\n\r\n')), /vacío/);
  assert.throws(() => leerArchivo('otra', L(...DELSUD)), /no tiene formato/);
});

test('importar: interpreta las tildes de cada codificación', () => {
  // Suizo / Del Sud: cp850 (á = 0xA0, í = 0xA1, ó = 0xA2, Ó = 0xE0, 0xFF = espacio duro)
  assert.equal(decodificar(Buffer.from([0x63, 0xa0, 0x70, 0x73, 0xa1, 0xa2, 0xe0, 0xff, 0x58]), 'suizo'), 'cápsíóÓ X');
  // Asoprofarma mezcla cp850 (Ñ = 0xA5) y Windows (Ñ = 0xD1)
  assert.equal(decodificar(Buffer.from([0x50, 0xa5, 0x41, 0x20, 0x53, 0xd1, 0x4f]), 'asoprofarma'), 'PÑA SÑO');
  assert.equal(decodificar(Buffer.from('BAÑO', 'utf8'), 'delsud'), 'BAÑO');                // UTF-8 válido también sirve
  assert.equal(decodificar(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ABC')]), 'suizo'), 'ABC'); // sin BOM
});

test('importar y exportar son inversos: lo exportado se vuelve a leer igual', () => {
  const items = [{ ean: '7791234567890', nombre: 'ASPIRINA X 10', cantidad: 2 }, { ean: '0000078921733', nombre: 'DOVE ROLLON', cantidad: 120 }];
  for (const f of ['suizo', 'delsud', 'asoprofarma']) {
    const r = leerArchivo(f, Buffer.from(generarArchivo(f, items).texto, 'latin1'));
    assert.deepEqual(r.items, items, f);
  }
});

test('HTTP: importar con vista previa y confirmación, solo para encargados y admins', async () => {
  const usuarios = crearUsuarios(memoria());
  await usuarios.crear({ usuario: 'enc', clave: '3333', rol: 'encargado' });
  await usuarios.crear({ usuario: 'ana', clave: '1111' });
  const pedidos = crearPedidos(memoria());
  const manejar = crearManejador({ usuarios, pedidos, faltantes: crearFaltantes(memoria()), sesiones: crearSesiones(), limite: crearLimite(),
    sitios: () => [{ id: 'delsud', nombre: 'Droguería del Sud' }, { id: 'suizo', nombre: 'Suizo' }] });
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
    const archivo = L(...DELSUD, 'ABC0000000000  1MALA').toString('base64');
    assert.equal((await pedir('/api/importar', { cookie: ana, cuerpo: { drogueria: 'delsud', archivo } })).status, 403);   // un usuario común no importa
    assert.equal((await pedir('/api/importar', { cuerpo: { drogueria: 'delsud', archivo } })).status, 401);

    const vista = await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'delsud', archivo, nombre: 'delsud.TXT' } });
    assert.equal(vista.status, 200);
    assert.equal(vista.body.total, 2); assert.equal(vista.body.totalErrores, 1);
    assert.equal(pedidos.listar({ usuario: 'x', rol: 'admin' }).length, 0);        // la vista previa no crea nada

    assert.equal((await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'otra', archivo } })).status, 400);
    assert.equal((await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'delsud' } })).status, 400);
    assert.match((await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'suizo', archivo } })).body.error, /formato/);   // droguería equivocada

    const ok = await pedir('/api/importar', { cookie: enc, cuerpo: { drogueria: 'delsud', archivo, nombre: 'delsud.TXT', confirmar: true } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.pedido.usuario, 'enc');                                    // queda a nombre de quien importó
    assert.equal(ok.body.pedido.items[0].drogueria, 'Droguería del Sud');
    assert.equal(ok.body.pedido.items[0].ean, '7791600659479');                     // y con el código de barras: ya se puede exportar
    assert.match(ok.body.pedido.nota, /delsud\.TXT/);
    const exp = await fetch(`${base}/api/exportar?drogueria=delsud`, { headers: { Cookie: enc } });
    assert.equal(exp.status, 200);
    assert.equal((await exp.text()).split('\r\n').filter(Boolean).length, 2);
  } finally { srv.close(); }
});

test('pedido: productos distintos con el mismo nombre recortado no se juntan (se distinguen por código de barras)', async () => {
  const { normalizarItems } = await import('../../src/dominio/pedido.js');
  const r = normalizarItems([
    { drogueria: 'D', nombre: 'ISSUE SH COLOR EXPRESS 5 MIN', cantidad: 6, ean: '7793008020431' },
    { drogueria: 'D', nombre: 'ISSUE SH COLOR EXPRESS 5 MIN', cantidad: 6, ean: '7793008017929' },
    { drogueria: 'D', nombre: 'ISSUE SH COLOR EXPRESS 5 MIN', cantidad: 1, ean: '7793008017929' },   // mismo código: se suma
    { drogueria: 'D', nombre: 'SIN CODIGO', cantidad: 1 }, { drogueria: 'D', nombre: 'SIN CODIGO', cantidad: 2 },
  ]);
  assert.deepEqual(r.map(i => [i.ean, i.cantidad]), [['7793008020431', 6], ['7793008017929', 7], [undefined, 3]]);
});
