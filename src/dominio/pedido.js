// CAPA DOMINIO: reglas puras de usuarios y pedidos. No depende de nada externo.
//
// Un pedido es una SOLICITUD: la app no envía nada a las droguerías. Un usuario pide, y un admin/encargado
// revisa quién lo hizo, exporta el archivo de pedido de cada droguería y lo termina en el portal.
// Estados por droguería: pendiente → en_carrito (cargado a mano en el portal) → enviado (o rechazado).

// Roles: admin (todo, incluye crear usuarios) · encargado (revisa y resuelve pedidos) · usuario (solo pide).
import { normalizarEan } from './exportacion.js';

export const ROLES = ['admin', 'encargado', 'usuario'];
export const puedeResolver = rol => rol === 'admin' || rol === 'encargado';
export const ESTADOS = ['pendiente', 'en_carrito', 'enviado', 'rechazado'];
export const MAX_ITEMS = 500;
export const MAX_CANTIDAD = 999;

const NOMBRE_USUARIO = /^[a-z0-9._-]{3,30}$/;

export const normalizarUsuario = u => String(u ?? '').trim().toLowerCase();

// Devuelven el mensaje de error (para mostrar tal cual) o null si está bien.
export const errorDeUsuario = usuario =>
  NOMBRE_USUARIO.test(usuario) ? null : 'El usuario debe tener entre 3 y 30 letras minúsculas, números, punto, guion o guion bajo.';
// La clave de cada usuario es un PIN de exactamente 4 números.
export const errorDeClave = clave =>
  typeof clave === 'string' && /^\d{4}$/.test(clave) ? null : 'La clave debe ser de 4 números (solo dígitos).';

// Limpia los renglones: descarta los inválidos y falla si no queda ninguno.
// Cada renglón: { drogueria, nombre, cantidad, ean?, stock? }. Los repetidos (misma droguería y mismo código de
// barras, o mismo nombre si no tienen código) se suman.
export function normalizarItems(items) {
  if (!Array.isArray(items)) throw new Error('El pedido no tiene productos.');
  const juntos = new Map();
  for (const it of items) {
    const drogueria = String(it?.drogueria ?? '').trim();
    const nombre = String(it?.nombre ?? '').trim().slice(0, 200);
    const cantidad = Number(it?.cantidad);
    const ean = normalizarEan(it?.ean) ?? undefined; // código de barras (lo piden los archivos de exportación)
    const stock = it?.stock == null ? undefined : String(it.stock).trim().slice(0, 40); // stock visto al pedir
    if (!drogueria || !nombre || nombre === '-') continue;
    if (!Number.isInteger(cantidad) || cantidad < 1) continue;
    // Con código de barras se distingue por código (hay productos distintos con el mismo nombre recortado); si no, por nombre.
    const clave = `${drogueria}\u0000${ean ?? nombre}`;
    const previo = juntos.get(clave);
    if (previo) previo.cantidad = Math.min(MAX_CANTIDAD, previo.cantidad + cantidad);
    else juntos.set(clave, { drogueria, nombre, cantidad: Math.min(MAX_CANTIDAD, cantidad), ...(ean && { ean }), ...(stock && { stock }) });
  }
  if (!juntos.size) throw new Error('El pedido no tiene productos válidos.');
  if (juntos.size > MAX_ITEMS) throw new Error(`Un pedido admite hasta ${MAX_ITEMS} productos.`);
  return [...juntos.values()];
}

export const drogueriasDe = items => [...new Set(items.map(i => i.drogueria))];
