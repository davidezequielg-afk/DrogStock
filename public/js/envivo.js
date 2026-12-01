// Avisos en vivo (Server-Sent Events): el servidor avisa cuando cambia algo y la pantalla se actualiza sola.

// ---------------------------------------------------------------------------------------------------------
// En vivo: el servidor avisa por una conexión abierta (Server-Sent Events) cuando algo cambia
// ---------------------------------------------------------------------------------------------------------
let refrescoProductos = null;
function refrescarProductos() {
  if ($('vProductos').hidden) return;
  clearTimeout(refrescoProductos);
  refrescoProductos = setTimeout(() => {
    const escribiendo = document.activeElement?.closest?.('#vProductos') && document.activeElement.tagName === 'INPUT';
    if (escribiendo || $('prodActualizar')?.disabled) return refrescarProductos(); // no se pisa lo que se está escribiendo ni una actualización en curso
    pintarProductos(undefined, true).catch(() => {});
  }, 800);
}

function conectarEnVivo() {
  const es = new EventSource('/api/eventos');
  // si la conexión se corta, el navegador reintenta solo
  es.onmessage = ev => {
    let d; try { d = JSON.parse(ev.data); } catch { return; }
    if (d.aviso) aviso(d.aviso);
    if (d.tipo === 'productos') refrescarProductos();
    if (d.tipo === 'sesiones') { pintarAvisoSesiones(); if (!$('vAdmin').hidden) pintarAdministracion().catch(() => {}); }
  };
}
