// CAPA INFRAESTRUCTURA: inicio de sesión "en ventana" para portales con verificación anti-robots (reCAPTCHA).
// El login lo hace una ventana de navegador real (una persona entra a mano, o con AUTOLOGIN_MANUAL=true la app hace
// UN solo intento con las credenciales del .env). Después se toma el token de esa sesión y las búsquedas van por HTTP.
// No se evade ninguna verificación.
import { entorno } from '../../config/entorno.js';
import { conPagina, abrirVentanaManual } from './sesion-manual.js';

const ENTRE_INTENTOS_MS = 10 * 60 * 1000;

// Cada portal aporta cómo reconoce la sesión, cómo lee su token y cómo completa su formulario:
//   estadoSesion(page) -> 'dentro' | 'fuera' | 'desconocido'
//   leerToken(page)    -> { token, exp } | null      (exp en milisegundos)
//   iniciarSesion(page, sitio) -> true si entró       (se llama con el formulario de login ya a la vista)
//   antesDeAbrir(sitio) (opcional) se llama justo antes de abrir una ventana nueva para entrar automáticamente
export function crearLoginConVentana({ estadoSesion, leerToken, iniciarSesion, antesDeAbrir }) {
  // Freno de seguridad por portal: si rechaza el intento automático no se reintenta hasta reiniciar el servidor
  // (evita bloquear la cuenta por intentos fallidos).
  const guardas = new Map();
  const guarda = id => { if (!guardas.has(id)) guardas.set(id, { rechazado: false, ultimo: 0 }); return guardas.get(id); };
  const puedeAutologin = s => entorno.autologinManual && s.user && s.pass
    && !guarda(s.id).rechazado && Date.now() - guarda(s.id).ultimo > ENTRE_INTENTOS_MS;

  return async function login(sitio) {
    const trabajar = async page => {
      let estado = await estadoSesion(page);
      // La pantalla de login puede verse un instante antes de que la aplicación reconozca la sesión guardada:
      // se confirma antes de escribir en el formulario.
      if (estado === 'fuera') { await page.waitForTimeout(800); estado = await estadoSesion(page, 3000); }
      let t = estado === 'dentro' ? await leerToken(page) : null;
      if (!t && estado === 'fuera' && puedeAutologin(sitio)) {
        guarda(sitio.id).ultimo = Date.now();
        let entro;
        try {
          entro = await iniciarSesion(page, sitio);
        } catch (e) { // no se pudo completar el formulario: no cuenta como rechazo del portal
          console.log(`[${sitio.nombre}] no se pudo completar el inicio de sesión automático: ${e.message.split('\n')[0]}`);
        }
        if (entro) {
          t = await leerToken(page);
          if (t) console.log(`[${sitio.nombre}] inició sesión automáticamente con el .env`);
        } else if (entro === false) {
          guarda(sitio.id).rechazado = true;
          console.log(`[${sitio.nombre}] rechazó el inicio de sesión automático (posible verificación anti-robots o clave incorrecta). No se reintenta: iniciá sesión a mano.`);
        }
      }
      return t;
    };
    let t;
    try {
      t = await conPagina(sitio, trabajar);
    } catch (e) {
      if (!e.ventanaCerrada || !puedeAutologin(sitio)) throw e;
      await antesDeAbrir?.(sitio);
      await abrirVentanaManual(sitio); // el servidor abre la ventana y entra solo
      t = await conPagina(sitio, trabajar, { reutilizar: true }); // su primera pestaña ya está cargando el login
    }
    if (!t) throw new Error(`Sesión de ${sitio.nombre} no iniciada: abrí scripts\\abrir-${sitio.id}.bat e iniciá sesión en esa ventana.`);
    return t;
  };
}
