// CAPA APLICACIÓN: usuarios y claves. Las claves se guardan con scrypt (nunca en texto plano).
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ROLES, normalizarUsuario, errorDeUsuario, errorDeClave } from '../dominio/usuario.js';

const derivar = promisify(scrypt);

export async function hashClave(clave, sal = randomBytes(16)) {
  const h = await derivar(clave, sal, 32);
  return `scrypt$${sal.toString('hex')}$${h.toString('hex')}`;
}

export async function claveCorrecta(clave, guardado) {
  const [alg, sal, hash] = String(guardado ?? '').split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'hex');
  const h = await derivar(clave, Buffer.from(sal, 'hex'), esperado.length);
  return timingSafeEqual(h, esperado);
}

// Una cuenta de la versión anterior tenía una clave más larga (6 números) y no tiene este marcador. Se la pasa sola
// al formato actual (4 números) la primera vez que entra, sin que nadie tenga que cambiarla a mano.
const FORMATO = 'pin4';

// ¿La clave guardada es `inicio` seguida de dos dígitos cualquiera? Prueba las 100 posibilidades (00 a 99): es la
// forma de reconocer "la clave sin sus últimos 2 números" cuando solo se guarda su hash, que no se puede recortar.
async function esInicioDeClave(inicio, guardado) {
  const [alg, sal, hash] = String(guardado ?? '').split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'hex');
  const salBuf = Buffer.from(sal, 'hex');
  const intentos = await Promise.all(Array.from({ length: 100 }, async (_, i) =>
    timingSafeEqual(await derivar(inicio + String(i).padStart(2, '0'), salBuf, esperado.length), esperado)));
  return intentos.some(Boolean);
}

const publico = u => ({ usuario: u.usuario, rol: u.rol, activo: u.activo, creado: u.creado });
// Hash falso: verificar() tarda lo mismo exista o no el usuario.
const FALSO = 'scrypt$00000000000000000000000000000000$' + '00'.repeat(32);

export function crearUsuarios(almacen) {
  const leer = () => almacen.leer()?.usuarios ?? [];
  const guardar = usuarios => almacen.guardar({ usuarios });
  const buscar = (lista, nombre) => lista.find(u => u.usuario === normalizarUsuario(nombre));
  const adminsActivos = lista => lista.filter(u => u.rol === 'admin' && u.activo).length;

  return {
    hayUsuarios: () => leer().length > 0,
    listar: () => leer().map(publico),

    async crear({ usuario, clave, rol = 'usuario' }) {
      const nombre = normalizarUsuario(usuario);
      const problema = errorDeUsuario(nombre) || errorDeClave(clave);
      if (problema) throw new Error(problema);
      if (!ROLES.includes(rol)) throw new Error('Rol inválido.');
      const lista = leer();
      if (buscar(lista, nombre)) throw new Error('Ese usuario ya existe.');
      const nuevo = { usuario: nombre, rol, activo: true, clave: await hashClave(clave), formato: FORMATO, creado: new Date().toISOString() };
      guardar([...lista, nuevo]);
      return publico(nuevo);
    },

    // { usuario, rol } si las credenciales son correctas y el usuario está activo; si no, null.
    //
    // Cuentas de la versión anterior (sin `formato`), con clave de 6 números: entran escribiendo la clave de siempre o
    // solo sus primeros 4 números (sin los últimos 2); en cualquiera de los dos casos pasan a tener esa clave de 4.
    async verificar(usuario, clave) {
      const c = String(clave ?? '');
      const u = buscar(leer(), usuario);
      let ok = await claveCorrecta(c, u?.clave ?? FALSO);
      let nuevaClave = null;
      if (u && !u.formato) {
        if (!ok && /^\d{4}$/.test(c)) { ok = await esInicioDeClave(c, u.clave); if (ok) nuevaClave = c; }
        else if (ok && /^\d{6}$/.test(c)) nuevaClave = c.slice(0, 4);
        else if (ok && /^\d{4}$/.test(c)) nuevaClave = c;
        // una clave vieja que no es de 6 números sigue sirviendo tal cual; el administrador puede cambiarla
      }
      if (!(u && ok && u.activo)) return null;
      if (nuevaClave) {
        const hash = await hashClave(nuevaClave);
        const lista = leer(); // se vuelve a leer: pudo cambiar algo mientras se calculaba
        const actual = buscar(lista, usuario);
        if (actual) { actual.clave = hash; actual.formato = FORMATO; guardar(lista); }
      }
      return { usuario: u.usuario, rol: u.rol };
    },

    // Estado actual de un usuario (para que un usuario desactivado pierda el acceso al instante).
    obtener(usuario) {
      const u = buscar(leer(), usuario);
      return u?.activo ? { usuario: u.usuario, rol: u.rol } : null;
    },

    async cambiarClave(usuario, clave) {
      const problema = errorDeClave(clave);
      if (problema) throw new Error(problema);
      const lista = leer();
      const u = buscar(lista, usuario);
      if (!u) throw new Error('El usuario no existe.');
      u.clave = await hashClave(clave);
      u.formato = FORMATO;
      guardar(lista);
    },

    // Cambia el nombre de usuario (la clave y el rol se conservan).
    renombrar(usuario, nuevo) {
      const lista = leer();
      const u = buscar(lista, usuario);
      if (!u) throw new Error('El usuario no existe.');
      const nombre = normalizarUsuario(nuevo);
      const problema = errorDeUsuario(nombre);
      if (problema) throw new Error(problema);
      if (nombre === u.usuario) return u.usuario;
      if (buscar(lista, nombre)) throw new Error('Ese usuario ya existe.');
      u.usuario = nombre;
      guardar(lista);
      return nombre;
    },

    eliminar(usuario) {
      const lista = leer();
      const u = buscar(lista, usuario);
      if (!u) throw new Error('El usuario no existe.');
      if (u.rol === 'admin' && u.activo && adminsActivos(lista) === 1) throw new Error('No se puede eliminar al único administrador.');
      guardar(lista.filter(x => x !== u));
    },

    setActivo(usuario, activo) {
      const lista = leer();
      const u = buscar(lista, usuario);
      if (!u) throw new Error('El usuario no existe.');
      if (!activo && u.rol === 'admin' && u.activo && adminsActivos(lista) === 1) {
        throw new Error('No se puede desactivar al único administrador.');
      }
      u.activo = Boolean(activo);
      guardar(lista);
    },
  };
}
