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

function pintar() {
  const soloStock = $('solo')?.checked ?? false;
  const productos = filas.filter(f => f.nombre !== '-');
  const conStock = productos.filter(f => estado(f.stock) !== 'no').length;
  // Una sección por droguería (en el orden en que respondieron) y, dentro, una lista por cada búsqueda.
  const porDrogueria = new Map();
  for (const f of filas) {
    if (!porDrogueria.has(f.drogueria)) porDrogueria.set(f.drogueria, new Map());
    const porConsulta = porDrogueria.get(f.drogueria);
    if (!porConsulta.has(f.consulta)) porConsulta.set(f.consulta, []);
    porConsulta.get(f.consulta).push(f);
  }
  const variasConsultas = new Set(filas.map(f => f.consulta).filter(c => c !== '*')).size > 1;

  let html = `<div class="barra"><div class="resumen"><b>${productos.length}</b> productos · <b>${conStock}</b> con stock${msConsulta != null ? ` · ${(msConsulta / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : ''}</div>
    <label class="switch"><input type="checkbox" id="solo" ${soloStock ? 'checked' : ''}> Solo con stock</label></div><div class="cols">`;
  // Droguerías en el orden de la lista (Asoprofarma al final), no en el orden en que respondieron.
  const lugar = n => { const i = SITIOS.findIndex(x => x.nombre === n); return i < 0 ? 99 : i; };
  for (const [drogueria, porConsulta] of [...porDrogueria].sort((a, b) => lugar(a[0]) - lugar(b[0]))) {
    const suyas = [...porConsulta.values()].flat();
    const prods = suyas.filter(f => f.nombre !== '-');
    const hay = prods.filter(f => estado(f.stock) !== 'no').length;
    const resumenDrog = prods.length ? `${prods.length} productos · ${hay} con stock` : '';
    let bloques = '';
    for (const [consulta, items] of porConsulta) {
      // Primero los productos cuyo nombre EMPIEZA con lo que se escribió; el resto, después, en su orden de siempre.
      const q = consulta === '*' ? '' : sinTildes(consulta);
      const rango = f => f.nombre === '-' ? 0 : q && sinTildes(f.nombre).startsWith(q) ? 1 : 2;
      const visibles = items.filter(f => !soloStock || f.nombre === '-' || estado(f.stock) !== 'no').sort((a, b) => rango(a) - rango(b));
      let i = 0;
      const filasHtml = visibles.map(f => {
        if (f.nombre === '-') {
          const err = String(f.stock).startsWith('error');
          return `<li class="aviso ${err ? 'err' : ''}">${esc(f.stock)}</li>`;
        }
        return `<li class="fila" style="--i:${Math.min(i++, 14)}"><div class="nombre">${esc(f.nombre)}</div><div class="acc"><span class="chip ${estado(f.stock)}">${esc(f.stock)}</span>${yo?.usuario && !yo.permisos?.pedir ? '' : `<button type="button" class="add" data-i="${filas.indexOf(f)}" title="Agregar al pedido">+ Pedir</button>`}</div></li>`;
      }).join('') || `<li class="aviso">Ningún producto con stock para esta búsqueda.</li>`;
      const titulo = consulta !== '*' && variasConsultas ? `<h3>${esc(consulta)}</h3>` : '';
      bloques += `<div class="sub">${titulo}<ul class="lista">${filasHtml}</ul></div>`;
    }
    html += `<section class="drog"><h2>${esc(drogueria)}<span>${esc(resumenDrog)}</span></h2>${bloques}</section>`;
  }
  html += '</div>';
  $('resultados').innerHTML = html;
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
