// CAPA APLICACIÓN: lista propia de productos. Guarda, por código de barras, el nombre del producto y su último estado
// en cada droguería. Tiene solo lo que la persona agrega a propósito (a mano o al importar «solo a la lista»): buscar o pedir no la engrosa, solo actualiza el estado de lo que ya está. Sirve para:
//  - buscar por NOMBRE en las droguerías que solo entienden códigos (Del Sud con la API): el nombre se traduce a
//    códigos de barras de esta lista y esos códigos se consultan en la droguería;
//  - ver de un vistazo el estado de lo que la farmacia suele comprar, y actualizarlo (por código de barras) cuando se quiera.
import { clasificarStock } from '../dominio/resultado.js';
import { normalizarEan } from '../dominio/codigo-barras.js';
import { buscarEnTodas } from './faltas.js';

export const MAX_PRODUCTOS = 20000;
const MAX_NOMBRES_ALTERNATIVOS = 4;
const TANDA = 100; // códigos por consulta a las droguerías
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function crearProductos(almacen, { reloj = () => new Date(), limiteTandaMs = 120_000 } = {}) {
  const leer = () => almacen.leer() ?? { productos: [] };
  const ahora = () => reloj().toISOString();
  let cola = Promise.resolve();

  function conLimite(promesa) {
    let t;
    const limite = new Promise((_, no) => { t = setTimeout(() => no(new Error('la consulta tardó demasiado')), limiteTandaMs); });
    return Promise.race([promesa, limite]).finally(() => clearTimeout(t));
  }

  async function actualizarAhora({ eans, sitios, consultar }) {
    const datos = leer();
    const pedidos = datos.productos.filter(p => !eans || eans.includes(p.ean));
    const resumen = { total: pedidos.length, conStock: 0, errores: [] };
    for (let i = 0; i < pedidos.length; i += TANDA) {
      const tanda = pedidos.slice(i, i + TANDA);
      const resultados = await conLimite(buscarEnTodas(tanda.map(p => ({ ean: p.ean, nombre: p.nombre, cantidad: 1 })), sitios, consultar));
      const fecha = ahora();
      const actual = leer(); // se vuelve a leer: pudo cambiar algo mientras se consultaba
      const porEan = new Map(actual.productos.map(p => [p.ean, p]));
      for (const r of resultados) {
        const p = porEan.get(r.ean);
        if (!p) continue; // lo quitaron mientras tanto
        for (const d of r.droguerias) {
          p.estados[d.id] = {
            estado: d.encontrado ? d.estado : (d.error ? 'Sin datos' : 'No aparece'),
            clase: d.encontrado ? d.clase : 'neu',
            ...(d.nombrePortal && { nombre: d.nombrePortal }),
            ...(d.error && { error: d.estado }),
            fecha,
          };
          if (d.error && !resumen.errores.some(e => e.drogueria === d.nombre)) resumen.errores.push({ drogueria: d.nombre, motivo: d.estado });
          if (d.nombrePortal && norm(d.nombrePortal) !== norm(p.nombre) && !p.otros.some(o => norm(o) === norm(d.nombrePortal)) && p.otros.length < MAX_NOMBRES_ALTERNATIVOS) p.otros.push(d.nombrePortal);
        }
        p.actualizado = fecha;
        if (r.droguerias.some(d => d.clase === 'ok' || d.clase === 'low')) resumen.conStock++;
      }
      almacen.guardar(actual);
    }
    return resumen;
  }

  return {
    // items: [{ ean, nombre, drogueria?, estado?, nombrePortal? }]. Sin código de barras válido o sin nombre no se guarda.
    // Con drogueria (id) y estado, además se anota ese estado. Devuelve { nuevos, cambios }.
    registrar(items) {
      const datos = leer();
      const mapa = new Map(datos.productos.map(p => [p.ean, p]));
      let nuevos = 0, cambios = 0;
      for (const it of items) {
        const ean = normalizarEan(it?.ean);
        const nombre = String(it?.nombre ?? '').trim().slice(0, 120);
        if (!ean || !nombre || nombre === '-') continue;
        let p = mapa.get(ean);
        if (!p) {
          if (mapa.size >= MAX_PRODUCTOS) continue;
          p = { ean, nombre, otros: [], estados: {}, agregado: ahora(), actualizado: null };
          datos.productos.push(p); mapa.set(ean, p); nuevos++; cambios++;
        } else if (norm(p.nombre) !== norm(nombre) && !p.otros.some(o => norm(o) === norm(nombre)) && p.otros.length < MAX_NOMBRES_ALTERNATIVOS) {
          p.otros.push(nombre); cambios++;
        }
        if (it.drogueria && it.estado) {
          const previo = p.estados[it.drogueria];
          if (!previo || previo.estado !== String(it.estado)) {
            p.estados[it.drogueria] = { estado: String(it.estado), clase: clasificarStock(it.estado), ...(it.nombrePortal && { nombre: it.nombrePortal }), fecha: ahora() };
            cambios++;
          }
        }
      }
      if (cambios) almacen.guardar(datos);
      return { nuevos, cambios };
    },

    listar: () => leer().productos,

    quitar(ean) {
      const datos = leer();
      const antes = datos.productos.length;
      datos.productos = datos.productos.filter(p => p.ean !== normalizarEan(ean));
      if (datos.productos.length === antes) throw new Error('Ese producto no está en la lista.');
      almacen.guardar(datos);
    },

    // Códigos de barras de los productos cuyo nombre (o algún nombre alternativo) tiene TODAS las palabras buscadas.
    buscarEans(consulta, max = 15) {
      const palabras = norm(consulta).split(' ').filter(Boolean);
      if (!palabras.length) return [];
      const q = norm(consulta);
      return leer().productos
        .filter(p => { const t = norm([p.nombre, ...p.otros].join(' ')); return palabras.every(w => t.includes(w)); })
        .sort((a, b) => (norm(a.nombre).startsWith(q) ? 0 : 1) - (norm(b.nombre).startsWith(q) ? 0 : 1) || a.nombre.localeCompare(b.nombre))
        .slice(0, max).map(p => p.ean);
    },

    // Vuelve a consultar, por código de barras, el estado de los productos (todos si no se indican `eans`) en cada droguería.
    // Se hace de a una a la vez: si dos pedidos coinciden, el segundo espera al primero.
    actualizar(args) {
      const p = cola.then(() => actualizarAhora(args));
      cola = p.catch(() => {});
      return p;
    },
  };
}
