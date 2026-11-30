// CAPA INTERFACES (web): sesiones de usuario por cookie y límite de intentos de login.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { entorno } from '../../config/entorno.js';

const igual = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Clave compartida opcional para ver la pantalla (Basic Auth). Sin ACCESO_CLAVE no se pide nada.
export function autorizado(req, { usuario = entorno.accesoUsuario, clave = entorno.accesoClave } = {}) {
  if (!clave) return true;
  const cred = Buffer.from((req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString();
  const i = cred.indexOf(':');
  if (i < 0) return false;
  // Se evalúan ambos para no revelar por tiempo cuál de los dos falló.
  const usuarioOk = igual(cred.slice(0, i), usuario);
  const claveOk = igual(cred.slice(i + 1), clave);
  return usuarioOk && claveOk;
}

const COOKIE = 'sesion';
export const DURACION_MS = 12 * 60 * 60 * 1000;

export function crearSesiones({ reloj = Date.now } = {}) {
  const activas = new Map(); // token -> { usuario, vence }
  return {
    crear(usuario) {
      const token = randomBytes(32).toString('hex');
      activas.set(token, { usuario, vence: reloj() + DURACION_MS });
      return token;
    },
    // Nombre de usuario de la sesión, o null si no existe o venció.
    usuarioDe(token) {
      const s = activas.get(token);
      if (!s) return null;
      if (s.vence < reloj()) { activas.delete(token); return null; }
      return s.usuario;
    },
    cerrar(token) { activas.delete(token); },
    // Al cambiarle el nombre a un usuario, sus sesiones abiertas siguen funcionando con el nombre nuevo.
    renombrar(viejo, nuevo) { for (const s of activas.values()) if (s.usuario === viejo) s.usuario = nuevo; },
    // Cierra todas las sesiones de un usuario (al desactivarlo o cambiarle la clave).
    cerrarDe(usuario) { for (const [t, s] of activas) if (s.usuario === usuario) activas.delete(t); },
  };
}

export function tokenDe(req) {
  const m = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(`${COOKIE}=`));
  return m ? m.slice(COOKIE.length + 1) : '';
}

// Detrás de un proxy con https (Caddy, Cloudflare, Render…) hay que activar TRUST_PROXY=1: así se usa la IP real del
// visitante (para el límite de intentos), se sabe que la conexión es https y la cookie sale marcada «Secure».
export const confiaEnProxy = () => /^(1|true|si|sí)$/i.test(process.env.TRUST_PROXY || '');
export const ipDe = (req, confiar = confiaEnProxy()) =>
  (confiar && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
export const esHttps = (req, confiar = confiaEnProxy()) =>
  Boolean(req.socket.encrypted) || (confiar && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');

export const cookieSesion = (token, seguro = false) =>
  `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DURACION_MS / 1000}${seguro ? '; Secure' : ''}`;
export const cookieBorrada = `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

// Defensa contra pedidos enviados desde otra página: si el navegador manda Origin, debe ser este mismo servidor.
export function mismoOrigen(req, confiar = confiaEnProxy()) {
  const origen = req.headers.origin;
  if (!origen) return true;
  const host = (confiar && req.headers['x-forwarded-host']) || req.headers.host;
  try { return new URL(origen).host === String(host).split(',')[0].trim(); } catch { return false; }
}

// Tras 5 fallos seguidos desde la misma IP con el mismo usuario, se bloquea un minuto.
export function crearLimite({ intentos = 5, ventanaMs = 60_000, reloj = Date.now } = {}) {
  const fallos = new Map(); // clave -> { n, desde }
  const vigente = k => { const f = fallos.get(k); if (f && reloj() - f.desde > ventanaMs) fallos.delete(k); return fallos.get(k); };
  return {
    bloqueado: k => (vigente(k)?.n ?? 0) >= intentos,
    fallo(k) { const f = vigente(k); if (f) f.n++; else fallos.set(k, { n: 1, desde: reloj() }); },
    ok: k => fallos.delete(k),
  };
}
