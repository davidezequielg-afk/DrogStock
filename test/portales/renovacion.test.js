import test from 'node:test';
import assert from 'node:assert/strict';
import { renovarToken, SesionInvalida } from '../../src/infraestructura/oidc/renovacion.js';

const cfg = { endpoint: 'https://id.example.com/connect/token', clientId: 'cli', refreshToken: 'viejo', scope: 'openid offline_access', userAgent: 'UA-Navegador/1.0' };

// Reemplaza fetch durante la prueba y registra lo que se envió.
async function conFetch(respuesta, prueba) {
  const original = globalThis.fetch; const llamadas = [];
  globalThis.fetch = async (url, opts) => { llamadas.push({ url, opts }); return respuesta; };
  try { await prueba(llamadas); } finally { globalThis.fetch = original; }
}
const json = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => cuerpo });

test('renovarToken: envía el User-Agent y los datos del grant, y devuelve el token de renovación NUEVO', async () => {
  await conFetch(json(200, { access_token: 'acc', refresh_token: 'nuevo', expires_in: 360 }), async llamadas => {
    const antes = Date.now();
    const r = await renovarToken(cfg);
    assert.equal(r.token, 'acc');
    assert.equal(r.refresh, 'nuevo');
    assert.ok(r.exp >= antes + 359_000 && r.exp <= Date.now() + 361_000);
    const { opts } = llamadas[0];
    assert.equal(opts.headers['User-Agent'], 'UA-Navegador/1.0');
    const cuerpo = new URLSearchParams(opts.body);
    assert.equal(cuerpo.get('grant_type'), 'refresh_token');
    assert.equal(cuerpo.get('refresh_token'), 'viejo');
    assert.equal(cuerpo.get('client_id'), 'cli');
    assert.equal(cuerpo.get('scope'), 'openid offline_access');
  });
});

test('renovarToken: envía client_secret solo si el portal lo usa (Del Sud)', async () => {
  await conFetch(json(200, { access_token: 'a', refresh_token: 'b', expires_in: 3600 }), async llamadas => {
    await renovarToken({ ...cfg, clientSecret: 'secreto-publico' });
    assert.equal(new URLSearchParams(llamadas[0].opts.body).get('client_secret'), 'secreto-publico');
    await renovarToken(cfg);
    assert.equal(new URLSearchParams(llamadas[1].opts.body).has('client_secret'), false);
  });
});

test('renovarToken: si el servidor no devuelve uno nuevo se conserva el actual', async () => {
  await conFetch(json(200, { access_token: 'acc', expires_in: 60 }), async () => {
    assert.equal((await renovarToken(cfg)).refresh, 'viejo');
  });
});

test('renovarToken: 400/401 (vencido, ya usado, otro navegador) = SesionInvalida', async () => {
  for (const status of [400, 401]) {
    await conFetch(json(status, { error: 'invalid_grant' }), async () => {
      await assert.rejects(() => renovarToken(cfg), e => e instanceof SesionInvalida && e.invalido === true && /invalid_grant/.test(e.message));
    });
  }
});

test('renovarToken: un fallo del servidor (500) NO es SesionInvalida', async () => {
  await conFetch(json(500, {}), async () => {
    await assert.rejects(() => renovarToken(cfg), e => !e.invalido && /500/.test(e.message));
  });
});
