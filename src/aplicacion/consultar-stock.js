// CAPA APLICACIÓN: caso de uso principal. Consulta el stock de varios productos en varias droguerías.
import { normalizarEan } from '../dominio/exportacion.js';
import { filaProducto, filaSinResultados, filaAviso, filaError, faltantesDeConfiguracion, esCodigo } from '../dominio/resultado.js';
import { sesionDe, descartarSesion } from './sesiones.js';

async function buscarConSesion(sitio, consulta) {
  try {
    return await sitio.http.buscar(await sesionDe(sitio), consulta);
  } catch {
    descartarSesion(sitio); // sesión vencida o rota: reintenta una vez con login nuevo
    return await sitio.http.buscar(await sesionDe(sitio), consulta);
  }
}

async function buscarCodigosConSesion(sitio, codigos) {
  try {
    return await sitio.http.buscarCodigos(await sesionDe(sitio), codigos);
  } catch {
    descartarSesion(sitio);
    return await sitio.http.buscarCodigos(await sesionDe(sitio), codigos);
  }
}

// Corre fn sobre cada elemento con a lo sumo `limite` a la vez (conserva el orden de los resultados).
async function conTope(lista, limite, fn) {
  const out = new Array(lista.length);
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(limite, lista.length) }, async () => {
    while (siguiente < lista.length) { const i = siguiente++; out[i] = await fn(lista[i]); }
  }));
  return out;
}

// Droguería que solo busca por código (Del Sud con la API oficial) y una búsqueda por nombre: se prueba con los códigos
// de barras que encontraron las demás droguerías (filasDeOtros) o que figuran en la lista propia de productos (indice).
// Si no hay ninguno, se muestra el aviso del portal.
// Texto cuando no hay ningún código que probar. Si se sabe qué hay cargado (estadoIndice), dice qué falta o qué probar.
function avisoSinCodigos(q, avisoDelPortal, estadoIndice) {
  if (!estadoIndice) return avisoDelPortal;
  if (!estadoIndice.catalogo && !estadoIndice.lista) {
    return `Del Sud (API) solo busca por código de barras, y todavía no hay con qué traducir "${q}" a un código. Un encargado puede: cargar el catálogo (pestaña Productos → «Cargar catálogo de Asoprofarma»), importar sus archivos de productos (Pedidos recibidos → Importar → «Solo agregar a la lista de productos»), o iniciar sesión en el portal web de Del Sud (scripts\\abrir-delsud.bat). Mientras tanto, buscá por código de barras.`;
  }
  return `No encontré "${q}" en el catálogo cargado ni en la lista de productos, así que no se pudo buscar en Del Sud. Probá con otra parte del nombre, o buscalo por código de barras.`;
}

async function porCodigosDeOtros(sitio, q, esperarOtros, aviso, indice, estadoIndice) {
  // Códigos de barras que encontraron las otras droguerías (se espera a que terminen SOLO si hace falta) + los del catálogo/lista.
  const filasDeOtros = await esperarOtros();
  const eans = [...new Set([...filasDeOtros.filter(f => f.consulta === q && f.ean).map(f => f.ean), ...(indice?.(q) ?? [])])].slice(0, 20);
  if (!eans.length) return [filaAviso(sitio.nombre, q, avisoSinCodigos(q, aviso, estadoIndice))];
  // Los códigos pueden ser de barras o de material (6 dígitos): solo los de barras se guardan como `ean`.
  const crudas = (await conTope(eans, 8, codigo => buscarConSesion(sitio, codigo).then(items => items.map(i => ({ ...(normalizarEan(codigo) && { ean: normalizarEan(codigo) }), ...i })), () => []))).flat();
  const vistos = new Set();
  const halladas = crudas.filter(i => { const k = i.codigo ?? i.nombre; if (vistos.has(k)) return false; vistos.add(k); return true; }); // el mismo producto por dos caminos no se repite
  return halladas.length ? halladas.map(i => filaProducto(sitio.nombre, q, i)) : [filaSinResultados(sitio.nombre, q)];
}

// Camino rápido por nombre: el catálogo/lista local ya dice qué códigos son; se consulta su estado en UNA sola llamada
// (sin esperar a las otras droguerías ni probar el portal web). Mismo producto por dos caminos no se repite.
async function porNombreConIndice(sitio, q, codigos) {
  const items = await buscarCodigosConSesion(sitio, codigos);
  const vistos = new Set();
  const unicos = items.filter(i => { const k = i.codigo ?? i.nombre; if (vistos.has(k)) return false; vistos.add(k); return true; });
  return unicos.length ? unicos.map(i => filaProducto(sitio.nombre, q, i)) : [filaSinResultados(sitio.nombre, q)];
}

// Vía rápida (HTTP directo): las búsquedas van en paralelo sobre una misma sesión, de a 8 por vez.
async function consultarPorHttp(sitio, productos, esperarOtros = async () => [], indice, estadoIndice) {
  try {
    const falta = faltantesDeConfiguracion(sitio);
    if (falta.length) throw new Error(`Falta completar en el archivo .env: ${falta.join(', ')} (y reiniciar el servidor)`);
    await sesionDe(sitio);
    const filas = await conTope(productos, 8, async q => {
      try {
        if (sitio.soloCodigos && sitio.http.buscarCodigos && !esCodigo(q)) {
          const codigos = indice?.(q) ?? [];
          if (codigos.length) return await porNombreConIndice(sitio, q, codigos);
        }
        const items = await buscarConSesion(sitio, q);
        // Buscar por código de barras y obtener un único producto: ese código es el del producto (sirve para exportar el pedido).
        const eanBuscado = items.length === 1 ? normalizarEan(q) : null;
        return items.length ? items.map(i => filaProducto(sitio.nombre, q, { ...(eanBuscado && { ean: eanBuscado }), ...i })) : [filaSinResultados(sitio.nombre, q)];
      } catch (e) {
        if (e.soloCodigos) return porCodigosDeOtros(sitio, q, esperarOtros, e.message, indice, estadoIndice);
        return [filaError(sitio.nombre, q, e)];
      }
    });
    return filas.flat();
  } catch (e) { return [filaError(sitio.nombre, '*', e)]; }
}

// Devuelve las filas { drogueria, consulta, nombre, stock }. Todas las droguerías van en PARALELO. Una que solo busca por
// código (Del Sud con la API) usa primero el catálogo/lista local para traducir el nombre (una llamada, sin esperar a nadie);
// solo si eso no alcanza espera a que terminen las demás para probar con sus códigos de barras.
// opciones.indice(consulta) -> códigos (de barras o de material) del catálogo/lista cuyo nombre coincide (opcional).
// opciones.estadoIndice() -> { catalogo, lista }: cuántos productos hay cargados (para explicar qué falta si no se encuentra nada).
export async function consultarTodos(sitios, productos, { indice, estadoIndice } = {}) {
  const limitadas = sitios.filter(s => s.soloCodigos);
  const libres = sitios.filter(s => !limitadas.includes(s));
  const filasLibres = libres.map(s => consultarPorHttp(s, productos));
  const todasLibres = Promise.all(filasLibres).then(f => f.flat()); // nunca rechaza: consultarPorHttp captura sus errores
  const filasLimitadas = limitadas.map(s => consultarPorHttp(s, productos, () => todasLibres, indice, estadoIndice?.()));
  const [resLibres, resLimitadas] = await Promise.all([Promise.all(filasLibres), Promise.all(filasLimitadas)]);
  const porSitio = new Map([...libres.map((s, i) => [s, resLibres[i]]), ...limitadas.map((s, i) => [s, resLimitadas[i]])]);
  return sitios.flatMap(s => porSitio.get(s));
}
