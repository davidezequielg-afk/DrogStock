// CAPA DOMINIO: reglas puras de usuarios (nombre, clave y roles). No depende de nada externo.
//
// Roles: admin (todo, incluye crear usuarios, la lista de productos y la Administración) · encargado y usuario (por ahora iguales:
// la lista de faltas la usa cualquiera, con o sin usuario, y lo demás es solo del administrador).
export const ROLES = ['admin', 'encargado', 'usuario'];

const NOMBRE_USUARIO = /^[a-z0-9._-]{3,30}$/;

export const normalizarUsuario = u => String(u ?? '').trim().toLowerCase();

// Devuelven el mensaje de error (para mostrar tal cual) o null si está bien.
export const errorDeUsuario = usuario =>
  NOMBRE_USUARIO.test(usuario) ? null : 'El usuario debe tener entre 3 y 30 letras minúsculas, números, punto, guion o guion bajo.';
// La clave de cada usuario es un PIN de exactamente 4 números.
export const errorDeClave = clave =>
  typeof clave === 'string' && /^\d{4}$/.test(clave) ? null : 'La clave debe ser de 4 números (solo dígitos).';
