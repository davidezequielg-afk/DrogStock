// Pestaña Productos (encargado y admin): lista propia de productos con su último estado en cada droguería.
// Se llena sola con lo que se busca, se importa o se pide; también a mano. "Actualizar estados" consulta cada código de
// barras en las droguerías. Las búsquedas por nombre en Del Sud (API) usan esta lista para encontrar los códigos.

// Catálogo de Del Sud descargado con la API (recorriendo códigos de material): estado, avance y botones.
function htmlCatalogoDds(d) {
  const n = x => x.toLocaleString('es-AR');
  let texto;
  if (d.corriendo) texto = `Descargando… ${d.porcentaje}% (hasta el código ${n(d.siguiente - 1)} de ${n(d.hasta)}), ${n(d.productos)} productos${d.minutosRestantes ? `. Faltan unos ${d.minutosRestantes} min` : ''}. Podés seguir usando la pantalla.`;
  else if (d.completo) texto = `Completo: ${n(d.productos)} productos (códigos ${n(d.desde)} a ${n(d.hasta)}), descargado el ${fechaCorta(d.fecha)}.`;
  else if (d.productos || d.siguiente > d.desde) texto = `Pausado en ${d.porcentaje}% (código ${n(d.siguiente - 1)} de ${n(d.hasta)}), ${n(d.productos)} productos.`;
  else texto = `Sin descargar. Recorre los códigos de material de Del Sud (${n(d.desde)} a ${n(d.hasta)}) con la API: unas 60 consultas, alrededor de 10 minutos, con pausas. Se puede pausar y retoma donde quedó.`;
  const botones = d.corriendo ? '<button class="btn sec mini" type="button" id="ddsPausar">Pausar</button>'
    : d.completo ? `${d.hasta < 999999 ? '<button class="btn sec mini" type="button" id="ddsAmpliar">Ampliar hasta 999.999</button>' : ''}<button class="btn sec mini" type="button" id="ddsReiniciar">Volver a empezar</button>`
    : `<button class="btn mini" type="button" id="ddsIniciar">${d.siguiente > d.desde ? 'Continuar' : 'Descargar catálogo de Del Sud'}</button>${d.siguiente > d.desde ? '<button class="btn sec mini" type="button" id="ddsReiniciar">Volver a empezar</button>' : ''}`;
  return `<div class="exportar" style="flex-direction:column;align-items:stretch"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px"><b>Catálogo de Del Sud</b>${botones}
      ${d.productos ? '<a class="btn sec mini" style="text-decoration:none" href="/api/productos/catalogo-delsud/descargar" download>Descargar JSON</a>' : ''}
      ${d.corriendo ? '' : '<label class="btn sec mini" style="cursor:pointer">Importar JSON<input type="file" id="ddsArchivo" accept=".json,application/json" hidden></label>'}</div>
    <div class="progreso" aria-hidden="true"><i style="width:${d.porcentaje}%"></i></div>
    <span class="ayuda" style="margin:0">${esc(texto)} Sirve para que cualquiera busque por <b>nombre</b> en Del Sud. No incluye códigos de barras.</span>
    ${d.ultimoError ? `<p class="msg err" style="margin:6px 0 0">Se detuvo: ${esc(d.ultimoError)}. Apretá Continuar para retomar.</p>` : ''}</div>`;
}

let listaProductos = [];
let sondeoDds = null;
let filtroProductos = '';

const fechaCorta = iso => iso ? new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '';

function celdaEstado(p, d) {
  const e = p.estados?.[d.id];
  if (!e) return '<span class="cod">—</span>';
  const clase = ['ok', 'low', 'no', 'neu'].includes(e.clase) ? e.clase : 'neu';
  const titulo = `${e.nombre ? e.nombre + ' · ' : ''}visto el ${fechaCorta(e.fecha)}${e.error ? ' · ' + e.error : ''}`;
  return `<span class="chip ${clase}" title="${esc(titulo)}">${esc(e.estado)}</span>`;
}

function filasProductos() {
  const droguerias = SITIOS.filter(x => EXPORTABLES.includes(x.id));
  const palabras = filtroProductos.toLowerCase().split(/\s+/).filter(Boolean);
  const visibles = listaProductos.filter(p => { const t = `${p.nombre} ${p.otros.join(' ')} ${p.ean}`.toLowerCase(); return palabras.every(w => t.includes(w)); });
  const MAX = 300;
  const filas = visibles.slice(0, MAX).map(p => `<div class="fila-faltas fila-prod" style="--n:${droguerias.length}">
      <div><b>${esc(p.nombre)}</b><br><span class="cod">${esc(p.ean)}${p.otros.length ? ' · ' + esc(p.otros.join(' · ')) : ''}</span></div>
      ${droguerias.map(d => `<div class="celda-f">${celdaEstado(p, d)}</div>`).join('')}
      <div><button class="add" type="button" data-quitar="${esc(p.ean)}">Quitar</button></div></div>`).join('');
  return { visibles: visibles.length, html: filas || '<p class="vacio">No hay productos que coincidan.</p>', mas: visibles.length > MAX };
}

function pintarTablaProductos() {
  const droguerias = SITIOS.filter(x => EXPORTABLES.includes(x.id));
  const f = filasProductos();
  $('prodTabla').innerHTML = `<div class="fila-faltas cab" style="--n:${droguerias.length}"><div>Producto</div>${droguerias.map(d => `<div>${esc(d.nombre)}</div>`).join('')}<div></div></div>${f.html}` +
    (f.mas ? '<p class="ayuda">Se muestran los primeros 300: usá el buscador para acotar.</p>' : '');
  $('prodCuenta').textContent = `${f.visibles} de ${listaProductos.length} productos`;
  document.querySelectorAll('[data-quitar]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await api(`/api/productos/${encodeURIComponent(b.dataset.quitar)}/quitar`, {}); await pintarProductos(); } catch (e) { aviso(e.message, 'alerta'); b.disabled = false; }
  });
}

async function pintarProductos(mensaje, silencioso = false) {
  if (!silencioso) $('vProductos').innerHTML = '<div class="carga"><span class="spin"></span>Cargando…</div>';
  const [lista, catalogo, dds] = await Promise.all([api('/api/productos'), api('/api/productos/catalogo'), api('/api/productos/catalogo-delsud')]);
  listaProductos = lista;
  const ultima = listaProductos.map(p => p.actualizado).filter(Boolean).sort().at(-1);
  $('vProductos').innerHTML = (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') + `
    <p class="ayuda" style="margin:0 0 12px">Tu lista de productos con su código de barras. Tiene solo lo que vos agregás (a mano o con «Solo agregar a la lista de productos»); buscar o importar un pedido no la llena. La usa Del Sud para buscar por nombre.</p>
    ${htmlCatalogoDds(dds)}
    <div class="exportar"><b>Catálogo de consulta</b>
      <span class="ayuda" style="margin:0">${catalogo.total ? `${catalogo.total.toLocaleString('es-AR')} productos de ${esc(catalogo.origen)} (cargado el ${fechaCorta(catalogo.fecha)}). ` : 'Sin cargar. '}Sirve para que <b>cualquiera</b> pueda buscar por nombre en Del Sud: el nombre se traduce a códigos de barras y se consulta su estado.</span>
      <button class="btn sec mini" type="button" id="prodCatalogo">${catalogo.total ? 'Actualizar' : 'Cargar'} catálogo de Asoprofarma</button></div>
    <div class="exportar"><b>Lista</b>
      <input class="campo" id="prodFiltro" placeholder="Buscar en la lista…" value="${esc(filtroProductos)}" style="flex:1 1 180px">
      <button class="btn mini" type="button" id="prodActualizar">Actualizar estados</button>
      <span class="ayuda" style="margin:0"><span id="prodCuenta"></span>${ultima ? ` · última actualización ${fechaCorta(ultima)}` : ''}</span></div>
    <form class="fila-form" id="prodNuevo" autocomplete="off">
      <input class="campo" id="prodEan" inputmode="numeric" maxlength="13" placeholder="Código de barras" required style="flex:0 1 190px">
      <input class="campo" id="prodNombre" maxlength="120" placeholder="Nombre del producto" required>
      <button class="btn sec mini" type="submit">Agregar a la lista</button></form>
    <div class="tabla-faltas" id="prodTabla"></div>`;
  pintarTablaProductos();
  // Mientras se descarga el catálogo de Del Sud, la pantalla se actualiza sola cada 5 s (además de los avisos en vivo).
  clearTimeout(sondeoDds);
  if (dds.corriendo) sondeoDds = setTimeout(() => { if (!$('vProductos').hidden && !document.activeElement?.closest?.('#vProductos form, #prodFiltro')) pintarProductos(undefined, true).catch(() => {}); }, 5000);
  $('prodFiltro').oninput = ev => { filtroProductos = ev.target.value; pintarTablaProductos(); };
  const accionDds = async (cuerpo, texto) => {
    try { await api('/api/productos/catalogo-delsud', cuerpo); pintarProductos(texto && { texto }, true); }
    catch (e) { pintarProductos({ texto: e.message, err: true }, true); }
  };
  if ($('ddsIniciar')) $('ddsIniciar').onclick = () => accionDds({ accion: 'iniciar' }, 'Descarga iniciada. Podés seguir usando la pantalla.');
  if ($('ddsAmpliar')) $('ddsAmpliar').onclick = () => accionDds({ accion: 'iniciar', hasta: 999999 }, 'Descarga ampliada hasta el código 999.999.');
  if ($('ddsReiniciar')) $('ddsReiniciar').onclick = () => { if (confirm('¿Volver a descargar todo desde el principio? Se reemplaza el catálogo guardado.')) accionDds({ accion: 'iniciar', desdeCero: true }); };
  if ($('ddsArchivo')) $('ddsArchivo').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const cuerpo = JSON.parse(await f.text());
      if (dds.productos && !confirm('Se reemplaza el catálogo de Del Sud guardado por el del archivo. ¿Seguir?')) return;
      const r = await api('/api/productos/catalogo-delsud/importar', cuerpo);
      aviso(`Catálogo importado: ${r.productos.toLocaleString('es-AR')} productos.`, 'ok');
      pintarProductos(undefined, true);
    } catch (e) { alert(e.message?.startsWith?.('Unexpected') ? 'El archivo no es un JSON válido.' : e.message); }
  };
  if ($('ddsPausar')) $('ddsPausar').onclick = () => accionDds({ accion: 'detener' }, 'Se pausa al terminar el lote actual.');
  $('prodCatalogo').onclick = async ev => {
    const b = ev.target; b.disabled = true; b.textContent = 'Descargando el catálogo… (puede tardar un minuto)';
    try { const r = await api('/api/productos/catalogo', {}); pintarProductos({ texto: `Catálogo cargado: ${r.total.toLocaleString('es-AR')} productos de ${r.origen}. Ya se puede buscar por nombre en Del Sud.` }); }
    catch (e) { pintarProductos({ texto: e.message, err: true }); }
  };
  $('prodNuevo').onsubmit = async ev => {
    ev.preventDefault();
    try { await api('/api/productos', { items: [{ ean: $('prodEan').value, nombre: $('prodNombre').value }] }); pintarProductos({ texto: 'Producto agregado.' }); }
    catch (e) { pintarProductos({ texto: e.message, err: true }); }
  };
  $('prodActualizar').onclick = async ev => {
    const b = ev.target; b.disabled = true; b.textContent = 'Consultando las droguerías…';
    try {
      const r = await api('/api/productos/actualizar', {});
      const fallas = r.errores.map(e => `${e.drogueria}: ${e.motivo}`).join(' · ');
      pintarProductos({ texto: `Estados actualizados: ${r.total} productos, ${r.conStock} con stock en alguna droguería.${fallas ? ` No se pudo consultar → ${fallas}` : ''}`, err: r.errores.length > 0 });
    } catch (e) { pintarProductos({ texto: e.message, err: true }); }
  };
}
