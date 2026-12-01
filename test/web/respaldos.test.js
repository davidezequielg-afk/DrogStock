import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hacerRespaldo } from '../../src/infraestructura/almacen/respaldos.js';

test('respaldo diario: copia los datos importantes, no las sesiones, pisa el del mismo día y conserva solo los últimos días', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'respaldo-'));
  try {
    fs.writeFileSync(path.join(dir, 'usuarios.json'), '{"u":1}');
    fs.writeFileSync(path.join(dir, 'lista-faltas.json'), '{"items":[]}');
    fs.writeFileSync(path.join(dir, 'asoprofarma.json'), '{"refresh":"SECRETO"}');          // sesión de una droguería: NO se copia
    assert.equal(hacerRespaldo({ dirDatos: dir, ahora: new Date('2026-12-01T10:00:00Z') }), 2);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'respaldos', '2026-12-01')).sort(), ['lista-faltas.json', 'usuarios.json']);
    fs.writeFileSync(path.join(dir, 'usuarios.json'), '{"u":2}');
    hacerRespaldo({ dirDatos: dir, ahora: new Date('2026-12-01T20:00:00Z') });                 // mismo día: queda el más nuevo
    assert.equal(fs.readFileSync(path.join(dir, 'respaldos', '2026-12-01', 'usuarios.json'), 'utf8'), '{"u":2}');
    for (let d = 2; d <= 10; d++) hacerRespaldo({ dirDatos: dir, conservar: 7, ahora: new Date(`2026-12-${String(d).padStart(2, '0')}T10:00:00Z`) });
    const dias = fs.readdirSync(path.join(dir, 'respaldos')).sort();
    assert.equal(dias.length, 7);
    assert.equal(dias[0], '2026-12-04'); assert.equal(dias.at(-1), '2026-12-10');
    assert.equal(hacerRespaldo({ dirDatos: path.join(dir, 'no-existe'), ahora: new Date() }), 0);     // sin datos: no falla
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
