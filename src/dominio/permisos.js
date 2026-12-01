// CAPA DOMINIO: qué puede hacer cada rol. El administrador siempre puede todo; para «encargado» y «usuario»
// el administrador elige, permiso por permiso, qué tienen habilitado (pestaña Administración).
export const PERMISOS = [
  { id: 'pedir', nombre: 'Hacer pedidos', ayuda: 'Ve la pestaña «Mi pedido» y el botón «+ Pedir» en el stock.' },
  { id: 'verTodos', nombre: 'Ver los pedidos de todos', ayuda: 'Ve los pedidos de todos los usuarios y quién los pidió (si no, solo ve los suyos).' },
  { id: 'resolver', nombre: 'Marcar pedidos como cargados, enviados o rechazados', ayuda: 'Resuelve cada droguería de un pedido.' },
  { id: 'exportar', nombre: 'Exportar e importar archivos de pedido', ayuda: 'Archivos en el formato de cada droguería, y «Ver stock ahora» en un pedido.' },
  { id: 'verFaltantes', nombre: 'Ver los productos en falta (solo mirar)', ayuda: 'Ve la sección «Productos en falta» con la disponibilidad de cada uno, sin poder consultarlos ni cambiarlos.' },
  { id: 'faltantes', nombre: 'Gestionar los productos en falta', ayuda: 'Además de verlos: consulta el stock ahora, agrega notas, los marca como resueltos y suma productos al seguimiento.' },
  { id: 'productos', nombre: 'Lista de productos y catálogos', ayuda: 'Ve la pestaña «Productos» (lista propia, catálogo de Del Sud y de Asoprofarma).' },
];
export const ROLES_CONFIGURABLES = ['encargado', 'usuario'];

const todos = valor => Object.fromEntries(PERMISOS.map(p => [p.id, valor]));
// Lo que tiene cada rol mientras el administrador no cambie nada (igual que antes de existir esta pantalla).
export const PREDETERMINADOS = {
  encargado: todos(true),
  usuario: { ...todos(false), pedir: true, verFaltantes: true },
};

// Permisos de un rol: los guardados, completados con los predeterminados. admin: todo.
export function permisosDe(config, rol) {
  if (rol === 'admin') return todos(true);
  const base = PREDETERMINADOS[rol] ?? todos(false);
  const guardado = config?.[rol] ?? {};
  return Object.fromEntries(PERMISOS.map(p => [p.id, typeof guardado[p.id] === 'boolean' ? guardado[p.id] : base[p.id]]));
}
