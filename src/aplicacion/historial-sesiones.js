// CAPA APLICACIÓN: historial de sesiones de las droguerías de login manual. Guarda cuándo empezó cada sesión y, cuando
// se pierde, cuánto duró: así se sabe cada cuánto hay que volver a iniciar sesión a mano (captcha / código por mail).
export function crearHistorialSesiones(almacen, { reloj = () => new Date(), maxEventos = 200 } = {}) {
  const leer = () => almacen.leer() ?? { abiertas: {}, eventos: [] };

  return {
    // La sesión está activa: se anota desde cuándo (solo la primera vez; sobrevive a un reinicio del servidor).
    abrir(id) {
      const d = leer();
      if (d.abiertas[id]) return d.abiertas[id];
      d.abiertas[id] = reloj().toISOString();
      almacen.guardar(d);
      return d.abiertas[id];
    },
    // La sesión se perdió: queda el evento con su duración.
    cerrar(id, nombre, motivo = '') {
      const d = leer();
      const inicio = d.abiertas[id];
      if (!inicio) return null;
      const fin = reloj().toISOString();
      const ev = { id, nombre, inicio, fin, minutos: Math.max(0, Math.round((Date.parse(fin) - Date.parse(inicio)) / 60000)), motivo: String(motivo).slice(0, 200) };
      delete d.abiertas[id];
      d.eventos = [...d.eventos, ev].slice(-maxEventos);
      almacen.guardar(d);
      return ev;
    },
    desde: id => leer().abiertas[id] ?? null,
    // Por droguería: cuántas sesiones cerraron, duración promedio / mayor / últimas, y desde cuándo está activa la actual.
    resumen() {
      const d = leer();
      const ids = [...new Set([...d.eventos.map(e => e.id), ...Object.keys(d.abiertas)])];
      return ids.map(id => {
        const mios = d.eventos.filter(e => e.id === id);
        const mins = mios.map(e => e.minutos);
        return {
          id, nombre: mios.at(-1)?.nombre ?? id, sesiones: mios.length,
          promedioMin: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
          mayorMin: mins.length ? Math.max(...mins) : null,
          ultimasMin: mins.slice(-5),
          activaDesde: d.abiertas[id] ?? null,
        };
      });
    },
  };
}
