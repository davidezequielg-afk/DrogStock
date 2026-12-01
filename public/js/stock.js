// Pantalla de Stock: búsqueda de productos y lista de resultados por droguería (es pública, no pide usuario).

let filas = [];
let msConsulta = null; // cuánto tardó la última búsqueda (lo informa el servidor)

let SITIOS = [];

fetch('/api/sitios').then(r => r.json()).then(ss => {
  SITIOS = ss;
  if (ss.length === 1) $('sitios').hidden = true; // con una sola droguería no hace falta elegir
  $('sitios').insertAdjacentHTML('beforeend', ss.map(s =>
    `<label class="sitio"><input type="checkbox" value="${esc(s.id)}" ${s.configurado ? 'checked' : ''}><span>${esc(s.nombre)}${s.configurado ? '' : ' <small>· sin configurar</small>'}</span></label>`).join(''));
});

try { $('q').value = (localStorage.getItem('q') || '').replace(/\n+/g, ', '); } catch {}

// Clasifica el texto de stock de cualquier droguería en un estado visual.
function estado(t) {
  const s = String(t).trim().toLowerCase();
  if (/^(si|sí|disponible|hay)\b/.test(s)) return 'ok';
  if (/^(pocos?|bajo|limitado)/.test(s)) return 'low';
  if (/^(no|sin stock|agotado)\b/.test(s) || s === '0') return 'no';
  if (/^\d+/.test(s)) return parseInt(s, 10) > 0 ? 'ok' : 'no';
  return 'neu';
}

// Para comparar sin tildes ni mayúsculas.
const sinTildes = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Nombre comparable entre droguerías: sin tildes, mayúsculas, espacios ni signos.
const claveNombre = n => sinTildes(n).replace(/[^a-z0-9]/g, '');

// ¿Parecen el mismo producto aunque se escriba distinto? Mismas palabras y números, aceptando abreviaturas (SOB / SOBRES).
const palabras = n => sinTildes(n).replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean);
function mismoNombre(a, b) {
  const x = palabras(a), y = palabras(b);
  return x.length === y.length && x.length > 0 && x.every((t, i) => t === y[i] || (/^[a-z]+$/.test(t) && /^[a-z]+$/.test(y[i]) && Math.min(t.length, y[i].length) >= 3 && (t.startsWith(y[i]) || y[i].startsWith(t))));
}

// Junta las filas de UNA búsqueda en productos: el mismo producto de distintas droguerías queda en una sola línea.
// Se une por código de barras y, si no lo hay, por nombre igual (sin tildes, mayúsculas ni espacios).
function agruparProductos(items) {
  const grupos = new Map(), porNombre = new Map();
  const poner = (clave, f) => {
    let k = clave, n = 1;
    while (grupos.get(k)?.celdas[f.drogueria]) k = `${clave}#${++n}`; // dos productos de la misma droguería no se pisan
    if (!grupos.has(k)) grupos.set(k, { celdas: {} });
    grupos.get(k).celdas[f.drogueria] = f;
  };
  for (const f of items.filter(f => f.ean)) { const k = `e:${f.ean}`; if (!porNombre.has(claveNombre(f.nombre))) porNombre.set(claveNombre(f.nombre), k); poner(k, f); }
  for (const f of items.filter(f => !f.ean)) {
    // Sin código de barras: se une al producto de otra droguería que se llame igual (o casi: abreviaturas); si no hay, queda solo.
    const parecido = [...grupos].find(([, g]) => !g.celdas[f.drogueria] && Object.values(g.celdas).some(c => mismoNombre(c.nombre, f.nombre)));
    poner(porNombre.get(claveNombre(f.nombre)) ?? parecido?.[0] ?? `n:${claveNombre(f.nombre)}`, f);
  }
  return [...grupos.values()];
}

function pintar() {
  const soloStock = $('solo')?.checked ?? false;
  const lugar = n => { const i = SITIOS.findIndex(x => x.nombre === n); return i < 0 ? 99 : i; };
  // Droguerías en el orden de la lista (Asoprofarma al final), no en el orden en que respondieron.
  const drogs = [...new Set(filas.map(f => f.drogueria))].sort((a, b) => lugar(a) - lugar(b));
  const variasConsultas = new Set(filas.map(f => f.consulta).filter(c => c !== '*')).size > 1;
  const consultas = [...new Set(filas.map(f => f.consulta))];
  const conAlgunStock = g => Object.values(g.celdas).some(f => estado(f.stock) !== 'no');

  let total = 0, conStock = 0, bloques = '';
  for (const consulta of consultas) {
    const delaConsulta = filas.filter(f => f.consulta === consulta);
    const avisos = delaConsulta.filter(f => f.nombre === '-');
    const caidas = new Set(avisos.filter(f => String(f.stock).startsWith('error')).map(f => f.drogueria)); // droguería que no pudo consultarse
    const grupos = agruparProductos(delaConsulta.filter(f => f.nombre !== '-'));
    total += grupos.length; conStock += grupos.filter(conAlgunStock).length;
    // Primero los productos cuyo nombre EMPIEZA con lo que se escribió; el resto, después, en su orden de siempre.
    const q = consulta === '*' ? '' : sinTildes(consulta);
    const rango = g => q && Object.values(g.celdas).some(f => sinTildes(f.nombre).startsWith(q)) ? 0 : 1;
    const visibles = grupos.filter(g => !soloStock || conAlgunStock(g)).sort((a, b) => rango(a) - rango(b));
    const celda = (g, d) => {
      const f = g.celdas[d];
      if (!f) return caidas.has(d) ? '<span class="chip neu">Sin datos</span>' : '<span class="f-nada">—</span>';
      const pedir = yo?.usuario && !yo.permisos?.pedir ? '' : `<button type="button" class="add" data-i="${filas.indexOf(f)}" title="Agregar al pedido en ${esc(d)}">+ Pedir</button>`;
      return `<span class="chip ${estado(f.stock)}">${esc(f.stock)}</span>${pedir}`;
    };
    const fila = g => {
      const mios = drogs.map(d => g.celdas[d]).filter(Boolean);
      const nombre = mios[0].nombre;
      const otros = mios.filter(f => claveNombre(f.nombre) !== claveNombre(nombre)).map(f => `${f.drogueria}: ${f.nombre}`); // cómo lo llama cada droguería, si difiere
      return `<tr><td class="f-prod"><b>${esc(nombre)}</b>${otros.map(o => `<span class="cod">${esc(o)}</span>`).join('')}</td>${drogs.map(d => `<td class="f-estado">${celda(g, d)}</td>`).join('')}</tr>`;
    };
    const notas = avisos.map(f => `<p class="msg ${String(f.stock).startsWith('error') ? 'err' : ''}" style="margin:6px 0">${esc(f.drogueria)}: ${esc(f.stock)}</p>`).join('');
    const titulo = consulta !== '*' && variasConsultas ? `<h3>${esc(consulta)}</h3>` : '';
    bloques += `<div class="sub">${titulo}${notas}${visibles.length
      ? `<div class="faltas-tabla stock-tabla"><table><thead><tr><th>Producto</th>${drogs.map(d => `<th>${esc(d)}</th>`).join('')}</tr></thead><tbody>${visibles.map(fila).join('')}</tbody></table></div>`
      : `<ul class="lista"><li class="aviso">${grupos.length ? 'Ningún producto con stock para esta búsqueda.' : 'Sin resultados para esta búsqueda.'}</li></ul>`}</div>`;
  }
  $('resultados').innerHTML = `<div class="barra"><div class="resumen"><b>${total}</b> productos · <b>${conStock}</b> con stock en alguna droguería${msConsulta != null ? ` · ${(msConsulta / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : ''}</div>
    <label class="switch"><input type="checkbox" id="solo" ${soloStock ? 'checked' : ''}> Solo con stock</label></div>${bloques}`;
  $('solo').onchange = pintar;
  document.querySelectorAll('.add').forEach(b => { b.onclick = () => agregar(filas[b.dataset.i], b); });
}

$('form').onsubmit = async ev => {
  ev.preventDefault();
  const productos = $('q').value.split(',').map(s => s.trim()).filter(Boolean);
  const sitios = [...document.querySelectorAll('#sitios input:checked')].map(i => i.value);
  try { localStorage.setItem('q', $('q').value); } catch {}
  if (!productos.length) { $('q').focus(); return; }
  if (!sitios.length) { $('resultados').innerHTML = '<p class="vacio">Elegí al menos una droguería.</p>'; return; }
  $('buscar').disabled = true;
  $('resultados').innerHTML = '<div class="carga"><span class="spin"></span>Consultando droguerías…</div>';
  try {
    const r = await fetch('/api/stock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productos, sitios }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    filas = d.filas; msConsulta = d.ms ?? null;
    pintar();
    $('q').select(); // el buscador queda a la vista: se puede escribir otra cosa enseguida
  } catch (e) {
    $('resultados').innerHTML = `<ul class="lista" style="margin-top:36px"><li class="aviso err">No se pudo consultar: ${esc(e.message)}</li></ul>`;
  }
  $('buscar').disabled = false;
};
