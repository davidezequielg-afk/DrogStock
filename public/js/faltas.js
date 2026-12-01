// Pestaña «Lista de faltas»: se importa un archivo de faltas (formato Suizo); cada producto se consulta en todas las droguerías y
// queda guardado, en dos secciones: «Hay stock en alguna droguería» y «No hay en ninguna droguería». La lista se va completando:
// un producto que ya está no se repite. Un recuadro de color por droguería: verde = hay, amarillo = poco, rojo = sin stock,
// gris = sin datos (no se pudo consultar). Es solo para MIRAR (se puede quitar un producto de la lista): no hay pedidos.

let resumenImportacion = null; // lo que pasó con el último archivo importado

// Si una droguería no tiene el producto se muestra directamente «Sin stock» (rojo); «Sin datos» (gris) es cuando no se pudo consultar.
const etiquetaDe = d => d?.encontrado ? d.estado : (d?.error ? 'Sin datos' : 'Sin stock');
const claseDe = d => d?.encontrado ? d.clase : (d?.error ? 'neu' : 'no');

async function pintarFaltas(mensaje) {
  const vista = $('vFaltas');
  if (!vista.innerHTML) vista.innerHTML = '<div class="carga"><span class="spin"></span>Cargando…</div>';
  const { droguerias, items } = await api('/api/faltas');
  dibujarFaltas(droguerias, items, mensaje);
}

function seccionFaltas(titulo, ayuda, items, droguerias) {
  return `<div class="tarjeta"><h3>${titulo} <span class="meta">${items.length} producto${items.length === 1 ? '' : 's'}</span></h3><p class="ayuda" style="margin:0 0 6px">${ayuda}</p>` +
    (items.length
      ? `<div class="faltas-tabla"><table><thead><tr><th>Producto</th><th>Cant.</th>${droguerias.map(d => `<th>${esc(d.nombre)}</th>`).join('')}<th></th></tr></thead><tbody>${items.map(i => `<tr>
          <td class="f-prod"><b>${esc(i.nombre)}</b><span class="cod">${esc(i.ean)}</span><span class="cod">desde ${esc(fecha(i.agregado))}${i.archivo ? ` · ${esc(i.archivo)}` : ''}</span></td>
          <td class="f-cant">${i.cantidad}</td>
          ${droguerias.map(d => { const e = i.estados[d.id]; return `<td><span class="chip ${claseDe(e)}" title="${esc(e?.nombrePortal || '')}">${esc(etiquetaDe(e))}</span></td>`; }).join('')}
          <td><button class="btn sec mini" type="button" data-quitar="${esc(i.ean)}" title="Quitar de la lista">Quitar</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="vacio" style="margin:8px 0">Ninguno por ahora.</p>') + '</div>';
}

function dibujarFaltas(droguerias, items, mensaje) {
  const vista = $('vFaltas');
  const conStock = items.filter(i => i.hayStock), sinStock = items.filter(i => !i.hayStock);
  const r = resumenImportacion;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  vista.innerHTML =
    (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<div class="faltas-cab"><div><h2 style="margin:0 0 2px;font-size:1.125rem">Lista de faltas</h2>
      <p class="ayuda" style="margin:0">Importá el archivo de faltas: se consulta cada producto en todas las droguerías y queda guardado en la sección que corresponda. Si importás otro archivo, los productos que ya están se omiten.</p></div>
      <input type="file" id="faltasArchivo" accept=".txt,.TXT,.csv,text/plain,*/*" hidden>
      <button class="btn" type="button" id="faltasElegir">Importar archivo de faltas…</button></div>` +
    (r ? `<p class="msg" style="margin:0 0 12px">✓ <b>${esc(r.archivo)}</b>: ${plural(r.enArchivo, 'producto', 'productos')} en el archivo · <b>${r.nuevos}</b> ${r.nuevos === 1 ? 'agregado' : 'agregados'} (${r.nuevosConStock} con stock en alguna droguería, ${r.nuevosSinStock} sin stock en ninguna) · ${r.yaEstaban} ${r.yaEstaban === 1 ? 'ya estaba (omitido)' : 'ya estaban (omitidos)'}${r.totalErrores ? ` · <b>${plural(r.totalErrores, 'línea', 'líneas')} con error</b> (no se consultan)` : ''}</p>` : '') +
    seccionFaltas('Hay stock en alguna droguería', 'Alguna droguería lo tiene (mirá en cuál en los recuadros verde o amarillo). Quitalo de la lista cuando ya lo resolviste.', conStock, droguerias) +
    seccionFaltas('No hay en ninguna droguería', 'Ninguna droguería tiene stock (todo en rojo).', sinStock, droguerias) +
    (items.length ? '<div class="acciones"><button class="btn sec mini" type="button" id="faltasActualizar">Volver a consultar el stock</button><button class="btn sec mini" type="button" id="faltasVaciar">Vaciar la lista</button></div>' : '<p class="vacio">Todavía no hay productos. Importá un archivo para empezar.</p>');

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
      const res = await api('/api/faltas/importar', { archivo: btoa(bin), nombre: f.name });
      resumenImportacion = { archivo: f.name, enArchivo: res.enArchivo, nuevos: res.nuevos, yaEstaban: res.yaEstaban, nuevosConStock: res.nuevosConStock, nuevosSinStock: res.nuevosSinStock, totalErrores: res.totalErrores };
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
      dibujarFaltas(res.droguerias, res.items, { texto: `Se volvió a consultar el stock: ${res.conStock} con stock en alguna droguería, ${res.items.length - res.conStock} sin stock en ninguna.` });
    } catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
  if ($('faltasVaciar')) $('faltasVaciar').onclick = async () => {
    if (!confirm('¿Vaciar toda la lista de faltas? No se puede deshacer.')) return;
    try { const res = await api('/api/faltas/vaciar', {}); resumenImportacion = null; dibujarFaltas(res.droguerias, res.items); }
    catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
}
