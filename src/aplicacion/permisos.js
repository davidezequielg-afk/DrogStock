// CAPA APLICACIÓN: permisos por rol, guardados para que sobrevivan a un reinicio.
import { PERMISOS, ROLES_CONFIGURABLES, permisosDe } from '../dominio/permisos.js';

export function crearPermisos(almacen) {
  const leer = () => almacen.leer() ?? {};
  return {
    // Permisos efectivos de un rol { pedir: true, ... }.
    de: rol => permisosDe(leer(), rol),
    // Todo lo configurable: { encargado: {...}, usuario: {...} }.
    todos: () => Object.fromEntries(ROLES_CONFIGURABLES.map(r => [r, permisosDe(leer(), r)])),
    // Cambia los permisos de un rol: solo se aceptan permisos conocidos con valor verdadero/falso.
    guardar(rol, cambios) {
      if (!ROLES_CONFIGURABLES.includes(rol)) throw new Error('Ese rol no se puede configurar (el administrador siempre puede todo).');
      const datos = leer();
      const nuevos = { ...permisosDe(datos, rol) };
      for (const p of PERMISOS) if (typeof cambios?.[p.id] === 'boolean') nuevos[p.id] = cambios[p.id];
      almacen.guardar({ ...datos, [rol]: nuevos });
      return nuevos;
    },
  };
}
