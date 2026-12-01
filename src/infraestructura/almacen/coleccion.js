// CAPA INFRAESTRUCTURA: una "colección" es un archivo JSON en datos/ (usuarios, lista de faltas…), escrito de forma
// atómica y con permisos restringidos. Las capas de arriba reciben { leer, guardar } y no saben de archivos.
import { leerGuardada, guardar } from './sesiones-guardadas.js';

export const coleccionJson = id => ({
  leer: () => leerGuardada(id),
  guardar: datos => guardar(id, datos),
});
