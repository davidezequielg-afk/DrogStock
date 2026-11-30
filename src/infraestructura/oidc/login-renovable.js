// CAPA INFRAESTRUCTURA: sesión que se mantiene por HTTP, sin navegador (Asoprofarma, Del Sud).
//
//   1. Con un token de renovación guardado en disco, se canjea por un token de acceso nuevo (HTTP, milisegundos).
//   2. Solo cuando ya no sirve (vencido, anulado, atado a otro navegador) se usa la ventana para iniciar sesión
//      (la persona a mano, o AUTOLOGIN_MANUAL con UN intento), se guarda el token de renovación y se cierra la ventana.
//
// El login con captcha lo hace siempre una ventana de navegador real; acá solo se renueva el acceso de esa sesión.
import { cerrarVentana } from '../navegador/sesion-manual.js';
import { leerGuardada, guardar, borrar } from '../almacen/sesiones-guardadas.js';

//   id             nombre de archivo en datos/
//   loginConVentana(sitio) -> { token, exp, ...resto }   (el resto se guarda: refresh, ua, scope, etc.)
//   renovar(guardado)      -> { token, refresh, exp }    (HTTP; lanza SesionInvalida si ya no sirve)
export function crearLoginRenovable({ id, loginConVentana, renovar }) {
  let enCurso = null; // un solo inicio a la vez: renovaciones simultáneas se anularían entre sí

  return function login(sitio) {
    enCurso ??= (async () => {
      try {
        const guardado = leerGuardada(id);
        if (guardado?.refresh) {
          try {
            const nuevo = await renovar(guardado);
            guardar(id, { ...guardado, refresh: nuevo.refresh }); // cada renovación entrega uno nuevo: se guarda el último
            return { token: nuevo.token, exp: nuevo.exp };
          } catch (e) {
            if (!e.invalido) throw e;
            borrar(id);
            console.log(`[${sitio.nombre}] la sesión guardada ya no sirve (${e.message}): se vuelve a iniciar sesión`);
          }
        }
        const { token, exp, ...resto } = await loginConVentana(sitio);
        if (resto.refresh) guardar(id, resto);
        cerrarVentana(sitio).catch(() => {}); // ya no hace falta la ventana: de acá en adelante todo es HTTP
        return { token, exp };
      } finally { enCurso = null; }
    })();
    return enCurso;
  };
}
