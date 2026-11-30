// CAPA APLICACIÓN: seguimiento de productos en falta. Cuando alguien pide algo que no tiene stock en la droguería,
// queda anotado acá hasta que aparezca (o el encargado lo dé por resuelto). Un mismo producto pedido por varias
// personas es UN solo seguimiento con varias solicitudes.
//   estados: en_falta -> disponible (la droguería volvió a tener stock) -> resuelto (cerrado por el encargado)
import { clasificarStock } from '../dominio/resultado.js';
import { puedeResolver } from '../dominio/pedido.js';
import { normalizarEan } from '../dominio/exportacion.js';

export const ESTADOS_FALTANTE = ['en_falta', 'disponible', 'resuelto'];
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const claveDe = i => `${i.drogueria}|${i.ean || norm(i.nombre)}`;

export function crearFaltantes(almacen, { reloj = () => new Date(), limiteMs = 120_000 } = {}) {
  const leer = () => almacen.leer() ?? { ultimoId: 0, faltantes: [] };
  const ahora = () => reloj().toISOString();
  let cola = Promise.resolve();
  let ultima = null; // { clave, ts, resumen }: la última revisión, para no repetirla si varios la piden a la vez

  // Anota (o suma una solicitud a) el seguimiento de un renglón de pedido.
  function anotar(datos, item, pedido) {
    let f = datos.faltantes.find(x => x.clave === claveDe(item));
    if (!f) {
      f = { id: ++datos.ultimoId, clave: claveDe(item), drogueria: item.drogueria, nombre: item.nombre, ...(item.ean && { ean: item.ean }),
        estado: 'en_falta', desde: ahora(), stockActual: item.stock ?? 'Sin stock', ultimaConsulta: null, solicitudes: [], notas: [] };
      datos.faltantes.push(f);
    }
    if (!f.ean && item.ean) f.ean = item.ean;
    if (f.estado !== 'en_falta') { f.estado = 'en_falta'; f.stockActual = item.stock ?? f.stockActual; } // volvió a faltar
    f.solicitudes.push({ pedido: pedido.id, usuario: pedido.usuario, cantidad: item.cantidad, fecha: pedido.fecha });
    return f;
  }

  return {
    // Al crear un pedido: todo renglón que se pidió sin stock pasa a seguimiento.
    registrar(pedido) {
      const sinStock = pedido.items.filter(i => clasificarStock(i.stock) === 'no');
      if (!sinStock.length) return [];
      const datos = leer();
      const hechos = sinStock.map(i => anotar(datos, i, pedido));
      almacen.guardar(datos);
      return hechos;
    },

    // El encargado marca a mano un producto de un pedido (por ejemplo, la droguería lo mandó incompleto).
    marcar(pedido, drogueria, nombre, ean) {
      const item = pedido?.items.find(i => i.drogueria === drogueria && i.nombre === nombre && (!ean || i.ean === ean));
      if (!item) throw new Error('El producto no existe en ese pedido.');
      const datos = leer();
      const f = anotar(datos, { ...item, stock: 'Sin stock' }, pedido);
      almacen.guardar(datos);
      return f;
    },

    // Usuario común: solo los productos que pidió él. Encargado y admin: todos.
    listar({ usuario, rol, todos = puedeResolver(rol) }) {
      return leer().faltantes.filter(f => todos || f.solicitudes.some(s => s.usuario === usuario));
    },
    abiertos: () => leer().faltantes.filter(f => f.estado !== 'resuelto'),

    nota(id, texto, por) {
      const t = String(texto ?? '').trim().slice(0, 300);
      if (!t) throw new Error('Escribí la nota.');
      return cambiar(id, f => f.notas.push({ fecha: ahora(), por, texto: t }));
    },

    estado(id, estado, por) {
      if (!ESTADOS_FALTANTE.includes(estado)) throw new Error('Estado inválido.');
      return cambiar(id, f => { f.estado = estado; f.notas.push({ fecha: ahora(), por, texto: `Marcado como ${estado.replace('_', ' ')}` }); });
    },

    // Vuelve a consultar el stock de los seguimientos abiertos (ids = todos si no se indica). Las revisiones se hacen
    // de a una: si el seguimiento automático y un botón coinciden, la segunda espera a la primera.
    // consultar(sitios, consultas) -> filas { drogueria, consulta, nombre, stock, ean? }  (consultarTodos)
    // Una revisión que se cuelga (por ejemplo, un portal que no responde) se abandona a los `limiteMs`: no traba a las siguientes.
    // Con `fresco` (ms): si hace menos que eso se hizo la misma revisión, se devuelve esa en vez de volver a consultar a las
    // droguerías (varias pantallas abiertas a la vez no multiplican las consultas).
    revisar(args) {
      const clave = JSON.stringify(args.ids ?? null);
      const p = cola.then(() => {
        if (args.fresco && ultima && ultima.clave === clave && Date.now() - ultima.ts < args.fresco) return ultima.resumen;
        return conLimite(revisarAhora(args)).then(resumen => { ultima = { clave, ts: Date.now(), resumen }; return resumen; });
      });
      cola = p.catch(() => {});
      return p;
    },

    // Código de barras de un seguimiento que no lo tenía: permite ver la disponibilidad en las otras droguerías.
    ean(id, valor) {
      const codigo = normalizarEan(valor);
      if (!codigo) throw new Error('El código de barras debe tener entre 8 y 13 dígitos.');
      const datos = leer();
      const f = datos.faltantes.find(x => x.id === Number(id));
      if (!f) throw new Error('El seguimiento no existe.');
      const clave = `${f.drogueria}|${codigo}`;
      if (datos.faltantes.some(x => x.id !== f.id && x.clave === clave)) throw new Error('Ya hay un seguimiento de ese producto en esta droguería.');
      f.ean = codigo; f.clave = clave;
      almacen.guardar(datos);
      return f;
    },

    renombrarUsuario(viejo, nuevo) {
      const datos = leer();
      for (const f of datos.faltantes) {
        for (const s of f.solicitudes) if (s.usuario === viejo) s.usuario = nuevo;
        for (const n of f.notas) if (n.por === viejo) n.por = nuevo;
      }
      almacen.guardar(datos);
    },
  };

  function conLimite(promesa) {
    let t;
    const limite = new Promise((_, no) => { t = setTimeout(() => no(new Error('la revisión tardó demasiado')), limiteMs); });
    return Promise.race([promesa, limite]).finally(() => clearTimeout(t));
  }

  async function revisarAhora({ ids, sitios, consultar, por }) {
    const abiertos = leer().faltantes.filter(f => f.estado !== 'resuelto' && (!ids || ids.includes(f.id)));
    const resumen = { revisados: 0, ahoraDisponibles: [], disponibles: [], volvieronAFaltar: [], sinDato: [] };
    for (const sitio of sitios) {
      // En su droguería se sigue el producto (nombre o código); con código de barras además se mira dónde más hay stock.
      const suyos = abiertos.filter(f => f.drogueria === sitio.nombre);
      const consultables = [...suyos, ...abiertos.filter(f => f.drogueria !== sitio.nombre && f.ean)];
      if (!consultables.length) continue;
      const filas = await consultar([sitio], [...new Set(consultables.map(f => f.ean || f.nombre))]);
      const falloGlobal = filas.find(r => r.consulta === '*' && String(r.stock).startsWith('error'));
      const datos = leer();
      for (const f of consultables) {
        const mia = datos.faltantes.find(x => x.id === f.id);
        if (!mia || mia.estado === 'resuelto') continue; // lo cerraron mientras se consultaba
        const propia = f.drogueria === sitio.nombre;
        const q = f.ean || f.nombre;
        const candidatas = filas.filter(r => r.consulta === q && r.nombre !== '-');
        // Por código de barras alcanza con el único resultado; por nombre debe coincidir exactamente.
        const fila = f.ean ? (candidatas.find(r => r.ean === f.ean) ?? (candidatas.length === 1 ? candidatas[0] : null))
                           : candidatas.find(r => norm(r.nombre) === norm(f.nombre));
        const fecha = ahora();
        const error = falloGlobal?.stock ?? filas.find(r => r.consulta === q && r.nombre === '-' && String(r.stock).startsWith('error'))?.stock;
        mia.disponibilidad = { ...mia.disponibilidad, [sitio.id]: fila
          ? { estado: fila.stock, clase: clasificarStock(fila.stock), ...(fila.nombre && { nombre: fila.nombre }), fecha }
          : { estado: error ? 'Sin datos' : 'No aparece', clase: 'neu', ...(error && { error: error.replace(/^error:\s*/, '') }), fecha } };
        if (!propia) continue;
        mia.ultimaConsulta = fecha;
        resumen.revisados++;
        if (!fila) { resumen.sinDato.push(f.nombre); continue; }
        mia.stockActual = fila.stock;
        const c = clasificarStock(fila.stock);
        if ((c === 'ok' || c === 'low') && mia.estado === 'en_falta') {
          mia.estado = 'disponible';
          mia.notas.push({ fecha, por, texto: `Apareció stock (${fila.stock})` });
          resumen.ahoraDisponibles.push(f.nombre);
          resumen.disponibles.push({ id: f.id, nombre: f.nombre, drogueria: f.drogueria, usuarios: [...new Set(mia.solicitudes.map(s => s.usuario))] });
        } else if (c === 'no' && mia.estado === 'disponible') {
          mia.estado = 'en_falta';
          mia.notas.push({ fecha, por, texto: 'Volvió a quedar sin stock' });
          resumen.volvieronAFaltar.push(f.nombre);
        }
      }
      almacen.guardar(datos);
    }
    return resumen;
  }

  function cambiar(id, fn) {
    const datos = leer();
    const f = datos.faltantes.find(x => x.id === Number(id));
    if (!f) throw new Error('El seguimiento no existe.');
    fn(f);
    almacen.guardar(datos);
    return f;
  }
}
