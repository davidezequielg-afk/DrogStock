// Crea el administrador inicial sin pasar por el servidor (lo usa el instalador).
//   ADMIN_USUARIO y ADMIN_CLAVE llegan por variables de entorno del proceso (no se escriben en el .env):
//   en disco queda solo el hash de la clave. Si ya hay usuarios, no toca nada.
import { crearUsuarios } from './aplicacion/usuarios.js';
import { coleccionJson } from './infraestructura/almacen/coleccion.js';

const usuarios = crearUsuarios(coleccionJson('usuarios'));
if (usuarios.hayUsuarios()) {
  console.log('Ya hay usuarios creados: no se modifica nada.');
} else {
  try {
    const u = await usuarios.crear({ usuario: process.env.ADMIN_USUARIO, clave: process.env.ADMIN_CLAVE, rol: 'admin' });
    console.log(`Administrador creado: ${u.usuario}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
