import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Los scripts de index.html comparten el mismo ámbito global: si dos declaran el mismo nombre (const, let, function, class),
// el navegador rechaza el segundo script ENTERO («Identifier ... has already been declared») y esa pantalla queda rota.
const raiz = new URL('../../public/', import.meta.url);
const scripts = [...fs.readFileSync(new URL('index.html', raiz), 'utf8').matchAll(/<script src="(\/js\/[^"]+)"/g)].map(m => m[1]);

test('index.html carga sus scripts de /js/', () => {
  assert.ok(scripts.length >= 8);
  for (const s of scripts) assert.ok(fs.existsSync(new URL(s.slice(1), raiz)), `falta ${s}`);
});

test('ningún nombre global se declara en dos scripts de index.html', () => {
  const vistos = new Map();   // nombre → archivo
  const repetidos = [];
  for (const s of scripts) {
    const texto = fs.readFileSync(new URL(s.slice(1), raiz), 'utf8');
    // declaraciones de nivel superior: empiezan en la primera columna
    for (const m of texto.matchAll(/^(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (vistos.has(m[1]) && vistos.get(m[1]) !== s) repetidos.push(`${m[1]} (${vistos.get(m[1])} y ${s})`);
      vistos.set(m[1], vistos.get(m[1]) ?? s);
    }
  }
  assert.deepEqual(repetidos, []);
});
