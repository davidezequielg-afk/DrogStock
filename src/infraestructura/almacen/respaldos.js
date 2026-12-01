// CAPA INFRAESTRUCTURA: copia de seguridad diaria de los datos importantes (usuarios, permisos, lista de faltas y productos).
// Se guarda en datos/respaldos/AAAA-MM-DD/ y se conservan los últimos días. NO se copian las sesiones de las droguerías (tokens).
import fs from 'node:fs';
import path from 'node:path';

export const ARCHIVOS_A_RESPALDAR = ['usuarios', 'permisos', 'lista-faltas', 'productos', 'historial-sesiones'];

const dia = (fecha) => fecha.toISOString().slice(0, 10);

// Copia los archivos que existan a la carpeta del día y borra los días más viejos. Devuelve cuántos archivos copió.
export function hacerRespaldo({ dirDatos, archivos = ARCHIVOS_A_RESPALDAR, conservar = 7, ahora = new Date() }) {
  const destino = path.join(dirDatos, 'respaldos', dia(ahora));
  let copiados = 0;
  for (const id of archivos) {
    const origen = path.join(dirDatos, `${id}.json`);
    if (!fs.existsSync(origen)) continue;
    fs.mkdirSync(destino, { recursive: true, mode: 0o700 });
    fs.copyFileSync(origen, path.join(destino, `${id}.json`));   // el del mismo día se pisa: queda el más reciente
    copiados++;
  }
  const base = path.join(dirDatos, 'respaldos');
  if (fs.existsSync(base)) {
    const dias = fs.readdirSync(base).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
    for (const viejo of dias.slice(0, Math.max(0, dias.length - conservar))) fs.rmSync(path.join(base, viejo), { recursive: true, force: true });
  }
  return copiados;
}

// Al arrancar y cada 6 horas (el del día se actualiza). No impide que el programa se cierre.
export function iniciarRespaldos(opciones) {
  const hacer = () => { try { const n = hacerRespaldo({ ...opciones, ahora: new Date() }); if (n) console.log(`[respaldo] ${n} archivo(s) copiados a datos/respaldos/${dia(new Date())}`); } catch (e) { console.error('[respaldo]', e.message); } };
  hacer();
  const t = setInterval(hacer, 6 * 3600_000); t.unref?.();
  return t;
}
