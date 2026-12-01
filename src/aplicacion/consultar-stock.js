// CAPA APLICACIÓN: caso de uso principal. Consulta el stock de varios productos en varias droguerías.
import { normalizarEan } from '../dominio/codigo-barras.js';
import { filaProducto, filaSinResultados, filaAviso, filaError, faltantesDeConfiguracion, esCodigo, MAX_RESULTADOS } from '../dominio/resultado.js';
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
    return `Del Sud (API) solo busca por código de barras, y todavía no hay con qué traducir "${q}" a un código. El administrador puede descargar el catálogo de Del Sud o cargar el de Asoprofarma (pestaña Productos). Mientras tanto, buscá por código de barras.`;
  }
  return `No encontré "${q}" en el catálogo cargado ni en la lista de productos, así que no se pudo buscar en Del Sud. Probá con otra parte del nombre, o buscalo por código de barras.`;
}

async function porCodigosDeOtros(sitio, q, esperarOtros, aviso, indice, estadoIndice, intentados) {
  // Códigos de barras que encontraron las otras droguerías (se espera a que terminen SOLO si hace falta) + los del catálogo/lista.
  const filasDeOtros = await esperarOtros();
  const eans = [...new Set([...filasDeOtros.filter(f => f.consulta === q && f.ean).map(f => f.ean), ...(indice?.(q) ?? [])])].slice(0, 20);
  if (!eans.length) return [filaAviso(sitio.nombre, q, avisoSinCodigos(q, aviso, estadoIndice))];
  for (const e of eans) intentados?.add(`${sitio.nombre}|${q}|${normalizarEan(e)}`);   // ya se probó este código en esta droguería: la verificación no lo repite
  // Los códigos pueden ser de barras o de material (6 dígitos): solo los de barras se guardan como `ean`.
  const crudas = (await conTope(eans, 20, codigo => buscarConSesion(sitio, codigo).then(items => items.map(i => ({ ...(normalizarEan(codigo) && { ean: normalizarEan(codigo) }), ...i })), () => []))).flat();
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
async function consultarPorHttp(sitio, productos, esperarOtros = async () => [], indice, estadoIndice, intentados) {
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
        if (!items.length) return [filaSinResultados(sitio.nombre, q)];
        const filasItems = items.map(i => filaProducto(sitio.nombre, q, { ...(eanBuscado && { ean: eanBuscado }), ...i }));
        // Cada droguería muestra como máximo MAX_RESULTADOS: si llegó al tope, probablemente hay más. Se avisa en vez de callarlo.
        if (!esCodigo(q) && items.length >= MAX_RESULTADOS) filasItems.push(filaAviso(sitio.nombre, q, `Muestra solo los primeros ${MAX_RESULTADOS} resultados: escribí más letras para ver el resto.`));
        return filasItems;
      } catch (e) {
        if (e.soloCodigos) return porCodigosDeOtros(sitio, q, esperarOtros, e.message, indice, estadoIndice, intentados);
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
// opciones.verificar (por defecto true): confirma por código de barras lo encontrado por nombre. La pantalla lo pide aparte
// (verificarFilas) para mostrar primero los resultados y completar después, sin hacer esperar la búsqueda.
export async function consultarTodos(sitios, productos, { indice, estadoIndice, verificar = true } = {}) {
  const limitadas = sitios.filter(s => s.soloCodigos);
  const libres = sitios.filter(s => !limitadas.includes(s));
  const filasLibres = libres.map(s => consultarPorHttp(s, productos));
  // Las droguerías de solo códigos esperan únicamente a quien informa códigos de barras (el catálogo de Asoprofarma), no a todas.
  const aportanCodigos = libres.map((s, i) => [s, i]).filter(([s]) => s.http.catalogoProductos);
  const esperar = aportanCodigos.length ? aportanCodigos.map(([, i]) => filasLibres[i]) : filasLibres;
  const todasLibres = Promise.all(esperar).then(f => f.flat()); // nunca rechaza: consultarPorHttp captura sus errores
  const intentados = new Set();
  const filasLimitadas = limitadas.map(s => consultarPorHttp(s, productos, () => todasLibres, indice, estadoIndice?.(), intentados));
  const [resLibres, resLimitadas] = await Promise.all([Promise.all(filasLibres), Promise.all(filasLimitadas)]);
  const porSitio = new Map([...libres.map((s, i) => [s, resLibres[i]]), ...limitadas.map((s, i) => [s, resLimitadas[i]])]);
  const filas = sitios.flatMap(s => porSitio.get(s));
  return verificar ? verificarPorCodigo(sitios, filas, productos, intentados) : filas;
}

// Verifica por código de barras filas ya obtenidas (las manda la pantalla después de mostrar los resultados). Devuelve las filas completas.
// `soloEans` limita la verificación a esos códigos (los de la página de productos que se está mirando).
export const verificarFilas = (sitios, filas, productos, soloEans = null) => verificarPorCodigo(sitios, filas, productos, new Set(), soloEans);

// --- Verificación por código de barras ------------------------------------------------------------------------------------------
// Una búsqueda por NOMBRE trae, de las droguerías que lo informan (Asoprofarma), el código de barras de cada producto. Con esos
// códigos se consulta a las demás droguerías por CÓDIGO: así se sabe con certeza cuál es ese mismo producto en cada una (y no se
// confunde con otro parecido). Lo que no se pueda verificar queda como estaba (se junta por parecido de nombre).
export const MAX_VERIFICAR = 20; // códigos que se verifican por búsqueda
const claveDeNombre = n => String(n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// `soloEans`: si se indica, se verifican únicamente esos códigos (la pantalla confirma de a una página de productos por vez).
async function verificarPorCodigo(sitios, filas, productos, intentados = new Set(), soloEans = null) {
  const extra = [];
  const elegidos = soloEans && new Set(soloEans.map(normalizarEan).filter(Boolean));
  for (const q of new Set(productos)) {
    if (esCodigo(q)) continue;
    const suyas = filas.filter(f => f.consulta === q && f.nombre !== '-');
    const eans = [...new Set(suyas.map(f => normalizarEan(f.ean)).filter(e => e && (!elegidos || elegidos.has(e))))].slice(0, MAX_VERIFICAR);
    if (!eans.length) continue;
    await Promise.all(sitios.map(async sitio => {
      const faltan = eans.filter(e => !suyas.some(f => f.drogueria === sitio.nombre && normalizarEan(f.ean) === e) && !intentados.has(`${sitio.nombre}|${q}|${e}`));
      if (!faltan.length || faltantesDeConfiguracion(sitio).length) return;
      if (filas.some(f => f.consulta === q && f.drogueria === sitio.nombre && f.nombre === '-' && String(f.stock).startsWith('error'))) return;   // esa droguería ya falló: no se insiste
      try {
        const items = sitio.soloCodigos && sitio.http.buscarCodigos
          ? await buscarCodigosConSesion(sitio, faltan)
          : (await conTope(faltan, 8, e => buscarConSesion(sitio, e).then(its => its.length === 1 ? [{ ean: e, ...its[0] }] : [], () => []))).flat();
        for (const i of items) if (normalizarEan(i.ean)) extra.push(filaProducto(sitio.nombre, q, { ...i, ean: normalizarEan(i.ean) }));
      } catch { /* sin verificación para esta droguería: queda lo que se encontró por nombre */ }
    }));
  }
  if (!extra.length) return filas;
  // El producto verificado por código reemplaza al encontrado por nombre con el mismo nombre (sin repetirlo).
  const verificados = new Set(extra.map(f => `${f.consulta}|${f.drogueria}|${claveDeNombre(f.nombre)}`));
  const yaConCodigo = new Set(filas.filter(f => normalizarEan(f.ean)).map(f => `${f.consulta}|${f.drogueria}|${normalizarEan(f.ean)}`));
  const sinRepetir = extra.filter(f => !yaConCodigo.has(`${f.consulta}|${f.drogueria}|${f.ean}`));
  const base = filas.filter(f => f.nombre === '-' || !f.ean ? !verificados.has(`${f.consulta}|${f.drogueria}|${claveDeNombre(f.nombre)}`) || f.nombre === '-' : true);
  return [...base, ...sinRepetir];
}
