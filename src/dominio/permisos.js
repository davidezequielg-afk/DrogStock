// CAPA DOMINIO: qué puede hacer cada rol. El administrador siempre puede todo; para «encargado» y «usuario» el administrador
// elige, en la pestaña Administración, si pueden usar la lista de faltas. La lista de productos y los catálogos son SOLO del
// administrador (no se configuran).
export const PERMISOS = [
  { id: 'faltas', nombre: 'Lista de faltas', ayuda: 'Ve la pestaña «Lista de faltas»: importa el archivo de faltas y ve, en una línea por producto, en qué droguerías hay.' },
];
export const ROLES_CONFIGURABLES = ['encargado', 'usuario'];

const todos = valor => Object.fromEntries(PERMISOS.map(p => [p.id, valor]));
// Lo que tiene cada rol mientras el administrador no cambie nada.
export const PREDETERMINADOS = {
  encargado: todos(true),
  usuario: todos(false),
};

// Permisos de un rol: los guardados, completados con los predeterminados. admin: todo.
export function permisosDe(config, rol) {
  if (rol === 'admin') return todos(true);
  const base = PREDETERMINADOS[rol] ?? todos(false);
  const guardado = config?.[rol] ?? {};
  return Object.fromEntries(PERMISOS.map(p => [p.id, typeof guardado[p.id] === 'boolean' ? guardado[p.id] : base[p.id]]));
}
