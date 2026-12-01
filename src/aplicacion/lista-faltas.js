// CAPA APLICACIÓN: lista de productos EN FALTA, guardada. Al importar un archivo de faltas se consulta cada producto en todas
// las droguerías y solo entran a la lista los que NO tienen stock en ninguna. Un producto que ya está no se repite (se omite),
// así la lista se va completando con cada archivo.
export const tieneStock = estados => Object.values(estados ?? {}).some(e => e?.clase === 'ok' || e?.clase === 'low');

const estadosDe = p => Object.fromEntries(p.droguerias.map(d => [d.id, {
  nombre: d.nombre, estado: d.estado, clase: d.clase, encontrado: Boolean(d.encontrado),
  ...(d.error && { error: true }), ...(d.nombrePortal && { nombrePortal: d.nombrePortal }),
}]));

export function crearListaFaltas(almacen, { reloj = () => new Date() } = {}) {
  const leer = () => almacen.leer() ?? { items: [] };
  const conMarca = it => ({ ...it, hayStock: tieneStock(it.estados) });

  return {
    listar: () => leer().items.map(conMarca),

    // encontrados: lo que devuelve buscarEnTodas() sobre el archivo. Devuelve { nuevos, yaEstaban, conStock }.
    agregar(encontrados, { por = '', archivo = '' } = {}) {
      const d = leer();
      const ya = new Set(d.items.map(i => i.ean));
      const r = { nuevos: 0, yaEstaban: 0, conStock: 0 };
      for (const p of encontrados) {
        const estados = estadosDe(p);
        if (tieneStock(estados)) { r.conStock++; continue; }        // hay en alguna droguería: no está en falta
        if (ya.has(p.ean)) { r.yaEstaban++; continue; }             // ya estaba en la lista: se omite
        d.items.push({ ean: p.ean, nombre: p.nombre, cantidad: p.cantidad, agregado: reloj().toISOString(), por, archivo, estados, actualizado: reloj().toISOString() });
        ya.add(p.ean); r.nuevos++;
      }
      almacen.guardar(d);
      return r;
    },

    // Vuelve a guardar el estado actual de lo que ya está en la lista (resultado de buscarEnTodas). Devuelve cuántos tienen stock ahora.
    actualizar(encontrados) {
      const d = leer();
      const porEan = new Map(encontrados.map(p => [p.ean, p]));
      for (const it of d.items) {
        const p = porEan.get(it.ean);
        if (p) { it.estados = estadosDe(p); it.actualizado = reloj().toISOString(); }
      }
      almacen.guardar(d);
      return { conStock: d.items.filter(i => tieneStock(i.estados)).length };
    },

    quitar(ean) {
      const d = leer();
      const antes = d.items.length;
      d.items = d.items.filter(i => i.ean !== ean);
      if (d.items.length === antes) throw new Error('Ese producto no está en la lista.');
      almacen.guardar(d);
    },
    vaciar() { almacen.guardar({ items: [] }); },
  };
}
