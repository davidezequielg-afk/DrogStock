// CAPA INFRAESTRUCTURA: guarda en disco los datos de sesión que sobreviven a un reinicio del servidor
// (token de renovación, User-Agent, etc.), en la carpeta datos/ (ignorada por git). Es información tan sensible
// como una contraseña: no se comparte ni se sube.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../../config/entorno.js';

const dir = () => path.join(RAIZ, 'datos');
const archivo = id => path.join(dir(), `${id.replace(/[^a-z0-9_-]/gi, '')}.json`);

export function leerGuardada(id) {
  try { return JSON.parse(fs.readFileSync(archivo(id), 'utf8')); } catch { return null; }
}

// Escritura atómica: si el proceso se corta a mitad, queda el archivo anterior intacto.
export function guardar(id, datos) {
  fs.mkdirSync(dir(), { recursive: true });
  const destino = archivo(id);
  const tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...datos, guardado: new Date().toISOString() }), { mode: 0o600 });
  fs.renameSync(tmp, destino);
}

export function borrar(id) {
  try { fs.unlinkSync(archivo(id)); } catch { /* no existía */ }
}
