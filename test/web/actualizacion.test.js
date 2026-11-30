import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crearVigilanteDeCodigo } from '../../src/interfaces/web/actualizacion.js';

test('vigilante: avisa cuando se reemplazan archivos .js después de arrancar el servidor', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vig-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  const a = path.join(dir, 'a.js'); const b = path.join(dir, 'sub', 'b.js');
  fs.writeFileSync(a, '1'); fs.writeFileSync(b, '2');
  const viejo = new Date(Date.now() - 60_000); fs.utimesSync(a, viejo, viejo); fs.utimesSync(b, viejo, viejo);
  let t = 0;
  const v = crearVigilanteDeCodigo(dir, { reloj: () => t, cadaMs: 10 });
  assert.equal(v.hayCambios(), false);                         // recién arrancado: nada nuevo
  fs.writeFileSync(path.join(dir, 'texto.txt'), 'no es codigo'); t += 100;
  assert.equal(v.hayCambios(), false);                         // un archivo que no es .js no cuenta
  fs.writeFileSync(b, '3'); t += 100;                          // se reemplaza un archivo del programa (en una subcarpeta)
  assert.equal(v.hayCambios(), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
