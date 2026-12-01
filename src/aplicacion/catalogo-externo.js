// CAPA APLICACIÓN: catálogo de consulta. Es la lista completa de productos (nombre + código de barras) que publica una
// droguería con catálogo propio (Asoprofarma, ~27.000 productos). NO es la lista propia de la farmacia: no se muestra ni
// se actualiza producto por producto. Solo sirve para traducir un nombre a códigos de barras cuando se busca por nombre
// en una droguería que únicamente entiende códigos (Del Sud con la API), y así cualquiera puede buscarlo.
import { normalizarEan } from '../dominio/codigo-barras.js';
import { sitioConfigurado } from '../dominio/resultado.js';
import { sesionDe } from './sesiones.js';

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function crearCatalogoExterno(almacen, { reloj = () => new Date() } = {}) {
  let cache = null;       // { origen, fecha, items: [[ean, nombre], ...] }
  const textos = new WeakMap(); // texto normalizado de cada ítem (se calcula una sola vez, no se guarda en disco)
  const leer = () => cache ??= almacen.leer() ?? { origen: null, fecha: null, items: [] };
  const texto = it => { let t = textos.get(it); if (t === undefined) { t = norm(it[1]); textos.set(it, t); } return t; };

  return {
    // Reemplaza el catálogo por el de `origen`. Se guarda compacto: [código, nombre].
    cargar({ items, origen }) {
      const porEan = new Map();
      for (const it of items) { const ean = normalizarEan(it.ean); const nombre = String(it.nombre ?? '').trim().slice(0, 120); if (ean && nombre && !porEan.has(ean)) porEan.set(ean, nombre); }
      cache = { origen, fecha: reloj().toISOString(), items: [...porEan] };
      almacen.guardar(cache);
      return this.resumen();
    },
    resumen() { const d = leer(); return { total: d.items.length, origen: d.origen, fecha: d.fecha }; },
    // Códigos de barras de los productos cuyo nombre tiene TODAS las palabras buscadas (los que empiezan igual, primero).
    buscarEans(consulta, max = 20) {
      const palabras = norm(consulta).split(' ').filter(Boolean);
      if (!palabras.length) return [];
      const q = norm(consulta);
      const halladas = [];
      for (const it of leer().items) { const t = texto(it); if (palabras.every(w => t.includes(w))) halladas.push(it); }
      return halladas
        .sort((a, b) => (texto(a).startsWith(q) ? 0 : 1) - (texto(b).startsWith(q) ? 0 : 1) || a[1].localeCompare(b[1]))
        .slice(0, max).map(it => it[0]);
    },
  };
}

// Pide el catálogo a la primera droguería configurada que lo ofrece y lo guarda. La sesión del portal se reutiliza.
export async function cargarCatalogoDeDrogueria({ sitios, catalogo, sesion = sesionDe }) {
  const sitio = sitios.find(s => s.http?.catalogoProductos && sitioConfigurado(s));
  if (!sitio) throw new Error('Ninguna droguería con catálogo completo está configurada (Asoprofarma). Configurala e iniciá sesión primero.');
  const items = await sitio.http.catalogoProductos(await sesion(sitio));
  if (!items.length) throw new Error(`${sitio.nombre} no devolvió productos.`);
  return catalogo.cargar({ items, origen: sitio.nombre });
}
