// CAPA APLICACIÓN: arma los "sitios" combinando el registro de portales con las credenciales del .env.
import { entorno, credencialesDe } from '../config/entorno.js';
import { PORTALES } from '../infraestructura/portales/index.js';

// todos = true ignora ACTIVAS (la pantalla web ofrece siempre todas las droguerías definidas).
export function cargarSitios(todos = false) {
  const portales = todos || !entorno.sitiosActivos
    ? PORTALES
    : PORTALES.filter(p => entorno.sitiosActivos.includes(p.id));
  return portales.map(p => {
    const c = credencialesDe(p.id);
    return {
      id: p.id, nombre: p.nombre,
      // Sin URL en el .env se usa la del portal: así una instalación hecha con setup.exe (que no pregunta URLs) ya funciona.
      url: c.url || p.urlPredeterminada || '', user: c.user, pass: c.pass,
      http: p.http,
      manual: p.manual,
      urlInicio: p.urlInicio,
      soloCodigos: Boolean(p.soloCodigos?.({ url: c.url || p.urlPredeterminada, user: c.user })),
    };
  });
}
