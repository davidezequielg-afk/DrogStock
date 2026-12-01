// Portal: Droguería del Sud. Se consulta SOLO con la API REST oficial (HTTP con Basic Auth, DELSUD_USER = número de cliente):
// https://www.delsud.com.ar/apis/ventas/obtenerStock. Es rápida y no tiene captcha ni ventana de inicio de sesión.
// Busca por código de barras o de material; para buscar por nombre se usa el catálogo propio (ver catalogo-dds.js).
import { MAX_RESULTADOS, esCodigo } from '../../dominio/resultado.js';

export const URL_API_OFICIAL = 'https://www.delsud.com.ar/apis/ventas/obtenerStock';

export function esApiOficial(sitio) {
  if (!sitio) return false;
  const url = String(sitio.url || '').toLowerCase();
  const user = String(sitio.user || '').trim();
  return url.includes('/apis/ventas/') || (user && !user.includes('@'));
}

// --- API Oficial DDS (Basic Auth) ------------------------------------------------------------------------

export function estadoDeStockApiOficial(estado) {
  const e = String(estado ?? '').trim().toUpperCase();
  if (e === 'C') return 'Poco stock';
  if (e === 'F' || e === 'N' || e === 'I') return 'Sin stock';
  if (e === '' || e === ' ') return 'Disponible';
  return 'Sin stock';
}

export function extraerProductosApiOficial(json) {
  return (json?.Materiales ?? [])
    .filter(m => m.EstadoMaterial !== 'I' && m.DescripcionMaterial)
    .map(m => ({
      nombre: String(m.DescripcionMaterial).trim(),
      stock: estadoDeStockApiOficial(m.EstadoMaterial),
      ...(m.CodigoBarra ? { ean: String(m.CodigoBarra).trim() } : {}),
      ...(m.CodigoMaterial ? { codigo: String(m.CodigoMaterial).trim() } : {}),
    }))
    .slice(0, MAX_RESULTADOS);
}

const URL_CATALOGO = 'https://www.delsud.com.ar/apis/ventas/obtenerCatalogoProductos';
const MSG_SOLO_CODIGOS = 'Del Sud (API oficial) solo busca por código de barras o de material. Para buscar por nombre se usa el catálogo de Del Sud descargado en la pestaña Productos, o pedile a DDS que habilite el catálogo de productos en tu cuenta.';

const cabeceras = ses => ({ Authorization: `Basic ${ses.auth}`, 'Content-Type': 'application/json', Accept: 'application/json' });

// HTTP 204 (sin resultados) y los cuerpos vacíos significan "no hay nada", no un error.
async function leerJson(res) {
  if (res.status === 204) return null;
  const texto = await res.text();
  return texto.trim() ? JSON.parse(texto) : null;
}

async function errorDeRespuesta(res) {
  if (res.status === 401 || res.status === 403) return new Error('Credenciales de Del Sud inválidas o sin permiso para esta consulta');
  const detalle = await res.text().then(t => { try { return JSON.parse(t).Message; } catch { return ''; } }).catch(() => '');
  return new Error(`Del Sud respondió HTTP ${res.status}${detalle ? `: ${detalle}` : ''}`);
}

// ObtenerStock acepta una lista de materiales por código de barras o de material (hasta 60 por llamada, probado).
async function stockApiOficial(ses, materiales) {
  const res = await fetch(ses.url, {
    method: 'POST', headers: cabeceras(ses),
    body: JSON.stringify({ Cliente: { NumeroCliente: ses.usuario }, Materiales: materiales }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok && res.status !== 204) throw await errorDeRespuesta(res);
  return extraerProductosApiOficial(await leerJson(res));
}

// ObtenerStock devuelve el nombre de cada material que existe aunque no se lo pida por nombre. Recorriendo un rango de
// códigos de material (hasta 5000 por consulta, probado) se obtiene la lista de productos de Del Sud: [{ codigo, nombre, estado }].
// No trae el código de barras (la API solo lo devuelve si se consulta por él). Los inexistentes ("I") se descartan.
export function extraerMateriales(json) {
  return (json?.Materiales ?? [])
    .filter(m => m.EstadoMaterial !== 'I' && m.DescripcionMaterial && m.CodigoMaterial)
    .map(m => ({ codigo: String(m.CodigoMaterial).trim().replace(/^0+/, ''), nombre: String(m.DescripcionMaterial).trim(), estado: estadoDeStockApiOficial(m.EstadoMaterial) }));
}

// Estado de VARIOS productos en UNA sola llamada: la API acepta miles de materiales por consulta. `codigos` mezcla códigos de
// barras (8 a 13 dígitos) y de material (6 dígitos). Es lo que se usa al buscar por nombre con el catálogo local.
async function buscarCodigos(ses, codigos) {
  if (!ses?.oficial) throw new Error('Consultar varios códigos requiere la API oficial de Del Sud.');
  const lista = [...new Set(codigos.map(c => String(c).trim()).filter(Boolean))].slice(0, 500);
  if (!lista.length) return [];
  return stockApiOficial(ses, lista.map(c => (/^\d{8,13}$/.test(c) ? { CodigoBarra: c } : { CodigoMaterial: c })));
}

async function explorarMateriales(ses, desde, hasta) {
  if (!ses?.oficial) throw new Error('Recorrer los códigos de material requiere la API oficial de Del Sud (número de cliente y clave).');
  if (!(hasta >= desde) || hasta - desde >= 5000) throw new Error('El rango debe tener entre 1 y 5000 códigos.');
  const materiales = Array.from({ length: hasta - desde + 1 }, (_, i) => ({ CodigoMaterial: String(desde + i) }));
  const res = await fetch(ses.url, {
    method: 'POST', headers: cabeceras(ses),
    body: JSON.stringify({ Cliente: { NumeroCliente: ses.usuario }, Materiales: materiales }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok && res.status !== 204) throw await errorDeRespuesta(res);
  return extraerMateriales(await leerJson(res));
}

// --- Catálogo de productos (ObtenerCatalogoProductos): permite buscar por NOMBRE -----------------------------
// La API de stock solo entiende códigos. El catálogo trae todos los productos (1000 por página) con su nombre y
// códigos de barras; se guarda en memoria y se busca ahí. Requiere que DDS lo habilite en la cuenta: sin permiso
// responde 403 y se deja de intentar por unas horas.

export function extraerCatalogo(json) {
  return (json?.Productos ?? []).map(p => ({
    c: String(p.CodigoMaterialDDS ?? '').trim(),
    n: String(p.Descripcion ?? '').trim(),
    e: (p.CodigosBarra ?? []).map(b => String(b.EAN ?? '').trim()).filter(Boolean),
  })).filter(p => p.c && p.n);
}

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Todas las palabras de la búsqueda deben estar en el nombre; primero los que empiezan con la búsqueda.
export function filtrarCatalogoDds(catalogo, consulta, max = MAX_RESULTADOS) {
  const palabras = norm(consulta).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  const q = norm(consulta).trim();
  return catalogo
    .filter(p => { const n = (p._n ??= norm(p.n)); return palabras.every(w => n.includes(w)); })
    .sort((a, b) => (norm(a.n).startsWith(q) ? 0 : 1) - (norm(b.n).startsWith(q) ? 0 : 1) || a.n.localeCompare(b.n))
    .slice(0, max);
}

const CATALOGO_VIGENCIA_MS = 12 * 60 * 60 * 1000;
const SIN_PERMISO_REINTENTO_MS = 6 * 60 * 60 * 1000;
let catalogoCache = null; // { ts, promesa } | { sinPermiso: ts }
export const reiniciarCatalogoDds = () => { catalogoCache = null; };

async function paginaCatalogo(ses, pagina) {
  const res = await fetch(URL_CATALOGO, {
    method: 'POST', headers: cabeceras(ses), body: JSON.stringify({ Pagina: String(pagina) }), signal: AbortSignal.timeout(60000),
  });
  if (res.status === 403) throw Object.assign(new Error('Sin permiso para el catálogo'), { sinPermiso: true });
  if (!res.ok && res.status !== 204) throw await errorDeRespuesta(res);
  return { productos: extraerCatalogo(await leerJson(res)), ultima: Number(res.headers.get('last-page')) || 1 };
}

// Devuelve el catálogo o null si la cuenta no tiene permiso para pedirlo.
async function catalogoDds(ses) {
  const c = catalogoCache;
  if (c?.promesa && Date.now() - c.ts < CATALOGO_VIGENCIA_MS) return c.promesa;
  if (c?.sinPermiso && Date.now() - c.sinPermiso < SIN_PERMISO_REINTENTO_MS) return null;
  const promesa = (async () => {
    const primera = await paginaCatalogo(ses, 1);
    const todos = [...primera.productos];
    // Cada página se pide UNA vez (el servicio limita repetir la misma página), una a una y con tope por seguridad.
    for (let p = 2; p <= Math.min(primera.ultima, 300); p++) todos.push(...(await paginaCatalogo(ses, p)).productos);
    return todos;
  })();
  catalogoCache = { ts: Date.now(), promesa };
  try { return await promesa; } catch (e) {
    catalogoCache = e.sinPermiso ? { sinPermiso: Date.now() } : null;
    if (e.sinPermiso) return null;
    throw e;
  }
}

async function buscarApiOficial(ses, consulta) {
  const q = String(consulta ?? '').trim();
  if (!q) return [];
  if (esCodigo(q)) return stockApiOficial(ses, [{ CodigoBarra: q }, { CodigoMaterial: q }]);

  // Por nombre: la API de stock no lo admite. Con permiso de catálogo se busca ahí; si no, se avisa (soloCodigos
  // permite que la aplicación pruebe con los códigos de barras que encontraron las otras droguerías).
  const catalogo = await catalogoDds(ses);
  if (!catalogo) throw Object.assign(new Error(MSG_SOLO_CODIGOS), { soloCodigos: true });
  const candidatos = filtrarCatalogoDds(catalogo, q);
  if (!candidatos.length) return [];
  const productos = await stockApiOficial(ses, candidatos.map(c => ({ CodigoMaterial: c.c })));
  const porCodigo = new Map(candidatos.map(c => [c.c, c]));
  return productos.map(p => { const barra = porCodigo.get(p.codigo)?.e[0]; return barra && !p.ean ? { ...p, ean: barra } : p; });
}

// --- Interfaz unificada ----------------------------------------------------------------------------------

export function crearPortalDelsud() {
  async function login(sitio) {
    if (!esApiOficial(sitio)) throw new Error('Del Sud funciona solo con la API oficial: DELSUD_USER tiene que ser el número de cliente (sin @) y DELSUD_PASS la clave de la API.');
    const usuario = String(sitio.user || '').trim();
    const clave = String(sitio.pass || '').trim();
    return {
      oficial: true,
      auth: Buffer.from(`${usuario}:${clave}`).toString('base64'),
      usuario,
      url: (sitio.url && sitio.url.includes('/apis/ventas/')) ? sitio.url : URL_API_OFICIAL,
    };
  }

  return {
    id: 'delsud',
    nombre: 'Droguería del Sud',
    // La API oficial solo busca por código; la aplicación usa el catálogo propio y los códigos de otras droguerías para los nombres.
    soloCodigos: () => true,
    http: { login, buscar: buscarApiOficial, buscarCodigos, explorarMateriales },
  };
}

export const delsud = crearPortalDelsud();
