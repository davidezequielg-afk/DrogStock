// Portal: Asoprofarma. Su login usa reCAPTCHA, así que el INICIO DE SESIÓN lo hace una ventana de navegador real
// (login-con-ventana.js): una persona entra a mano (scripts\abrir-asoprofarma.bat) o, con AUTOLOGIN_MANUAL=true, la app
// hace UN intento con el .env. Con la sesión iniciada, las búsquedas van DIRECTO a su API por HTTP:
//   1. GET  /api/producto         -> catálogo completo (~27.000 productos), se guarda 30 min en memoria
//   2. POST /api/producto/precio  -> stock por troquel de los productos encontrados
// No se evade ninguna verificación.
import { MAX_RESULTADOS, esCodigo } from '../../dominio/resultado.js';
import { normalizarEan } from '../../dominio/codigo-barras.js';
import { crearLoginConVentana } from '../navegador/login-con-ventana.js';
import { limpiarPerfil } from '../navegador/sesion-manual.js';
import { renovarToken } from '../oidc/renovacion.js';
import { crearLoginRenovable } from '../oidc/login-renovable.js';

const APP = 'https://socios-ng.asoprofarma.com.ar';
const API = 'https://starhopper.asoprofarma.com.ar/api';
const TOKEN_ENDPOINT = 'https://id.asoprofarma.com.ar/connect/token';
const CATALOGO_VIGENCIA_MS = 30 * 60 * 1000;

// --- Reglas puras (con pruebas) -------------------------------------------------------------------------

export const normalizar = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Búsqueda como la de la pantalla: por código (troquel o código de barras) o por todas las palabras del nombre.
export function filtrarCatalogo(catalogo, consulta, max = MAX_RESULTADOS) {
  const q = consulta.trim();
  if (esCodigo(q)) return catalogo.filter(p => p.t === Number(q) || p.cb === q || p.cb1 === q).slice(0, max);
  const palabras = normalizar(q).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  const enNombre = p => { const n = (p._nom ??= normalizar(p.n)); return palabras.every(w => n.includes(w)); };
  const q1 = normalizar(q).replace(/\s+/g, ' ');
  const rango = p => (p._nom ??= normalizar(p.n)).startsWith(q1) ? 0 : enNombre(p) ? 1 : 2;
  return catalogo
    .filter(p => { const txt = (p._txt ??= normalizar(`${p.n} ${p.d ?? ''}`)); return palabras.every(w => txt.includes(w)); })
    // primero los que EMPIEZAN con lo escrito; luego los que tienen todas las palabras en el nombre; luego los que las tienen en nombre + presentación
    .sort((a, b) => rango(a) - rango(b) || a.n.localeCompare(b.n))
    .slice(0, max);
}

// Código de stock de la API (verificado contra la columna "Stock" de la pantalla): 2 = Normal, 1 = Falta.
export function estadoDeStock(codigo) {
  if (codigo === 2) return 'Disponible';
  if (codigo === 1) return 'Sin stock';
  return codigo == null ? 'Sin dato' : `Stock código ${codigo}`;
}

export function combinar(candidatos, precios) {
  const stock = new Map((precios ?? []).map(p => [p.troquel, p.stock]));
  return candidatos.map(p => ({ nombre: p.n.trim(), stock: estadoDeStock(stock.get(p.t)), ...(normalizarEan(p.cb || p.cb1) && { ean: normalizarEan(p.cb || p.cb1) }) }));
}

// --- Sesión (token OIDC guardado por la propia aplicación en localStorage) ------------------------------

// Lee la sesión OIDC que guarda la propia aplicación, con lo necesario para renovarla después por HTTP.
const leerOidc = page => page.evaluate(() => {
  const k = Object.keys(localStorage).find(x => x.startsWith('oidc.user:'));
  if (!k) return null;
  try {
    const u = JSON.parse(localStorage.getItem(k));
    const m = /^oidc\.user:https?:\/\/[^:]+(?::\d+)?:(.+)$/.exec(k);
    return { token: u.access_token, exp: u.expires_at * 1000, refresh: u.refresh_token, scope: u.scope, clientId: m?.[1], ua: navigator.userAgent };
  } catch { return null; }
}).catch(() => null); // si la página navega justo en ese momento, se reintenta

// Espera lo PRIMERO que aparezca: sesión en la aplicación o el formulario de login.
async function estadoSesion(page, timeoutMs = 15000) {
  const hasta = Date.now() + timeoutMs;
  while (Date.now() < hasta) {
    if (await page.locator('#Password').isVisible().catch(() => false)) return 'fuera';
    if (new URL(page.url()).host.startsWith('socios-ng.') && await leerOidc(page)) return 'dentro';
    await page.waitForTimeout(150);
  }
  return 'desconocido';
}

// Los tokens duran pocos minutos: si el actual está por vencer se espera a que la aplicación lo renueve sola.
async function leerToken(page) {
  for (let i = 0; i < 60; i++) {
    const t = await leerOidc(page);
    if (t?.token && t.exp > Date.now() + 90_000) {
      // Se detiene la aplicación de la pestaña: si siguiera corriendo renovaría el token de renovación por su cuenta
      // y dejaría sin efecto el que acabamos de leer (cada renovación anula el anterior).
      await page.goto('about:blank').catch(() => {});
      return t;
    }
    await page.waitForTimeout(150);
  }
  return null;
}

// UN solo intento de entrar con las credenciales del .env, desde el formulario de login ya cargado.
async function iniciarSesion(page, sitio) {
  await page.locator('#Username').fill(sitio.user);
  await page.locator('#Password').fill(sitio.pass);
  await page.getByRole('button', { name: /^entrar$/i }).click();
  const hasta = Date.now() + 25000;
  while (Date.now() < hasta) {
    if (new URL(page.url()).host.startsWith('socios-ng.') && await leerOidc(page)) return true;
    if (await page.getByText(/incorrect|inv[aá]lid|no es v[aá]lid/i).first().isVisible().catch(() => false)) return false;
    await page.waitForTimeout(200);
  }
  return false;
}

// Para entrar automáticamente se parte de un perfil limpio (ver limpiarPerfil): así el token que se lee es el recién emitido.
const loginConVentana = crearLoginConVentana({ estadoSesion, leerToken, iniciarSesion, antesDeAbrir: limpiarPerfil });

// Sesión sin navegador: el token de renovación guardado se canjea por HTTP; la ventana solo se usa para el login.
const login = crearLoginRenovable({
  id: 'asoprofarma',
  loginConVentana,
  renovar: g => renovarToken({ endpoint: TOKEN_ENDPOINT, clientId: g.clientId, refreshToken: g.refresh, scope: g.scope, userAgent: g.ua }),
});

// --- Búsqueda -------------------------------------------------------------------------------------------

let catalogoCache = null; // { ts, promesa }

async function pedir(ses, ruta, opciones = {}) {
  const r = await fetch(API + ruta, {
    ...opciones,
    headers: { Authorization: `Bearer ${ses.token}`, Accept: 'application/json', ...opciones.headers },
    signal: AbortSignal.timeout(30000),
  });
  if (r.status === 401 || r.status === 403) throw new Error('Sesión de Asoprofarma vencida');
  if (!r.ok) throw new Error(`Asoprofarma respondió ${r.status}`);
  return r.json();
}

function catalogo(ses) {
  if (catalogoCache && Date.now() - catalogoCache.ts < CATALOGO_VIGENCIA_MS) return catalogoCache.promesa;
  const promesa = pedir(ses, '/producto');
  catalogoCache = { ts: Date.now(), promesa };
  promesa.catch(() => { catalogoCache = null; });
  return promesa;
}

async function buscar(ses, consulta) {
  const candidatos = filtrarCatalogo(await catalogo(ses), consulta);
  if (!candidatos.length) return [];
  const precios = await pedir(ses, '/producto/precio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // "busqueda" es obligatorio: sección 1 = productos, y el texto buscado tal como lo manda la pantalla.
    body: JSON.stringify({
      items: candidatos.map(p => ({ troquel: p.t, comboId: 0, ofertaId: 0 })),
      busqueda: { seccion: 1, valor: `${consulta.trim()}*` },
    }),
  });
  return combinar(candidatos, precios);
}

// Catálogo completo para la lista de consulta: [{ ean, nombre }] (cada producto puede tener dos códigos de barras).
async function catalogoProductos(ses) {
  const porEan = new Map();
  for (const p of await catalogo(ses)) {
    const nombre = String(p.n ?? '').trim();
    if (!nombre) continue;
    for (const c of [p.cb, p.cb1]) { const ean = normalizarEan(c); if (ean && !porEan.has(ean)) porEan.set(ean, nombre); }
  }
  return [...porEan].map(([ean, nombre]) => ({ ean, nombre }));
}

export const asoprofarma = {
  id: 'asoprofarma',
  nombre: 'Asoprofarma',
  manual: true, // las credenciales del .env son opcionales (la sesión puede iniciarla una persona)
  urlPredeterminada: 'https://id.asoprofarma.com.ar/login', // página de login (la indicó el dueño); se usa si ASOPROFARMA_URL queda vacía en el .env
  urlInicio: APP + '/', // la aplicación está en otro dominio que el login (id.asoprofarma.com.ar)
  http: { login, buscar, catalogoProductos },
};
