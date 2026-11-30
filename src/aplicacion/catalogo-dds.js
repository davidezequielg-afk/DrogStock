// CAPA APLICACIÓN: catálogo de Del Sud descargado UNA vez recorriendo sus códigos de material con la API oficial.
// ObtenerStock devuelve el nombre de cada material que existe; se piden lotes de hasta 5000 códigos seguidos
// (el tramo con productos va de 110.000 a ~310.000) y se guarda [código de material, nombre, estado].
//  - Es lento a propósito (pausa entre lotes), se puede pausar y RETOMA donde quedó, también después de reiniciar.
//  - Sirve para buscar por NOMBRE en Del Sud: el nombre se traduce a códigos de material y se consulta su estado actual.
//  - No trae códigos de barras (la API solo los devuelve si se consulta por ellos).
import { sitioConfigurado } from '../dominio/resultado.js';
import { sesionDe } from './sesiones.js';

export const DESDE = 100_000;
export const HASTA_RAPIDO = 400_000;   // cubre prácticamente todo el catálogo
export const HASTA_MAXIMO = 999_999;
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function crearCatalogoDds(almacen, {
  reloj = () => new Date(), sesion = sesionDe, dormir = ms => new Promise(r => setTimeout(r, ms)),
  pausaMs = 3000, lote = 5000, alCambiar = () => {},
} = {}) {
  let datos = null; // { origen, desde, hasta, siguiente, fecha, items: [[codigo, nombre, estado], ...] }
  const textos = new WeakMap();
  let corriendo = false, parar = false, ultimoError = null, duraciones = [];
  const leer = () => datos ??= almacen.leer() ?? { origen: 'Del Sud', desde: DESDE, hasta: HASTA_RAPIDO, siguiente: DESDE, fecha: null, items: [] };
  const texto = it => { let t = textos.get(it); if (t === undefined) { t = norm(it[1]); textos.set(it, t); } return t; };
  const guardar = () => { leer().fecha = reloj().toISOString(); almacen.guardar(leer()); };

  const estado = () => {
    const d = leer();
    const total = d.hasta - d.desde + 1;
    const hechos = Math.min(total, Math.max(0, d.siguiente - d.desde));
    const prom = duraciones.length ? duraciones.reduce((a, b) => a + b, 0) / duraciones.length : null;
    const bloquesQueFaltan = Math.ceil((d.hasta - d.siguiente + 1) / lote);
    return {
      corriendo, desde: d.desde, hasta: d.hasta, siguiente: d.siguiente, productos: d.items.length, fecha: d.fecha, ultimoError,
      completo: d.siguiente > d.hasta, porcentaje: Math.round((hechos / total) * 100),
      minutosRestantes: corriendo && prom != null && bloquesQueFaltan > 0 ? Math.max(1, Math.round((bloquesQueFaltan * (prom + pausaMs)) / 60000)) : null,
    };
  };

  // Hasta 3 intentos por lote (esperando 5 y 15 s). Si DDS rechaza las credenciales o limita el uso, no se insiste.
  async function conReintentos(fn) {
    for (let intento = 1; ; intento++) {
      try { return await fn(); } catch (e) {
        if (/Credenciales|HTTP 4(01|03|29)/.test(e.message) || intento >= 3) throw e;
        await dormir(intento === 1 ? 5000 : 15000);
      }
    }
  }

  async function ejecutar(sitio) {
    const d = leer();
    try {
      const ses = await sesion(sitio);
      while (!parar && d.siguiente <= d.hasta) {
        const a = d.siguiente, b = Math.min(a + lote - 1, d.hasta);
        const t0 = Date.now();
        const materiales = await conReintentos(() => sitio.http.explorarMateriales(ses, a, b));
        d.items = d.items.filter(it => Number(it[0]) < a);              // si se repite un lote, se reemplaza (no se duplica)
        for (const m of materiales) d.items.push([m.codigo, m.nombre, m.estado]);
        d.siguiente = b + 1;
        duraciones.push(Date.now() - t0);
        guardar(); alCambiar();                                           // el progreso queda guardado lote a lote
        if (!parar && d.siguiente <= d.hasta) await dormir(pausaMs);
      }
    } catch (e) {
      ultimoError = String(e.message).split('\n')[0];
    } finally {
      guardar(); corriendo = false; alCambiar();
    }
  }

  return {
    estado,
    // hasta: último código a recorrer (por defecto 400.000; ampliable hasta 999.999). desdeCero: vuelve a empezar.
    iniciar({ sitios, hasta, desdeCero = false }) {
      if (corriendo) throw new Error('Ya hay una descarga en curso.');
      const sitio = sitios.find(s => s.http?.explorarMateriales && sitioConfigurado(s) && s.soloCodigos);
      if (!sitio) throw new Error('Hace falta Del Sud con la API oficial configurada (DELSUD_USER = número de cliente y DELSUD_PASS).');
      const d = leer();
      if (desdeCero) { d.items = []; d.siguiente = d.desde; }
      if (hasta) d.hasta = Math.min(HASTA_MAXIMO, Math.max(Number(hasta) || d.hasta, d.desde));
      if (d.siguiente > d.hasta) throw new Error('La descarga ya está completa. Para ampliarla elegí un rango mayor, o volvé a empezar desde cero.');
      corriendo = true; parar = false; ultimoError = null; duraciones = [];
      ejecutar(sitio); // en segundo plano: no se espera
      return estado();
    },
    detener() { parar = true; return estado(); },
    // Códigos de material de los productos cuyo nombre tiene TODAS las palabras buscadas (los que empiezan igual, primero).
    buscarCodigos(consulta, max = 20) {
      const palabras = norm(consulta).split(' ').filter(Boolean);
      if (!palabras.length) return [];
      const q = norm(consulta);
      const halladas = leer().items.filter(it => { const t = texto(it); return palabras.every(w => t.includes(w)); });
      return halladas.sort((a, b) => (texto(a).startsWith(q) ? 0 : 1) - (texto(b).startsWith(q) ? 0 : 1) || a[1].localeCompare(b[1])).slice(0, max).map(it => it[0]);
    },
    // Carga un catálogo desde un archivo (el que genera exportar()). Reemplaza el guardado. No se puede mientras se descarga.
    importar(archivo) {
      if (corriendo) throw new Error('Hay una descarga en curso: pausala antes de importar.');
      const lista = Array.isArray(archivo?.productos) ? archivo.productos : null;
      if (!lista) throw new Error('El archivo no tiene el formato esperado (falta la lista «productos»).');
      const vistos = new Set(), items = [];
      for (const p of lista) {
        const codigo = String(p?.codigo ?? '').replace(/^0+/, '').trim();
        const nombre = String(p?.nombre ?? '').trim();
        if (!/^\d{1,9}$/.test(codigo) || !nombre || vistos.has(codigo)) continue;
        vistos.add(codigo); items.push([codigo, nombre, String(p?.estado ?? '')]);
      }
      if (!items.length) throw new Error('El archivo no tiene productos válidos (cada uno necesita «codigo» y «nombre»).');
      const desde = Number(archivo.desde) || DESDE, hasta = Number(archivo.hasta) || HASTA_RAPIDO;
      datos = { origen: 'Del Sud', desde, hasta, siguiente: archivo.completo === false ? Math.min(hasta, Math.max(desde, Number(archivo.siguiente) || desde)) : hasta + 1, fecha: null, items };
      guardar(); alCambiar();
      return estado();
    },
    // El archivo JSON para descargar.
    exportar() {
      const d = leer();
      return { origen: d.origen, fecha: d.fecha, desde: d.desde, hasta: d.hasta, siguiente: d.siguiente, completo: d.siguiente > d.hasta,
        nota: 'codigo = código de material de DDS (sin ceros a la izquierda). La API no entrega códigos de barras por este camino.',
        productos: d.items.map(([codigo, nombre, estado]) => ({ codigo, nombre, estado })) };
    },
  };
}
