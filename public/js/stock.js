// Pantalla de Stock: búsqueda de productos y lista de resultados por droguería (es pública, no pide usuario).

let filas = [];
let msConsulta = null; // cuánto tardó la última búsqueda (lo informa el servidor)
let verificando = false; // se está confirmando por código de barras (segundo paso, en segundo plano)
let numeroBusqueda = 0;  // identifica la búsqueda vigente: si el usuario busca otra cosa, la respuesta tardía de la anterior se descarta
let paginaDe = {};       // página que se está mirando en cada búsqueda (por el texto buscado)
let confirmados = new Set(); // códigos de barras ya confirmados en las otras droguerías ("consulta|código")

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

// Droguerías en el orden de la lista (Asoprofarma al final), no en el orden en que respondieron.
const lugarDe = n => { const i = SITIOS.findIndex(x => x.nombre === n); return i < 0 ? 99 : i; };
// El nombre que se ve en la línea: el de la primera droguería (en ese orden) que tiene el producto.
const nombreVisible = g => Object.values(g.celdas).sort((a, b) => lugarDe(a.drogueria) - lugarDe(b.drogueria))[0].nombre;

// Ordena y agrupa lo encontrado: un bloque por cada texto buscado, con sus productos (uno por línea).
function armarBloques() {
  const soloStock = $('solo')?.checked ?? false;
  const conAlgunStock = g => Object.values(g.celdas).some(f => estado(f.stock) !== 'no');
  return [...new Set(filas.map(f => f.consulta))].map(consulta => {
    const delaConsulta = filas.filter(f => f.consulta === consulta);
    const avisos = delaConsulta.filter(f => f.nombre === '-');
    const caidas = new Set(avisos.filter(f => String(f.stock).startsWith('error')).map(f => f.drogueria)); // droguería que no pudo consultarse
    const grupos = agruparProductos(delaConsulta.filter(f => f.nombre !== '-'));
    // Primero los productos cuyo nombre EMPIEZA con lo que se escribió; después, por orden alfabético. El orden es siempre el mismo
    // (aunque la confirmación por código de barras vaya sumando datos) para que las páginas no se muevan.
    const q = consulta === '*' ? '' : sinTildes(consulta);
    const nombreDe = g => sinTildes(nombreVisible(g));
    const rango = g => q && Object.values(g.celdas).some(f => sinTildes(f.nombre).startsWith(q)) ? 0 : 1;
    const ordenados = [...grupos].sort((a, b) => rango(a) - rango(b) || nombreDe(a).localeCompare(nombreDe(b), 'es', { numeric: true }));
    return { consulta, avisos, caidas, grupos, ordenados, visibles: ordenados.filter(g => !soloStock || conAlgunStock(g)), conAlgunStock };
  });
}

function pintar() {
  const soloStock = $('solo')?.checked ?? false;
  const drogs = [...new Set(filas.map(f => f.drogueria))].sort((a, b) => lugarDe(a) - lugarDe(b));
  const variasConsultas = new Set(filas.map(f => f.consulta).filter(c => c !== '*')).size > 1;

  let total = 0, conStock = 0, bloques = '';
  for (const { consulta, avisos, caidas, grupos, visibles, conAlgunStock } of armarBloques()) {
    total += grupos.length; conStock += grupos.filter(conAlgunStock).length;
    const { pagina, items } = pedazoDePagina(visibles, paginaDe[consulta] ?? 1);
    paginaDe[consulta] = pagina;
    const celda = (g, d) => {
      const f = g.celdas[d];
      if (!f) return caidas.has(d) ? `<span class="chip neu" title="No se pudo consultar ${esc(d)}">Sin datos</span>` : `<span class="f-nada" title="${esc(d)} no tiene este producto">—</span>`;
      return `<span class="chip ${estado(f.stock)}" title="${esc(d)}: ${esc(f.nombre)}${f.ean ? ` · código ${esc(f.ean)}` : ''}">${esc(f.stock)}</span>`;   // al pasar el mouse se ve cómo lo llama esa droguería y su código de barras
    };
    const fila = g => {
      return `<tr><td class="f-prod"><b>${esc(nombreVisible(g))}</b></td>${drogs.map(d => `<td class="f-estado">${celda(g, d)}</td>`).join('')}</tr>`;
    };
    const notas = avisos.map(f => htmlDeAviso(f, yo?.rol === 'admin', esc)).join('');
    const hayAusentes = items.some(g => drogs.some(d => !g.celdas[d]));
    const hayCaidas = caidas.size > 0 && items.some(g => [...caidas].some(d => !g.celdas[d]));
    const leyenda = hayAusentes || hayCaidas ? `<p class="ayuda leyenda">${hayAusentes ? '<b>—</b> esa droguería no tiene el producto.' : ''}${hayAusentes && hayCaidas ? ' ' : ''}${hayCaidas ? '<b>Sin datos</b>: no se pudo consultar esa droguería.' : ''}</p>` : '';
    const titulo = consulta !== '*' && variasConsultas ? `<h3>${esc(consulta)}</h3>` : '';
    bloques += `<div class="sub">${titulo}${notas}${visibles.length
      ? `<div class="faltas-tabla stock-tabla"><table><thead><tr><th>Producto</th>${drogs.map(d => `<th>${esc(d)}</th>`).join('')}</tr></thead><tbody>${items.map(fila).join('')}</tbody></table></div>${leyenda}${htmlPaginador(consulta, visibles.length, pagina)}`
      : `<ul class="lista"><li class="aviso">${grupos.length ? 'Ningún producto con stock para esta búsqueda.' : 'Sin resultados para esta búsqueda.'}</li></ul>`}</div>`;
  }
  $('resultados').innerHTML = `<div class="barra"><div class="resumen"><b>${total}</b> productos · <b>${conStock}</b> con stock en alguna droguería${msConsulta != null ? ` · ${(msConsulta / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : ''}${verificando ? ' · <span class="verif" title="Puede juntar en una sola línea productos que son el mismo escritos distinto"><span class="spin"></span>confirmando por código de barras…</span>' : ''}</div>
    <label class="switch"><input type="checkbox" id="solo" ${soloStock ? 'checked' : ''}> Solo con stock</label></div>${bloques}`;
  $('solo').onchange = () => { paginaDe = {}; pintar(); };
  // Al cambiar de página, la confirmación por código de barras sigue por ahí (la página que se mira va primero).
  engancharPaginadores($('resultados'), (consulta, p) => { paginaDe[consulta] = p; pintar(); $('resultados').scrollIntoView({ block: 'start' }); });
}

// --- Confirmación por código de barras, de a una página de productos por vez ----------------------------------------
// Las droguerías responden primero con lo que encuentran por nombre. Después se confirma por código de barras en las que no
// lo trajeron: primero los productos de la página que se está mirando, y en segundo plano la siguiente, y la siguiente...
const claveEan = (consulta, ean) => `${consulta}|${ean}`;
const eansDe = g => [...new Set(Object.values(g.celdas).map(f => f.ean).filter(Boolean))];
const sinConfirmar = (b, g) => eansDe(g).some(e => !confirmados.has(claveEan(b.consulta, e)));

// Los próximos productos a confirmar: los de la página actual, después los de las páginas que siguen (y las anteriores al final).
function proximoLote() {
  const pendientes = [];
  for (const b of armarBloques()) {
    const actual = paginaDe[b.consulta] ?? 1, n = totalPaginas(b.visibles.length);
    const cerca = new Map(b.visibles.map((g, i) => [g, (Math.floor(i / POR_PAGINA) + 1 - actual + n) % n]));   // 0 = la página que se mira
    for (const g of b.ordenados) if (sinConfirmar(b, g)) pendientes.push({ b, g, d: cerca.get(g) ?? 999 });
  }
  pendientes.sort((x, y) => x.d - y.d);   // (estable: dentro de cada página queda el orden de la pantalla)
  return pendientes.slice(0, POR_PAGINA);
}

async function confirmarPorCodigo(esta, productos, sitios, pedir) {
  for (let vuelta = 0; vuelta < 100 && esta === numeroBusqueda; vuelta++) {
    const lote = proximoLote();
    if (!lote.length) break;
    const consultas = [...new Set(lote.map(x => x.b.consulta))];
    const eans = [...new Set(lote.flatMap(x => eansDe(x.g)))];
    const enviadas = new Set(filas.filter(f => consultas.includes(f.consulta)));   // (todas las de esos textos: así un hallado por nombre se reemplaza por el confirmado)
    for (const x of lote) for (const e of eansDe(x.g)) confirmados.add(claveEan(x.b.consulta, e));   // pase lo que pase, no se repite
    try {
      const v = await pedir('/api/stock/verificar', { productos: consultas, sitios, filas: [...enviadas], eans });
      if (esta !== numeroBusqueda) return;
      filas = filas.filter(f => !enviadas.has(f)).concat(v.filas);   // (el tiempo que se muestra es el de ver los resultados; la confirmación va aparte)
    } catch { /* sin confirmación para estos productos: queda lo que ya se muestra */ }
    if (esta !== numeroBusqueda) return;
    verificando = proximoLote().length > 0;
    pintar();
  }
  if (esta === numeroBusqueda && verificando) { verificando = false; pintar(); }
}

$('form').onsubmit = async ev => {
  ev.preventDefault();
  const productos = $('q').value.split(',').map(s => s.trim()).filter(Boolean);
  const sitios = [...document.querySelectorAll('#sitios input:checked')].map(i => i.value);
  try { localStorage.setItem('q', $('q').value); } catch {}
  if (!productos.length) { $('q').focus(); return; }
  if (!sitios.length) { $('resultados').innerHTML = '<p class="vacio">Elegí al menos una droguería.</p>'; return; }
  const esta = ++numeroBusqueda;
  verificando = false; paginaDe = {}; confirmados = new Set();
  $('buscar').disabled = true;
  $('resultados').innerHTML = '<div class="carga"><span class="spin"></span>Consultando droguerías…</div>';
  const pedir = async (ruta, cuerpo) => {
    const r = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  };
  try {
    const d = await pedir('/api/stock', { productos, sitios });
    if (esta !== numeroBusqueda) return;
    filas = d.filas; msConsulta = d.ms ?? null;
    // Las búsquedas por código y las de una sola droguería no necesitan confirmación.
    for (const b of armarBloques()) for (const g of b.grupos) if (sitios.length < 2 || /^\d{5,}$/.test(b.consulta)) eansDe(g).forEach(e => confirmados.add(claveEan(b.consulta, e)));
    verificando = proximoLote().length > 0;
    pintar();
    $('q').select(); // el buscador queda a la vista: se puede escribir otra cosa enseguida
    $('buscar').disabled = false;
    if (verificando) await confirmarPorCodigo(esta, productos, sitios, pedir);
  } catch (e) {
    if (esta !== numeroBusqueda) return;
    $('resultados').innerHTML = `<ul class="lista" style="margin-top:36px"><li class="aviso err">No se pudo consultar: ${esc(e.message)}</li></ul>`;
    $('buscar').disabled = false;
  }
};
