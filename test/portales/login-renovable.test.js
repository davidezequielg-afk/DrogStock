import test from 'node:test';
import assert from 'node:assert/strict';
import { crearLoginRenovable } from '../../src/infraestructura/oidc/login-renovable.js';
import { SesionInvalida } from '../../src/infraestructura/oidc/renovacion.js';
import { leerGuardada, guardar, borrar } from '../../src/infraestructura/almacen/sesiones-guardadas.js';

const sitio = { id: 'prueba-login', nombre: 'Prueba' };
const ID = 'prueba-login-renovable';
const limpiar = () => borrar(ID);

test('con sesión guardada válida: renueva por HTTP, guarda el token NUEVO y no abre ventana', async () => {
  limpiar(); guardar(ID, { refresh: 'r1', ua: 'UA' });
  let ventana = 0; const usados = [];
  const login = crearLoginRenovable({
    id: ID,
    loginConVentana: async () => { ventana++; return { token: 'x', exp: 1, refresh: 'zz' }; },
    renovar: async g => { usados.push(g.refresh); return { token: 'acceso-2', refresh: 'r2', exp: 123 }; },
  });
  assert.deepEqual(await login(sitio), { token: 'acceso-2', exp: 123 });
  assert.equal(ventana, 0);
  assert.equal(leerGuardada(ID).refresh, 'r2');
  assert.equal(leerGuardada(ID).ua, 'UA'); // lo demás se conserva
  // la segunda renovación usa el token nuevo (la cadena avanza)
  await login(sitio);
  assert.deepEqual(usados, ['r1', 'r2']);
  limpiar();
});

test('si la sesión guardada ya no sirve: se descarta, se usa la ventana y se guarda la nueva', async () => {
  limpiar(); guardar(ID, { refresh: 'viejo' });
  const login = crearLoginRenovable({
    id: ID,
    loginConVentana: async () => ({ token: 'acc-ventana', exp: 5, refresh: 'nuevo', ua: 'UA2', scope: 's' }),
    renovar: async () => { throw new SesionInvalida('invalid_grant'); },
  });
  assert.deepEqual(await login(sitio), { token: 'acc-ventana', exp: 5 });
  assert.deepEqual({ refresh: leerGuardada(ID).refresh, ua: leerGuardada(ID).ua }, { refresh: 'nuevo', ua: 'UA2' });
  limpiar();
});

test('sin nada guardado: usa la ventana directamente', async () => {
  limpiar();
  let renovaciones = 0;
  const login = crearLoginRenovable({
    id: ID,
    loginConVentana: async () => ({ token: 'acc', exp: 9, refresh: 'r' }),
    renovar: async () => { renovaciones++; },
  });
  assert.deepEqual(await login(sitio), { token: 'acc', exp: 9 });
  assert.equal(renovaciones, 0);
  limpiar();
});

test('un error que NO es de sesión inválida (p. ej. el servidor caído) no descarta lo guardado', async () => {
  limpiar(); guardar(ID, { refresh: 'sigue' });
  const login = crearLoginRenovable({
    id: ID,
    loginConVentana: async () => { throw new Error('no debería abrir la ventana'); },
    renovar: async () => { throw new Error('HTTP 503'); },
  });
  await assert.rejects(() => login(sitio), /503/);
  assert.equal(leerGuardada(ID).refresh, 'sigue');
  limpiar();
});

test('llamadas simultáneas comparten un solo inicio (no se anulan entre sí)', async () => {
  limpiar(); guardar(ID, { refresh: 'r' });
  let n = 0;
  const login = crearLoginRenovable({
    id: ID,
    loginConVentana: async () => { throw new Error('no'); },
    renovar: async () => { n++; await new Promise(r => setTimeout(r, 30)); return { token: 'a', refresh: 'r2', exp: 1 }; },
  });
  await Promise.all([login(sitio), login(sitio), login(sitio)]);
  assert.equal(n, 1);
  limpiar();
});
