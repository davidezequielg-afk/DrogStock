// Pestaña «Lista de faltas»: cada archivo que se importa pertenece a una droguería (pedsec = Suizo, DDS.txt = Del Sud, pedido.txt =
// Asoprofarma). Cada producto se consulta en todas las droguerías: si tiene stock en la del archivo NO está en falta y no entra; los
// que faltan quedan guardados en dos secciones: «Hay stock en otra droguería» y «No hay en ninguna droguería». La lista se va
// completando: un producto que ya está no se repite (aunque venga de otra droguería). Un recuadro de color por droguería: verde = hay, amarillo = poco, rojo = sin stock,
// gris = sin datos (no se pudo consultar). Es solo para MIRAR (se puede quitar un producto de la lista): no hay pedidos.

let resumenImportacion = null; // lo que pasó con el último archivo importado
let origenElegido = '';        // '' = automático (por el nombre del archivo)
let paginaFaltas = {};         // página que se mira en cada sección (10 productos por página)

// Si una droguería no tiene el producto se muestra directamente «Sin stock» (rojo); «Sin datos» (gris) es cuando no se pudo consultar.
const etiquetaDe = d => d?.encontrado ? d.estado : (d?.error ? 'Sin datos' : 'Sin stock');
const claseDe = d => d?.encontrado ? d.clase : (d?.error ? 'neu' : 'no');

async function pintarFaltas(mensaje) {
  const vista = $('vFaltas');
  if (!vista.innerHTML) vista.innerHTML = '<div class="carga"><span class="spin"></span>Cargando…</div>';
  const { droguerias, items } = await api('/api/faltas');
  dibujarFaltas(droguerias, items, mensaje);
}

function seccionFaltas(titulo, ayuda, todos, droguerias, clave) {
  const { pagina, items } = pedazoDePagina(todos, paginaFaltas[clave] ?? 1);
  paginaFaltas[clave] = pagina;
  return `<div class="tarjeta"><h3>${titulo} <span class="meta">${todos.length} producto${todos.length === 1 ? '' : 's'}</span></h3><p class="ayuda" style="margin:0 0 6px">${ayuda}</p>` +
    (items.length
      ? `<div class="faltas-tabla"><table><thead><tr><th>Producto</th><th>Cant.</th>${droguerias.map(d => `<th>${esc(d.nombre)}</th>`).join('')}<th></th></tr></thead><tbody>${items.map(i => `<tr>
          <td class="f-prod"><b>${esc(i.nombre)}</b> <span class="chip no">Falta en ${esc(i.origenNombre)}</span><span class="cod">${esc(i.ean)}</span><span class="cod">desde ${esc(fecha(i.agregado))}${i.archivo ? ` · ${esc(i.archivo)}` : ''}</span></td>
          <td class="f-cant">${i.cantidad}</td>
          ${droguerias.map(d => { const e = i.estados[d.id]; return `<td><span class="chip ${claseDe(e)}" title="${esc(e?.nombrePortal || '')}">${esc(etiquetaDe(e))}</span></td>`; }).join('')}
          <td><button class="btn sec mini" type="button" data-quitar="${esc(i.ean)}" title="Quitar de la lista">Quitar</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="vacio" style="margin:8px 0">Ninguno por ahora.</p>') + htmlPaginador(clave, todos.length, pagina) + '</div>';
}

function dibujarFaltas(droguerias, items, mensaje) {
  const vista = $('vFaltas');
  const conStock = items.filter(i => i.hayStock), sinConfirmar = items.filter(i => i.sinConfirmar), sinStock = items.filter(i => !i.hayStock && !i.sinConfirmar);
  const masVieja = items.map(i => i.actualizado).filter(Boolean).sort()[0];
  const horas = masVieja ? (Date.now() - new Date(masVieja).getTime()) / 3600e3 : 0;
  const r = resumenImportacion;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  vista.innerHTML =
    (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<div class="faltas-cab"><div><h2 style="margin:0 0 2px;font-size:1.125rem">Lista de faltas</h2>
      <p class="ayuda" style="margin:0">Importá el archivo de una droguería (<b>pedsec</b> = Suizo, <b>DDS.txt</b> = Del Sud, <b>pedido.txt</b> = Asoprofarma). Si el producto tiene stock en <b>esa</b> droguería no está en falta y no aparece; si no, queda en la lista y se ve si otra droguería lo tiene. Si un producto ya está en la lista, se omite (aunque venga de otra droguería).</p></div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><label class="ayuda" style="margin:0">El archivo es de:
        <select class="campo" id="faltasOrigen" aria-label="Droguería del archivo"><option value="">Automático (por el nombre)</option>${droguerias.map(d => `<option value="${esc(d.id)}" ${origenElegido === d.id ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')}</select></label>
      <input type="file" id="faltasArchivo" accept=".txt,.TXT,.csv,text/plain,*/*" hidden>
      <button class="btn" type="button" id="faltasElegir">Importar archivo de faltas…</button></div></div>` +
    (r ? `<p class="msg" style="margin:0 0 12px">✓ <b>${esc(r.archivo)}</b> (${esc(r.drogueria)}): ${plural(r.enArchivo, 'producto', 'productos')} en el archivo · <b>${r.conStockEnOrigen}</b> ya ${r.conStockEnOrigen === 1 ? 'tiene' : 'tienen'} stock en ${esc(r.drogueria)} (no ${r.conStockEnOrigen === 1 ? 'se agrega' : 'se agregan'}) · <b>${r.nuevos}</b> ${r.nuevos === 1 ? 'agregado' : 'agregados'} (${r.nuevosConStockEnOtra} con stock en otra droguería, ${r.nuevosSinStock} en ninguna${r.nuevosSinConfirmar ? `, ${r.nuevosSinConfirmar} sin poder confirmar` : ''}) · ${r.yaEstaban} ${r.yaEstaban === 1 ? 'ya estaba (omitido)' : 'ya estaban (omitidos)'}${r.totalErrores ? ` · <b>${plural(r.totalErrores, 'línea', 'líneas')} con error</b> (no se consultan)` : ''}</p>` : '') +
    seccionFaltas('Hay stock en otra droguería', 'Faltan en la droguería del archivo, pero otra sí los tiene (mirá en cuál: verde o amarillo). Quitalos de la lista cuando ya los resolviste.', conStock, droguerias, 'conStock') +
    (sinConfirmar.length ? seccionFaltas('No se pudo confirmar', 'Alguna droguería no se pudo consultar (por ejemplo Asoprofarma sin sesión), así que no se puede asegurar que no hay en ninguna. Tocá «Volver a consultar el stock» cuando esté disponible.', sinConfirmar, droguerias, 'sinConfirmar') : '') +
    seccionFaltas('No hay en ninguna droguería', 'Ninguna droguería tiene stock (todo en rojo).', sinStock, droguerias, 'sinStock') +
    (items.length && masVieja ? `<p class="ayuda" style="margin:8px 0 0${horas >= 24 ? ';color:var(--no-tx,#dc2626);font-weight:600' : ''}">Stock consultado por última vez: ${esc(fecha(masVieja))}${horas >= 24 ? ' — es de hace más de un día, tocá «Volver a consultar el stock»' : ''}.</p>` : '') +
    (items.length ? '<div class="acciones"><button class="btn sec mini" type="button" id="faltasActualizar">Volver a consultar el stock</button><button class="btn sec mini" type="button" id="faltasVaciar">Vaciar la lista</button></div>' : '<p class="vacio">Todavía no hay productos. Importá un archivo para empezar.</p>');

  $('faltasOrigen').onchange = () => { origenElegido = $('faltasOrigen').value; };
  engancharPaginadores(vista, (clave, p) => { paginaFaltas[clave] = p; dibujarFaltas(droguerias, items, mensaje); });
  $('faltasElegir').onclick = () => $('faltasArchivo').click();
  $('faltasArchivo').onchange = async () => {
    const f = $('faltasArchivo').files[0]; if (!f) return;
    $('faltasArchivo').value = '';
    try {
      if (f.size === 0) throw new Error(`El archivo «${f.name}» está vacío (pesa 0 bytes). Revisá que sea el archivo correcto.`);
      if (f.size > 600_000) throw new Error('El archivo es demasiado grande (máximo 600 KB).');
      const bytes = new Uint8Array(await f.arrayBuffer());
      let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      $('faltasElegir').disabled = true; $('faltasElegir').textContent = 'Consultando las droguerías…';
      const res = await api('/api/faltas/importar', { archivo: btoa(bin), nombre: f.name, ...(origenElegido && { drogueria: origenElegido }) });
      resumenImportacion = { archivo: f.name, drogueria: res.drogueria.nombre, enArchivo: res.enArchivo, nuevos: res.nuevos, yaEstaban: res.yaEstaban, conStockEnOrigen: res.conStockEnOrigen, nuevosConStockEnOtra: res.nuevosConStockEnOtra, nuevosSinStock: res.nuevosSinStock, nuevosSinConfirmar: res.nuevosSinConfirmar, totalErrores: res.totalErrores };
      dibujarFaltas(res.droguerias, res.items);
    } catch (e) { pintarFaltas({ texto: e.message, err: true }).catch(() => {}); }
  };
  document.querySelectorAll('[data-quitar]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { const res = await api('/api/faltas/quitar', { ean: b.dataset.quitar }); dibujarFaltas(res.droguerias, res.items); }
    catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  });
  if ($('faltasActualizar')) $('faltasActualizar').onclick = async ev => {
    ev.target.disabled = true; ev.target.textContent = 'Consultando…';
    try {
      const res = await api('/api/faltas/actualizar', {});
      resumenImportacion = null;
      dibujarFaltas(res.droguerias, res.items, { texto: `Se volvió a consultar el stock.${res.resueltos ? ` ${res.resueltos} ya ${res.resueltos === 1 ? 'tiene' : 'tienen'} stock en su droguería y ${res.resueltos === 1 ? 'se sacó' : 'se sacaron'} de la lista.` : ''} Quedan ${res.conStockEnOtra} con stock en otra droguería y ${res.items.length - res.conStockEnOtra} sin stock en ninguna.` });
    } catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
  if ($('faltasVaciar')) $('faltasVaciar').onclick = async () => {
    if (!confirm('¿Vaciar toda la lista de faltas? No se puede deshacer.')) return;
    try { const res = await api('/api/faltas/vaciar', {}); resumenImportacion = null; dibujarFaltas(res.droguerias, res.items); }
    catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
}
