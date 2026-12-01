// Portal: Suizo Argentina. Consulta por HTTP directo (rápido, sin navegador).
import { SesionHttp, limpiarHtml } from '../http/sesion-http.js';
import { esCodigo, MAX_RESULTADOS } from '../../dominio/resultado.js';

// La búsqueda de Suizo es un formulario POST a /stock.
// modo 'empieza' usa el campo «empieza con» del portal (para traer primero lo que EMPIEZA con lo escrito).
export function formularioBusqueda(consulta, modo = 'contiene') {
  return esCodigo(consulta)
    ? { 'buscar[codigo]': consulta, 'buscar[tipo_codigo]': '0', 'buscar[tipo_busqueda]': 'codigo', buscarbtn: 'Buscar' }
    : {
        'buscar[contiene]': modo === 'empieza' ? '' : consulta, 'buscar[empieza_con]': modo === 'empieza' ? consulta : '', 'buscar[laboratorio]': '',
        'buscar[rubro_especialidades]': '1', 'buscar[rubro_perfumeria]': '1',
        'buscar[tipo_busqueda]': 'palabra', buscarbtn: 'Buscar',
      };
}

// Suizo informa Si / Pocos / No. Se muestra igual que en las demás droguerías (Disponible / Sin stock), y el estado
// intermedio que solo tiene Suizo queda como "Poco stock". Un valor desconocido se deja tal cual.
export function estadoDeStock(texto) {
  const s = String(texto ?? '').trim().toLowerCase();
  if (s === 'si' || s === 'sí') return 'Disponible';
  if (s === 'no') return 'Sin stock';
  if (s === 'poco' || s === 'pocos') return 'Poco stock';
  return String(texto ?? '').trim();
}

// Lee la tabla de resultados (#tbl-art). La 7ª columna es "Stock" (Si / Pocos / No).
export function extraerProductos(html) {
  const cuerpo = html.match(/<tbody id="tbl-art">([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const out = [];
  for (const fila of cuerpo.split(/<tr\b/).slice(1)) {
    const nombre = fila.match(/verArticuloDetalle[^"]*"[^>]*>([^<]*)<\/a>/)?.[1]
      ?? fila.match(/<center><b>([^<]*)<\/b><\/center>/)?.[1]; // sin link (ej. sin stock): nombre del tooltip
    const tds = [...fila.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m => limpiarHtml(m[1]));
    if (nombre) out.push({ nombre: limpiarHtml(nombre), stock: estadoDeStock(tds[6]) });
  }
  return out.slice(0, MAX_RESULTADOS);
}

async function login(sitio) {
  const ses = new SesionHttp();
  const { url, html } = await ses.pedir(sitio.url);
  const csrf = html.match(/name="csrf"\s+value="([^"]*)"/)?.[1] ?? '';
  const r = await ses.pedir(new URL('/login/logear', url).href, {
    metodo: 'POST',
    form: { user: sitio.user, pass: sitio.pass, csrf, admin: 'INGRESAR', redir: '', w: '1280', h: '720' },
  });
  if (/name="pass"/.test(r.html)) throw new Error('El login falló: revisá usuario y contraseña en .env');
  ses.base = r.url;
  return ses;
}

async function pedirProductos(ses, form) {
  const { html } = await ses.pedir(new URL('/stock', ses.base).href, { metodo: 'POST', form });
  if (/name="pass"/.test(html)) throw new Error('La sesión se cerró');
  return extraerProductos(html);
}

const sinTildes = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Une los resultados: primero los que EMPIEZAN con lo escrito y después los demás (sin repetir), hasta MAX_RESULTADOS.
export function unirResultados(empiezan, contienen, consulta) {
  const q = sinTildes(consulta);
  const vistos = new Set();
  const out = [];
  for (const p of [...empiezan.filter(p => sinTildes(p.nombre).startsWith(q)), ...contienen]) {
    const k = sinTildes(p.nombre);
    if (vistos.has(k)) continue;
    vistos.add(k); out.push(p);
  }
  return out.slice(0, MAX_RESULTADOS);
}

// Suizo devuelve solo los primeros resultados y en orden alfabético: buscando «lot» salían antes «AUSTRALIAN GOLD LOTION…» y lo
// que EMPIEZA con «lot» (LOTRIAL…) quedaba afuera. Por eso se piden dos búsquedas: «empieza con» y «contiene», y se muestran primero
// las que empiezan.
async function buscar(ses, consulta) {
  const q = String(consulta ?? '').trim();
  if (esCodigo(q)) return pedirProductos(ses, formularioBusqueda(q));
  const [empiezan, contienen] = await Promise.all([
    pedirProductos(ses, formularioBusqueda(q, 'empieza')).catch(e => { if (/sesión/i.test(e.message)) throw e; return []; }),  // si esa búsqueda falla, se sigue con la otra
    pedirProductos(ses, formularioBusqueda(q)),
  ]);
  return unirResultados(empiezan, contienen, q);
}

export const suizo = {
  id: 'suizo',
  nombre: 'Suizo Argentina',
  urlPredeterminada: 'https://web1.suizoargentina.com/login', // si SUIZO_URL queda vacía en el .env
  http: { login, buscar },
};
