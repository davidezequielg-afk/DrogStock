import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// mensajes.js es un script del navegador (funciones globales): se carga en un contexto aparte para probarlo.
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../../public/js/mensajes.js', import.meta.url), 'utf8') + '\nthis.api = { textoDeAviso, htmlDeAviso };', ctx);
const { textoDeAviso, htmlDeAviso } = ctx.api;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const falla = { drogueria: 'Droguería del Sud', consulta: 'am', nombre: '-', stock: 'error: Credenciales de Del Sud inválidas' };
const json = x => JSON.parse(JSON.stringify(x));

test('una falla de la droguería: al mostrador se le dice qué hacer, sin el detalle técnico', () => {
  const a = json(textoDeAviso(falla, false));
  assert.equal(a.tipo, 'falla');
  assert.equal(a.texto, 'No se pudo consultar Droguería del Sud. Avisale al administrador.');
  assert.ok(!/credenciales|error/i.test(a.texto));
});

test('el administrador sí ve el detalle técnico (sin el prefijo «error:»)', () => {
  const a = json(textoDeAviso(falla, true));
  assert.equal(a.tipo, 'falla');
  assert.equal(a.texto, 'No se pudo consultar Droguería del Sud: Credenciales de Del Sud inválidas');
  // sin detalle (un «error» pelado) tampoco queda un texto raro
  assert.equal(json(textoDeAviso({ ...falla, stock: 'error' }, true)).texto, 'No se pudo consultar Droguería del Sud. Avisale al administrador.');
});

test('los avisos que no son fallas (por ejemplo «muestra solo los primeros 30») van tal cual y no se marcan como falla', () => {
  const a = json(textoDeAviso({ drogueria: 'Suizo', nombre: '-', stock: 'Muestra solo los primeros 30 resultados: escribí más letras para ver el resto.' }, false));
  assert.equal(a.tipo, 'info');
  assert.equal(a.texto, 'Suizo: Muestra solo los primeros 30 resultados: escribí más letras para ver el resto.');
});

test('el HTML de una falla es una línea chica con ícono dibujado (no un bloque) y el texto va escapado', () => {
  const h = htmlDeAviso({ ...falla, drogueria: 'Del <Sud>' }, false, esc);
  assert.match(h, /^<p class="nota falla"><svg class="ico"/);
  assert.match(h, /No se pudo consultar Del &lt;Sud&gt;\./);
  assert.ok(!h.includes('<Sud>'));
  assert.ok(!/class="msg/.test(h));
  assert.ok(!/<svg/.test(htmlDeAviso({ drogueria: 'Suizo', nombre: '-', stock: 'ok' }, false, esc)));   // los avisos comunes no llevan ícono de falla
});
