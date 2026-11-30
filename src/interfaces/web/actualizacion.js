// CAPA INTERFACES (web): detecta que se actualizaron archivos del programa mientras el servidor seguía encendido.
// Node carga el código una sola vez al arrancar: si se reemplazan los archivos sin reiniciar, la pantalla (que se lee
// del disco en cada visita) puede ser nueva y el servidor seguir siendo el viejo. Esto lo hace visible.
import fs from 'node:fs';
import path from 'node:path';

function masReciente(dir) {
  let max = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) max = Math.max(max, masReciente(ruta));
    else if (e.name.endsWith('.js')) max = Math.max(max, fs.statSync(ruta).mtimeMs);
  }
  return max;
}

export function crearVigilanteDeCodigo(carpeta, { reloj = Date.now, cadaMs = 10_000 } = {}) {
  const inicio = masReciente(carpeta);
  let ultimo = { ts: reloj(), cambio: false };
  return {
    // true si hay archivos .js más nuevos que los que tenía el servidor al arrancar (se consulta como mucho cada 10 s).
    hayCambios() {
      if (reloj() - ultimo.ts >= cadaMs || ultimo.ts === 0) {
        try { ultimo = { ts: reloj(), cambio: masReciente(carpeta) > inicio }; } catch { /* archivo en uso: se mantiene lo anterior */ }
      }
      return ultimo.cambio;
    },
  };
}
