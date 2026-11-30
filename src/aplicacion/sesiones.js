// CAPA APLICACIÓN: sesiones iniciadas. El login es lo más lento, así que se reutiliza y se renueva sola.
import { sitioConfigurado } from '../dominio/resultado.js';

const SESIONES = new Map();
const VIGENCIA_MS = 10 * 60 * 1000;
const MARGEN_VENCIMIENTO_MS = 60 * 1000;

// Una sesión que trae su propio vencimiento (token, cookie) sirve hasta 1 minuto antes de él.
// Una sin vencimiento conocido se reutiliza 10 minutos.
export function sesionDe(sitio) {
  const c = SESIONES.get(sitio.id);
  const vencida = !c ? true : c.ses?.exp ? c.ses.exp - MARGEN_VENCIMIENTO_MS < Date.now() : Date.now() - c.ts >= VIGENCIA_MS;
  if (!vencida) return c.promesa;
  const entrada = { ts: Date.now(), ses: null };
  entrada.promesa = sitio.http.login(sitio);
  // Un login fallido se descarta; uno correcto guarda la sesión para conocer su vencimiento.
  entrada.promesa.then(ses => { entrada.ses = ses; }, () => { if (SESIONES.get(sitio.id) === entrada) SESIONES.delete(sitio.id); });
  SESIONES.set(sitio.id, entrada);
  return entrada.promesa;
}

export const descartarSesion = sitio => SESIONES.delete(sitio.id);

const ESTADOS = new Map();
function avisarCambio(sitio, mensaje) {
  if (ESTADOS.get(sitio.id) === mensaje) return;
  ESTADOS.set(sitio.id, mensaje);
  console.log(`[${sitio.nombre}] ${mensaje}`);
}

// Inicia sesión por adelantado y la mantiene: ninguna búsqueda paga el login.
//  - Portales con `mantener`: una consulta liviana por HTTP; solo se vuelve a iniciar sesión si falla.
//  - El resto: se renueva el login, que en los de sesión en ventana abre su página y la mantiene viva.
export function mantenerSesiones(sitios) {
  const ocupados = new Set();
  const calentar = async () => {
    for (const s of sitios.filter(s => s.http && sitioConfigurado(s))) {
      if (ocupados.has(s.id)) continue;
      // Portales que no se precalientan: el login solo se hace cuando alguien busca, no al arrancar.
      if (s.http.precalentar === false && !SESIONES.has(s.id)) continue;
      ocupados.add(s.id);
      (async () => {
        try {
          const actual = s.http.mantener ? SESIONES.get(s.id) : null;
          if (actual) {
            try { await s.http.mantener(await actual.promesa); avisarCambio(s, 'sesión activa'); return; }
            catch { descartarSesion(s); } // la sesión dejó de servir: se vuelve a iniciar abajo
          } else if (!s.http.mantener) descartarSesion(s);
          await sesionDe(s);
          avisarCambio(s, 'sesión activa');
        } catch (e) {
          avisarCambio(s, `sin sesión: ${e.message.split('\n')[0]}`);
        } finally { ocupados.delete(s.id); }
      })();
    }
  };
  calentar();
  setInterval(calentar, 5 * 60 * 1000).unref(); // cada 5 min: los tokens de Asoprofarma duran ~10 min
}
