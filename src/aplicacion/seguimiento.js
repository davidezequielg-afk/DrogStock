// CAPA APLICACIÓN: seguimiento en vivo. Cada pocos minutos vuelve a consultar solo el stock de los productos en falta
// y avisa cuando algo cambia (alCambiar). No hace nada si no hay productos en seguimiento. Si una revisión se cuelga,
// faltantes.revisar la abandona por su cuenta (límite de tiempo) y la siguiente puede correr.
export function iniciarSeguimiento({ faltantes, sitios, consultar, alCambiar, minutos, primerCicloMs = 60_000, reloj = Date.now }) {
  const estado = { minutos, ultimo: null, proximo: null, enCurso: false };

  async function ciclo() {
    if (estado.enCurso) return null;
    if (!faltantes.abiertos().length) { estado.ultimo = reloj(); return null; }
    estado.enCurso = true;
    try {
      const r = await faltantes.revisar({ sitios: sitios(), consultar, por: 'sistema' }); // tiene su propio límite de tiempo
      estado.ultimo = reloj();
      alCambiar?.(r);
      return r;
    } catch (e) {
      console.error(`[seguimiento] ${e.message}`);
      return null;
    } finally {
      estado.enCurso = false;
      if (minutos > 0) estado.proximo = reloj() + minutos * 60_000;
    }
  }

  const timers = [];
  if (minutos > 0) {
    estado.proximo = reloj() + primerCicloMs;
    const primero = setTimeout(ciclo, primerCicloMs);
    const periodico = setInterval(ciclo, minutos * 60_000);
    for (const t of [primero, periodico]) { t.unref?.(); timers.push(t); }
  }
  return {
    ciclo,
    estado: () => ({ ...estado }),
    detener: () => timers.forEach(t => { clearTimeout(t); clearInterval(t); }),
  };
}
