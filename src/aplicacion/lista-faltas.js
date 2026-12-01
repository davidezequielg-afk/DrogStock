// CAPA APLICACIÓN: lista de faltas, guardada. Cada archivo que se importa pertenece a UNA droguería (la «de origen»: pedsec = Suizo,
// DDS.txt = Del Sud, pedido.txt = Asoprofarma), que es donde se quiere comprar. Un producto que tiene stock en su droguería de origen
// NO está en falta y no entra. Los que faltan en el origen se guardan en dos grupos: los que otra droguería sí tiene y los que no hay
// en ninguna. Un producto que ya está (mismo código y mismo origen) no se repite, así la lista se va completando con cada archivo.
const hay = e => e?.clase === 'ok' || e?.clase === 'low';
export const tieneStockEn = (estados, ids) => ids.some(id => hay(estados?.[id]));

const estadosDe = p => Object.fromEntries(p.droguerias.map(d => [d.id, {
  nombre: d.nombre, estado: d.estado, clase: d.clase, encontrado: Boolean(d.encontrado),
  ...(d.error && { error: true }), ...(d.nombrePortal && { nombrePortal: d.nombrePortal }),
}]));

export function crearListaFaltas(almacen, { reloj = () => new Date() } = {}) {
  const leer = () => almacen.leer() ?? { items: [] };
  const otras = it => Object.keys(it.estados).filter(id => id !== it.origen);
  // hayStock = alguna droguería DISTINTA de la de origen lo tiene
  const conMarca = it => ({ ...it, hayStock: tieneStockEn(it.estados, otras(it)) });

  return {
    listar: () => leer().items.map(conMarca),

    // encontrados: lo que devuelve buscarEnTodas() sobre el archivo. origen: { id, nombre } de la droguería del archivo.
    // Devuelve { nuevos, yaEstaban, conStockEnOrigen, nuevosConStockEnOtra, nuevosSinStock }.
    agregar(encontrados, { origen, por = '', archivo = '' } = {}) {
      const d = leer();
      const ya = new Set(d.items.map(i => `${i.origen}|${i.ean}`));
      const r = { nuevos: 0, yaEstaban: 0, conStockEnOrigen: 0, nuevosConStockEnOtra: 0, nuevosSinStock: 0 };
      for (const p of encontrados) {
        const estados = estadosDe(p);
        if (hay(estados[origen.id])) { r.conStockEnOrigen++; continue; }       // tiene stock donde se compra: no está en falta
        if (ya.has(`${origen.id}|${p.ean}`)) { r.yaEstaban++; continue; }       // ya estaba en la lista: se omite
        const ahora = reloj().toISOString();
        d.items.push({ ean: p.ean, nombre: p.nombre, cantidad: p.cantidad, origen: origen.id, origenNombre: origen.nombre, agregado: ahora, por, archivo, estados, actualizado: ahora });
        ya.add(`${origen.id}|${p.ean}`); r.nuevos++;
        if (tieneStockEn(estados, Object.keys(estados).filter(id => id !== origen.id))) r.nuevosConStockEnOtra++; else r.nuevosSinStock++;
      }
      almacen.guardar(d);
      return r;
    },

    // Guarda el estado actual de lo que ya está en la lista (resultado de buscarEnTodas). Lo que ahora SÍ tiene stock en su droguería
    // de origen ya no está en falta: se saca. Devuelve { resueltos, conStockEnOtra }.
    actualizar(encontrados) {
      const d = leer();
      const porEan = new Map(encontrados.map(p => [p.ean, p]));
      let resueltos = 0;
      d.items = d.items.filter(it => {
        const p = porEan.get(it.ean);
        if (!p) return true;
        it.estados = estadosDe(p); it.actualizado = reloj().toISOString();
        if (hay(it.estados[it.origen])) { resueltos++; return false; }
        return true;
      });
      almacen.guardar(d);
      return { resueltos, conStockEnOtra: d.items.filter(i => tieneStockEn(i.estados, otras(i))).length };
    },

    quitar(ean, origen) {
      const d = leer();
      const antes = d.items.length;
      d.items = d.items.filter(i => !(i.ean === ean && i.origen === origen));
      if (d.items.length === antes) throw new Error('Ese producto no está en la lista.');
      almacen.guardar(d);
    },
    vaciar() { almacen.guardar({ items: [] }); },
  };
}
