// Avisos en vivo (Server-Sent Events): el servidor avisa cuando cambia algo y la pantalla se actualiza sola.

// ---------------------------------------------------------------------------------------------------------
// En vivo: el servidor avisa por una conexión abierta (Server-Sent Events) cuando algo cambia
// ---------------------------------------------------------------------------------------------------------
let enVivo = false;

function pintarEstadoVivo() {
  if (!$('vivoPunto')) return;
  $('vivoPunto').classList.toggle('on', enVivo);
  $('vivoTxt').textContent = enVivo ? 'En vivo' : 'Reconectando…';
}

let refrescoPendiente = null;

function refrescarPedidos(demora = 400) {
  if ($('vPedidos').hidden) return;
  clearTimeout(refrescoPendiente);
  refrescoPendiente = setTimeout(() => {
    // No se pisa lo que alguien está haciendo: escribiendo un código de barras o revisando la vista previa de una
    // importación. Se reintenta en unos segundos.
    const ocupado = document.activeElement?.closest?.('#vPedidos') && ['INPUT', 'SELECT'].includes(document.activeElement.tagName);
    const importando = ($('impVista')?.children.length ?? 0) > 0;
    if (ocupado || importando) return refrescarPedidos(3000);
    pintarPedidos(undefined, true).catch(() => {});
  }, demora);
}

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
  es.onopen = () => { enVivo = true; pintarEstadoVivo(); };
  es.onerror = () => { enVivo = false; pintarEstadoVivo(); }; // el navegador reintenta solo
  es.onmessage = ev => {
    let d; try { d = JSON.parse(ev.data); } catch { return; }
    if (d.aviso) aviso(d.aviso);
    if (d.tipo === 'pedidos' || d.tipo === 'faltantes') refrescarPedidos();
    if (d.tipo === 'productos') refrescarProductos();
    if (d.tipo === 'sesiones') { pintarAvisoSesiones(); if (!$('vAdmin').hidden) pintarAdministracion().catch(() => {}); }
  };
}
