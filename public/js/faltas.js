// Pestaña «Lista de faltas»: se importa el archivo de faltas (formato Suizo) y se ve, en UNA línea por producto,
// en qué droguerías hay: un recuadro de color por droguería (verde = hay, amarillo = poco, rojo = sin stock, gris = no aparece).
// Es solo para MIRAR: no hay casillas ni botones para armar pedidos desde acá.

let ultimaFaltas = null; // { r, nombre }: se conserva al cambiar de pestaña

const etiquetaDe = d => d.encontrado ? d.estado : (d.error ? 'Sin datos' : 'No aparece');
const claseDe = d => d.encontrado ? d.clase : 'neu';

function pintarFaltas(mensaje) {
  const vista = $('vFaltas');
  vista.innerHTML = (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<div class="faltas-cab"><div><h2 style="margin:0 0 2px;font-size:1.125rem">Lista de faltas</h2>
      <p class="ayuda" style="margin:0">Importá el archivo de faltas y mirá, en una sola línea, en qué droguerías hay cada producto.</p></div>
      <input type="file" id="faltasArchivo" accept=".txt,.TXT,.csv,text/plain,*/*" hidden>
      <button class="btn" type="button" id="faltasElegir">Importar archivo de faltas…</button></div>
    <div id="faltasVista"></div>`;
  $('faltasElegir').onclick = () => $('faltasArchivo').click();
  $('faltasArchivo').onchange = async () => {
    const f = $('faltasArchivo').files[0]; if (!f) return;
    $('faltasArchivo').value = '';
    const v = $('faltasVista');
    try {
      if (f.size === 0) throw new Error(`El archivo «${f.name}» está vacío (pesa 0 bytes). Revisá que sea el archivo correcto.`);
      if (f.size > 600_000) throw new Error('El archivo es demasiado grande (máximo 600 KB).');
      const bytes = new Uint8Array(await f.arrayBuffer());
      let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      v.innerHTML = '<div class="carga"><span class="spin"></span>Buscando cada producto en las droguerías…</div>';
      const r = await api('/api/importar/buscar', { archivo: btoa(bin), nombre: f.name });
      ultimaFaltas = { r, nombre: f.name };
      tablaFaltas();
    } catch (e) { v.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; }
  };
  if (ultimaFaltas) tablaFaltas();
}

function tablaFaltas() {
  const { r, nombre } = ultimaFaltas;
  const v = $('faltasVista');
  const hay = p => p.droguerias.some(d => d.clase === 'ok' || d.clase === 'low');
  const conStock = r.productos.filter(hay).length;
  const ninguna = r.productos.filter(p => !p.droguerias.some(d => d.encontrado)).length;
  const caidas = r.droguerias.map((d, j) => ({ d, e: r.productos[0]?.droguerias[j] })).filter(x => x.e?.error && r.productos.every(p => p.droguerias.find(y => y.id === x.d.id)?.error));
  let filtro = v.dataset.filtro || 'todos';

  const filas = () => r.productos.map((p, i) => ({ p, i })).filter(({ p }) => filtro === 'hay' ? hay(p) : filtro === 'nohay' ? !hay(p) : true);
  const fila = ({ p, i }) => `<tr>
      <td class="f-prod"><b>${esc(p.nombre)}</b><span class="cod">${esc(p.ean)}</span></td>
      <td class="f-cant">${p.cantidad}</td>
      ${p.droguerias.map(d => `<td><span class="chip ${claseDe(d)}" title="${esc(d.nombrePortal || '')}">${esc(etiquetaDe(d))}</span></td>`).join('')}</tr>`;

  const pintarCuerpo = () => { $('faltasCuerpo').innerHTML = filas().map(fila).join('') || `<tr><td colspan="${r.droguerias.length + 2}" class="vacio">Ningún producto con ese filtro.</td></tr>`; };
  v.innerHTML = `<div class="tarjeta"><h3>${esc(nombre)}</h3>
    <div class="meta">${r.productos.length} producto${r.productos.length === 1 ? '' : 's'} · <b>${conStock}</b> con stock en alguna droguería · <b>${ninguna}</b> no aparece${ninguna === 1 ? '' : 'n'} en ninguna${r.totalErrores ? ` · <b>${r.totalErrores} línea${r.totalErrores === 1 ? '' : 's'} con error (no se consultan)</b>` : ''}</div>
    ${caidas.map(x => `<p class="msg err" style="margin:8px 0">${esc(x.d.nombre)}: no se pudo consultar (${esc(x.e.estado)}).</p>`).join('')}
    <div class="exportar" style="margin:10px 0"><b>Mostrar:</b>
      <select class="campo" id="faltasFiltro" aria-label="Filtro"><option value="todos">Todos</option><option value="hay">Solo los que hay en alguna droguería</option><option value="nohay">Solo los que no hay en ninguna</option></select></div>
    <div class="faltas-tabla"><table><thead><tr><th>Producto</th><th>Cant.</th>${r.droguerias.map(d => `<th>${esc(d.nombre)}</th>`).join('')}</tr></thead><tbody id="faltasCuerpo"></tbody></table></div>
    <div class="acciones"><button class="btn sec mini" type="button" id="faltasCancelar">Quitar esta lista</button></div></div>`;
  $('faltasFiltro').value = filtro;
  $('faltasFiltro').onchange = () => { filtro = v.dataset.filtro = $('faltasFiltro').value; pintarCuerpo(); };

  pintarCuerpo();
  $('faltasCancelar').onclick = () => { ultimaFaltas = null; v.innerHTML = ''; v.dataset.filtro = ''; };
}
