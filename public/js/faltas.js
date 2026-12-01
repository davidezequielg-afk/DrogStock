// Pestaña «Lista de faltas»: se importa un archivo de faltas (formato Suizo); cada producto se consulta en todas las droguerías
// y SOLO entran a la lista los que no tienen stock en ninguna. La lista queda guardada y se va completando: un producto que ya
// está no se repite. Un recuadro de color por droguería: verde = hay, amarillo = poco, rojo = sin stock, gris = no aparece / sin datos.
// Es solo para MIRAR: no hay casillas ni pedidos.

let resumenImportacion = null; // lo que pasó con el último archivo importado

const etiquetaDe = d => d?.encontrado ? d.estado : (d?.error ? 'Sin datos' : 'No aparece');
const claseDe = d => d?.encontrado ? d.clase : 'neu';

async function pintarFaltas(mensaje) {
  const vista = $('vFaltas');
  if (!vista.innerHTML) vista.innerHTML = '<div class="carga"><span class="spin"></span>Cargando…</div>';
  const { droguerias, items } = await api('/api/faltas');
  dibujarFaltas(droguerias, items, mensaje);
}

function dibujarFaltas(droguerias, items, mensaje) {
  const vista = $('vFaltas');
  const conStockAhora = items.filter(i => i.hayStock).length;
  const resumen = resumenImportacion;
  vista.innerHTML =
    (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<div class="faltas-cab"><div><h2 style="margin:0 0 2px;font-size:1.125rem">Lista de faltas</h2>
      <p class="ayuda" style="margin:0">Importá el archivo de faltas: se consulta cada producto en todas las droguerías y quedan en la lista solo los que <b>no tienen stock en ninguna</b>. Si importás otro archivo, los productos que ya están se omiten.</p></div>
      <input type="file" id="faltasArchivo" accept=".txt,.TXT,.csv,text/plain,*/*" hidden>
      <button class="btn" type="button" id="faltasElegir">Importar archivo de faltas…</button></div>` +
    (resumen ? `<p class="msg" style="margin:0 0 12px">✓ <b>${esc(resumen.archivo)}</b>: ${resumen.enArchivo} producto${resumen.enArchivo === 1 ? '' : 's'} en el archivo · <b>${resumen.nuevos}</b> agregado${resumen.nuevos === 1 ? '' : 's'} a la lista · ${resumen.yaEstaban} ya estaba${resumen.yaEstaban === 1 ? '' : 'n'} (omitido${resumen.yaEstaban === 1 ? '' : 's'}) · ${resumen.conStock} tiene${resumen.conStock === 1 ? '' : 'n'} stock en alguna droguería (no se agrega${resumen.conStock === 1 ? '' : 'n'})${resumen.totalErrores ? ` · <b>${resumen.totalErrores} línea${resumen.totalErrores === 1 ? '' : 's'} con error</b> (no se consultan)` : ''}</p>` : '') +
    `<div class="tarjeta"><h3>Productos en falta <span class="meta">${items.length} en la lista${conStockAhora ? ` · <b>${conStockAhora}</b> con stock ahora` : ''}</span></h3>` +
    (items.length
      ? `<div class="faltas-tabla"><table><thead><tr><th>Producto</th><th>Cant.</th>${droguerias.map(d => `<th>${esc(d.nombre)}</th>`).join('')}<th></th></tr></thead><tbody>${items.map(i => `<tr>
          <td class="f-prod"><b>${esc(i.nombre)}</b>${i.hayStock ? ' <span class="chip ok">Ya hay stock</span>' : ''}<span class="cod">${esc(i.ean)}</span><span class="cod">desde ${esc(fecha(i.agregado))}${i.archivo ? ` · ${esc(i.archivo)}` : ''}</span></td>
          <td class="f-cant">${i.cantidad}</td>
          ${droguerias.map(d => { const e = i.estados[d.id]; return `<td><span class="chip ${claseDe(e)}" title="${esc(e?.nombrePortal || '')}">${esc(etiquetaDe(e))}</span></td>`; }).join('')}
          <td><button class="btn sec mini" type="button" data-quitar="${esc(i.ean)}" title="Quitar de la lista">Quitar</button></td></tr>`).join('')}</tbody></table></div>
        <div class="acciones"><button class="btn sec mini" type="button" id="faltasActualizar">Volver a consultar el stock</button><button class="btn sec mini" type="button" id="faltasVaciar">Vaciar la lista</button></div>`
      : '<p class="vacio">Todavía no hay productos en falta. Importá un archivo para empezar.</p>') + '</div>';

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
      const r = await api('/api/faltas/importar', { archivo: btoa(bin), nombre: f.name });
      resumenImportacion = { archivo: f.name, enArchivo: r.enArchivo, nuevos: r.nuevos, yaEstaban: r.yaEstaban, conStock: r.conStock, totalErrores: r.totalErrores };
      dibujarFaltas(r.droguerias, r.items);
    } catch (e) { pintarFaltas({ texto: e.message, err: true }).catch(() => {}); }
  };
  document.querySelectorAll('[data-quitar]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { const r = await api('/api/faltas/quitar', { ean: b.dataset.quitar }); dibujarFaltas(r.droguerias, r.items); }
    catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  });
  if ($('faltasActualizar')) $('faltasActualizar').onclick = async ev => {
    ev.target.disabled = true; ev.target.textContent = 'Consultando…';
    try {
      const r = await api('/api/faltas/actualizar', {});
      resumenImportacion = null;
      dibujarFaltas(r.droguerias, r.items, { texto: r.conStock ? `Ahora hay stock de ${r.conStock} producto${r.conStock === 1 ? '' : 's'} de la lista (están marcados «Ya hay stock»).` : 'Se volvió a consultar: ninguno tiene stock todavía.' });
    } catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
  if ($('faltasVaciar')) $('faltasVaciar').onclick = async () => {
    if (!confirm('¿Vaciar toda la lista de faltas? No se puede deshacer.')) return;
    try { const r = await api('/api/faltas/vaciar', {}); resumenImportacion = null; dibujarFaltas(r.droguerias, r.items); }
    catch (e) { pintarFaltas({ texto: e.message, err: true }); }
  };
}
