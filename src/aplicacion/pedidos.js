// CAPA APLICACIÓN: pedidos (solicitudes). Cada uno queda guardado con QUIÉN lo pidió y cuándo. La app no envía
// nada a las droguerías: un admin/encargado revisa, exporta el archivo de pedido y marca cada droguería como cargada, enviada o rechazada.
import { ESTADOS, normalizarItems, drogueriasDe, puedeResolver } from '../dominio/pedido.js';
import { normalizarEan } from '../dominio/exportacion.js';
import { clasificarStock } from '../dominio/resultado.js';

export function crearPedidos(almacen, { reloj = () => new Date() } = {}) {
  const leer = () => almacen.leer() ?? { ultimoId: 0, pedidos: [] };

  return {
    // nombresDrogueria: nombres válidos. Devuelve el pedido guardado.
    crear({ usuario, items, nota = '' }, nombresDrogueria) {
      const limpios = normalizarItems(items);
      const desconocida = limpios.find(i => !nombresDrogueria.includes(i.drogueria));
      if (desconocida) throw new Error(`Droguería desconocida: ${desconocida.drogueria}`);
      const datos = leer();
      const fecha = reloj().toISOString();
      const pedido = {
        id: datos.ultimoId + 1, usuario, fecha, nota: String(nota ?? '').trim().slice(0, 500), items: limpios,
        // Un estado por droguería: así el encargado puede enviar una y rechazar otra.
        envios: Object.fromEntries(drogueriasDe(limpios).map(d => [d, { estado: 'pendiente' }])),
      };
      almacen.guardar({ ultimoId: pedido.id, pedidos: [...datos.pedidos, pedido] });
      return pedido;
    },

    // Un usuario común ve solo los suyos; admin y encargado ven todos. Del más nuevo al más viejo.
    listar({ usuario, rol, todos = puedeResolver(rol) }) {
      return leer().pedidos.filter(p => todos || p.usuario === usuario).reverse();
    },

    // Renglones de una droguería para exportar: los de un pedido concreto, o los de todos los pedidos pendientes.
    // Con soloConStock se dejan afuera los que no tienen stock confirmado (Sin stock, No aparece, sin consultar).
    itemsParaExportar(drogueria, pedidoId, { soloConStock = false } = {}) {
      return leer().pedidos
        .filter(p => pedidoId ? p.id === Number(pedidoId) : p.envios[drogueria]?.estado === 'pendiente')
        .flatMap(p => p.items.filter(i => i.drogueria === drogueria && (!soloConStock || ['ok', 'low'].includes(clasificarStock(i.stock)))));
    },

    // Guarda el estado de stock visto AHORA para los productos de una droguería de un pedido: { [ean]: { estado, error? } }.
    guardarStock(id, drogueria, porEan) {
      const datos = leer();
      const p = datos.pedidos.find(x => x.id === Number(id));
      if (!p) throw new Error('El pedido no existe.');
      const fecha = reloj().toISOString();
      for (const i of p.items) {
        const r = i.drogueria === drogueria && i.ean ? porEan[i.ean] : null;
        if (!r) continue;
        i.stock = r.estado; i.stockFecha = fecha;
        if (r.error) i.stockError = r.error; else delete i.stockError;
      }
      almacen.guardar(datos);
      return p;
    },

    // El encargado completa el código de barras de un producto que llegó sin él (hace falta para exportar).
    actualizarEan(id, drogueria, nombre, ean) {
      const codigo = normalizarEan(ean);
      if (!codigo) throw new Error('El código de barras debe tener entre 8 y 13 dígitos.');
      const datos = leer();
      const item = datos.pedidos.find(x => x.id === Number(id))?.items.find(i => i.drogueria === drogueria && i.nombre === nombre);
      if (!item) throw new Error('El producto no existe en ese pedido.');
      item.ean = codigo;
      almacen.guardar(datos);
      return item;
    },

    // Cancela un pedido que todavía no se empezó a trabajar (todas sus droguerías siguen pendientes). Queda registrado quién y cuándo.
    cancelar(id, { por }) {
      const datos = leer();
      const p = datos.pedidos.find(x => x.id === Number(id));
      if (!p) throw new Error('El pedido no existe.');
      if (!Object.values(p.envios).every(e => e.estado === 'pendiente')) throw new Error('Este pedido ya no se puede cancelar: el encargado ya empezó a trabajarlo o lo resolvió.');
      const fecha = reloj().toISOString();
      for (const d of Object.keys(p.envios)) p.envios[d] = { estado: 'cancelado', por, fecha };
      almacen.guardar(datos);
      return p;
    },

    // Borra un pedido (la ruta web lo permite solo al admin). Devuelve el pedido borrado.
    eliminar(id) {
      const datos = leer();
      const p = datos.pedidos.find(x => x.id === Number(id));
      if (!p) throw new Error('El pedido no existe.');
      almacen.guardar({ ...datos, pedidos: datos.pedidos.filter(x => x !== p) });
      return p;
    },

    obtener: id => leer().pedidos.find(x => x.id === Number(id)) ?? null,

    // Si se cambia el nombre de un usuario, su historial (quién pidió / quién resolvió) lo sigue.
    renombrarUsuario(viejo, nuevo) {
      const datos = leer();
      for (const p of datos.pedidos) {
        if (p.usuario === viejo) p.usuario = nuevo;
        for (const e of Object.values(p.envios)) if (e.por === viejo) e.por = nuevo;
      }
      almacen.guardar(datos);
    },

    // Lo hace el admin: deja constancia de quién lo resolvió y cuándo.
    resolver(id, drogueria, estado, { por, detalle = '' }) {
      if (!ESTADOS.includes(estado)) throw new Error('Estado inválido.');
      const datos = leer();
      const p = datos.pedidos.find(x => x.id === Number(id));
      if (!p?.envios[drogueria]) throw new Error('El pedido no existe.');
      p.envios[drogueria] = { estado, por, fecha: reloj().toISOString(), detalle: String(detalle ?? '').trim().slice(0, 200) };
      almacen.guardar(datos);
      return p;
    },
  };
}
