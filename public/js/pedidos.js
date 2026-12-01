// Pedidos recibidos (encargado/admin) y "Mis pedidos" (usuario): exportar, importar, lista de faltas y seguimiento de faltantes.

const ETIQUETA = { pendiente: ['low', 'Pendiente'], en_carrito: ['ok', 'En carrito'], enviado: ['ok', 'Enviado'], rechazado: ['no', 'Rechazado'], cancelado: ['neu', 'Cancelado'] };

// Estado de un pedido entero: el "más abierto" de sus droguerías.
const ORDEN_ESTADO = ['pendiente', 'en_carrito', 'enviado', 'rechazado', 'cancelado'];
const estadoPedido = p => ORDEN_ESTADO.find(e => Object.values(p.envios).some(x => x.estado === e)) || 'pendiente';
// Filtros de la lista de pedidos y cuántos se muestran de una vez.
const FILTROS_ESTADO = [['todos', 'Todos'], ['abiertos', 'Abiertos (pendientes o en carrito)'], ['pendiente', 'Pendientes'], ['en_carrito', 'En carrito'], ['enviado', 'Enviados'], ['rechazado', 'Rechazados'], ['cancelado', 'Cancelados']];
let filtroEstado = null, filtroUsuario = '', filtroTexto = '', verHasta = 20;

const chipEstado = e => `<span class="chip ${ETIQUETA[e.estado][0]}">${ETIQUETA[e.estado][1]}</span>`;

let subPedidos = 'pedidos';
let ultimoMensaje = null;

const EXPORTABLES = ['suizo', 'delsud', 'asoprofarma']; // droguerías con formato de archivo de pedido

const idDe = nombre => (SITIOS.find(x => x.nombre === nombre) || {}).id;

// Disponibilidad en vivo de los productos en falta: mientras esta vista está abierta se vuelve a consultar sola.
let intervaloVivoMs = 30_000;
let sondeoFaltantes = null;
const hace = iso => { const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `hace ${s} s` : s < 3600 ? `hace ${Math.floor(s / 60)} min` : `hace ${Math.floor(s / 3600)} h`; };
setInterval(() => document.querySelectorAll('[data-ts]').forEach(el => { el.textContent = hace(el.dataset.ts); }), 1000); // las edades se mantienen al día

const ESTADO_FALTANTE = { en_falta: ['no', 'En falta'], disponible: ['ok', '¡Hay stock!'], resuelto: ['neu', 'Resuelto'] };

// Descarga un archivo pedido al servidor (con la sesión) y avisa si quedaron productos sin código de barras.
async function descargar(url) {
  const r = await fetch(url);
  if (r.status === 401) { location.replace('/login'); throw new Error('Sesión vencida'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo exportar');
  const omitidos = JSON.parse(decodeURIComponent(r.headers.get('X-Omitidos') || '%5B%5D'));
  const nombre = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'pedido.txt';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob()); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return { nombre, lineas: Number(r.headers.get('X-Lineas')), omitidos };
}

async function pintarPedidos(mensaje, silencioso = false) {
  // Un refresco en vivo no debe borrar el aviso que se acaba de mostrar (p. ej. «Pedido #3 enviado»).
  if (mensaje) ultimoMensaje = mensaje; else if (silencioso) mensaje = ultimoMensaje; else ultimoMensaje = null;
  const P = yo.permisos || {}; // lo que el administrador habilitó para este rol
  const veFaltas = Boolean(P.faltantes || P.verFaltantes);
  if (!veFaltas && subPedidos === 'faltantes') subPedidos = 'pedidos';
  if (!silencioso) $('vPedidos').innerHTML = '<div class="carga"><span class="spin"></span>Cargando…</div>';
  const [lista, faltas, seg] = await Promise.all([api('/api/pedidos'), api('/api/faltantes'), api('/api/seguimiento')]);
  const abiertas = faltas.filter(f => f.estado !== 'resuelto');
  let html = mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '';
  html += `<div class="sub-tabs"><button class="tab" data-sub="pedidos" aria-selected="${subPedidos === 'pedidos'}" type="button">Pedidos</button>
    ${veFaltas || abiertas.length ? `<button class="tab" data-sub="faltantes" aria-selected="${subPedidos === 'faltantes'}" type="button">Productos en falta<span class="n">${abiertas.length}</span></button>` : ''}</div>`;
  html += subPedidos === 'faltantes' ? htmlFaltantes(faltas, Boolean(P.faltantes), seg) : htmlListaPedidos(lista, P);
  $('vPedidos').innerHTML = html;
  pintarEstadoVivo();
  // En la vista de faltantes: cada `intervaloVivoMs` el encargado consulta de verdad a las droguerías y todos refrescan lo guardado.
  clearTimeout(sondeoFaltantes);
  if (subPedidos === 'faltantes' && abiertas.length) {
    sondeoFaltantes = setTimeout(async () => {
      if ($('vPedidos').hidden || subPedidos !== 'faltantes' || document.visibilityState !== 'visible') return;   // solo si se está mirando
      if (P.faltantes) await api('/api/faltantes/revisar', { vivo: true }).catch(() => {});
      if (!$('vPedidos').hidden && subPedidos === 'faltantes') pintarPedidos(undefined, true).catch(() => {});
    }, intervaloVivoMs);
  }
  const recargar = (m, err) => pintarPedidos(m && { texto: m, err });
  const accion = (sel, fn) => document.querySelectorAll(sel).forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await fn(b); } catch (e) { recargar(e.message, true); }
  });
  document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { subPedidos = b.dataset.sub; pintarPedidos(); });

  // --- Pedidos
  accion('[data-a]', async b => {
    await api(`/api/pedidos/${b.dataset.p}/resolver`, { drogueria: b.dataset.d, estado: b.dataset.a });
    recargar();
  });
  const exportar = async url => {
    const r = await descargar(url);
    aviso(`✓ Pedido exportado: ${r.nombre} (${r.lineas} producto${r.lineas === 1 ? '' : 's'})`, 'ok');
    if (r.omitidos.length) aviso(`⚠ ${r.omitidos.length} producto${r.omitidos.length === 1 ? '' : 's'} sin código de barras no se incluyó`, 'alerta');
    recargar(r.omitidos.length ? `No se incluyeron ${r.omitidos.length} sin código de barras: ${r.omitidos.join(', ')}. Completá el código en el pedido y volvé a exportar.` : undefined, r.omitidos.length > 0);
  };
  // --- Importar un archivo de pedido: primero se muestra qué se va a cargar y recién después se crea
  if ($('impElegir')) {
    $('impElegir').onclick = () => $('impArchivo').click();
    $('impArchivo').onchange = async () => {
      const f = $('impArchivo').files[0]; if (!f) return;
      $('impArchivo').value = '';
      const vista = $('impVista');
      try {
        if (f.size === 0) throw new Error(`El archivo «${f.name}» está vacío (pesa 0 bytes). Revisá que sea el archivo correcto: si lo exportaste antes, volvé a exportarlo.`);
        if (f.size > 600_000) throw new Error('El archivo es demasiado grande (máximo 600 KB).');
        const base = s => s.toLowerCase().replace(/\.[^.]*$/, '');
        const id = (SITIOS.find(x => x.archivo && base(x.archivo) === base(f.name)) || SITIOS.find(x => EXPORTABLES.includes(x.id) && f.name.toLowerCase().includes(x.id)) || {}).id; // adivina la droguería por el nombre
        if (/falta/i.test(f.name)) $('impDrogueria').value = 'todas'; // una lista de faltas: se ve en todas las droguerías
        else if (id) $('impDrogueria').value = id;
        const bytes = new Uint8Array(await f.arrayBuffer());
        let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
        const cuerpo = { drogueria: $('impDrogueria').value, archivo: btoa(bin), nombre: f.name };
        if ($('impDrogueria').value === 'todas') {
          vista.innerHTML = '<div class="carga"><span class="spin"></span>Buscando cada producto en las droguerías…</div>';
          const lista = await api('/api/importar/buscar', { archivo: cuerpo.archivo, nombre: f.name });
          return mostrarFaltas(vista, lista, f.name, recargar);
        }
        const r = await api('/api/importar', cuerpo);
        const nombreDrog = $('impDrogueria').selectedOptions[0].textContent;
        vista.innerHTML = `<div class="tarjeta"><h3>Importar ${esc(f.name)} → ${esc(nombreDrog)}</h3>
          <div class="meta">${r.total} producto${r.total === 1 ? '' : 's'} para cargar${r.totalErrores ? ` · <b>${r.totalErrores} línea${r.totalErrores === 1 ? '' : 's'} con error (no se importan)</b>` : ''}</div>
          <ul>${r.muestra.map(i => `<li><span>${esc(i.nombre)} <span class="cod">${esc(i.ean)}</span></span><b>× ${i.cantidad}</b></li>`).join('')}${r.total > r.muestra.length ? `<li class="cod">… y ${r.total - r.muestra.length} más</li>` : ''}</ul>
          ${r.errores.length ? `<div class="notas">${r.errores.map(e => `<div>Línea ${e.linea}: ${esc(e.motivo)}</div>`).join('')}</div>` : ''}
          <div class="acciones"><button class="btn mini" type="button" id="impConfirmar">Crear el pedido</button><button class="btn sec mini" type="button" id="impLista">Solo agregar a la lista de productos</button><button class="btn sec mini" type="button" id="impCancelar">Cancelar</button></div></div>`;
        $('impCancelar').onclick = () => { vista.innerHTML = ''; };
        $('impLista').onclick = async ev => {
          ev.target.disabled = true;
          try {
            const c = await api('/api/importar', { ...cuerpo, modo: 'lista' });
            aviso(`✓ ${c.agregados} producto${c.agregados === 1 ? '' : 's'} nuevo${c.agregados === 1 ? '' : 's'} en la lista (de ${c.total})`, 'ok');
            vista.innerHTML = '';
          } catch (e) { aviso(e.message, 'alerta'); ev.target.disabled = false; }
        };
        $('impConfirmar').onclick = async ev => {
          ev.target.disabled = true;
          try {
            const c = await api('/api/importar', { ...cuerpo, confirmar: true });
            aviso(`✓ Pedido #${c.pedido.id} importado (${c.total} producto${c.total === 1 ? '' : 's'})`, 'ok');
            // Enseguida se consulta el stock en la droguería de cada archivo, así el pedido ya aparece con su disponibilidad.
            ev.target.textContent = 'Consultando stock…';
            const resumen = [];
            for (const d of [...new Set(c.pedido.items.map(i => i.drogueria))]) {
              try { const r = await api(`/api/pedidos/${c.pedido.id}/stock`, { drogueria: d }); resumen.push(`${r.conStock} de ${r.revisados} con stock en ${d}`); }
              catch (e2) { resumen.push(`no se pudo consultar ${d}: ${e2.message}`); }
            }
            recargar(`Pedido #${c.pedido.id}: ${resumen.join(' · ')}.`);
          } catch (e) { recargar(e.message, true); }
        };
      } catch (e) { vista.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; }
    };
  }
  document.querySelectorAll('[data-filtro]').forEach(el => el.onchange = el.oninput = () => {
    const k = el.dataset.filtro;
    if (k === 'estado') filtroEstado = el.value; else if (k === 'usuario') filtroUsuario = el.value; else filtroTexto = el.value;
    verHasta = 20;
    clearTimeout(el._t); el._t = setTimeout(async () => { await pintarPedidos(undefined, true); const n = document.querySelector(`[data-filtro="${k}"]`); if (k === 'texto' && n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, k === 'texto' ? 250 : 0);
  });
  accion('[data-mas]', () => { verHasta += 20; return pintarPedidos(undefined, true); });
  accion('[data-cancelp]', async b => {
    if (!confirm(`¿Cancelar el pedido ${b.dataset.cancelp}? Queda registrado como cancelado.`)) { b.disabled = false; return; }
    await api(`/api/pedidos/${b.dataset.cancelp}/cancelar`, {});
    recargar(`Pedido ${b.dataset.cancelp} cancelado.`);
  });
  accion('[data-elimp]', async b => {
    if (!confirm(`¿Eliminar el pedido ${b.dataset.elimp}? No se puede deshacer.`)) return;
    await api(`/api/pedidos/${b.dataset.elimp}/eliminar`, {});
    recargar(`Pedido ${b.dataset.elimp} eliminado.`);
  });
  accion('[data-exp]', b => exportar(`/api/exportar?drogueria=${encodeURIComponent(b.dataset.exp)}`));
  accion('[data-expp]', b => exportar(`/api/exportar?drogueria=${encodeURIComponent(b.dataset.expd)}&pedido=${b.dataset.expp}${b.closest('.acciones').querySelector('[data-solo]')?.checked ? '&soloStock=1' : ''}`));
  accion('[data-stockp]', async b => {
    b.textContent = 'Consultando la droguería…';
    const r = await api(`/api/pedidos/${b.dataset.stockp}/stock`, { drogueria: b.dataset.stockd });
    recargar(`${r.conStock} de ${r.revisados} productos con stock en ${b.dataset.stockd}${r.sinCodigo ? ` · ${r.sinCodigo} sin código de barras (no se pueden consultar)` : ''}${r.errores.length ? ` · No se pudo consultar: ${r.errores.join(' · ')}` : ''}.`, r.errores.length > 0);
  });
  accion('[data-ean-guardar]', async b => {
    const inp = b.previousElementSibling;
    await api(`/api/pedidos/${b.dataset.p}/ean`, { drogueria: b.dataset.d, nombre: b.dataset.n, ean: inp.value });
    recargar('Código de barras guardado.');
  });
  accion('[data-falta]', async b => {
    await api(`/api/pedidos/${b.dataset.p}/falta`, { drogueria: b.dataset.d, nombre: b.dataset.n, ean: b.dataset.e });
    recargar('Agregado al seguimiento de productos en falta.');
  });

  // --- Faltantes
  accion('[data-revisar]', async b => {
    const r = await api('/api/faltantes/revisar', b.dataset.revisar ? { id: Number(b.dataset.revisar) } : {});
    recargar(r.ahoraDisponibles.length ? `¡Hay stock de: ${r.ahoraDisponibles.join(', ')}!` : `Revisados ${r.revisados}. Todavía no hay stock${r.sinDato.length ? ` (no se pudo ubicar: ${r.sinDato.join(', ')})` : ''}.`);
  });
  accion('[data-fean]', async b => {
    await api(`/api/faltantes/${b.dataset.fean}/ean`, { ean: b.previousElementSibling.value });
    await api('/api/faltantes/revisar', { id: Number(b.dataset.fean) }).catch(() => {});   // enseguida se ve en las otras droguerías
    recargar('Código de barras guardado: ya se ve la disponibilidad en las otras droguerías.');
  });
  accion('[data-nota]', async b => {
    const texto = prompt('Nota de seguimiento (por ejemplo: "llamé al viajante, llega el jueves"):');
    if (!texto) return recargar();
    await api(`/api/faltantes/${b.dataset.nota}/nota`, { texto });
    recargar('Nota agregada.');
  });
  accion('[data-estado]', async b => {
    await api(`/api/faltantes/${b.dataset.id}/estado`, { estado: b.dataset.estado });
    recargar();
  });
}

// Lista de faltas: cada producto en cada droguería (dónde aparece y con qué estado) y la opción de agregarlo al pedido.
function mostrarFaltas(vista, r, nombreArchivo, recargar) {
  const n = r.droguerias.length;
  const conStock = r.productos.filter(p => p.droguerias.some(d => d.clase === 'ok' || d.clase === 'low')).length;
  const ninguna = r.productos.filter(p => !p.droguerias.some(d => d.encontrado)).length;
  const caidas = r.droguerias.map((d, j) => ({ d, e: r.productos[0]?.droguerias[j] })).filter(x => x.e?.error && r.productos.every(p => p.droguerias.find(y => y.id === x.d.id)?.error));
  const fila = (p, i) => `<div class="fila-faltas">
      <div><b>${esc(p.nombre)}</b><br><span class="cod">${esc(p.ean)}</span></div>
      <input class="cant" type="number" min="1" max="999" value="${p.cantidad}" data-fq="${i}" aria-label="Cantidad de ${esc(p.nombre)}">
      ${p.droguerias.map((d, j) => `<div class="celda-f"><span class="chip ${d.clase}">${esc(d.encontrado ? d.estado : (d.error ? 'Sin datos' : 'No aparece'))}</span>
        ${d.encontrado ? `<label><input type="checkbox" data-fi="${i}" data-fj="${j}"> Agregar</label>${d.nombrePortal ? `<span class="cod" title="${esc(d.nombrePortal)}">${esc(d.nombrePortal)}</span>` : ''}` : ''}</div>`).join('')}</div>`;
  vista.innerHTML = `<div class="tarjeta"><h3>${esc(nombreArchivo)} → todas las droguerías</h3>
    <div class="meta">${r.productos.length} producto${r.productos.length === 1 ? '' : 's'} · ${conStock} con stock en alguna droguería · ${ninguna} no aparece${ninguna === 1 ? '' : 'n'} en ninguna${r.totalErrores ? ` · <b>${r.totalErrores} línea${r.totalErrores === 1 ? '' : 's'} con error (no se consultan)</b>` : ''}</div>
    ${caidas.map(x => `<p class="msg err" style="margin:8px 0">${esc(x.d.nombre)}: no se pudo consultar (${esc(x.e.estado)}).</p>`).join('')}
    <div class="tabla-faltas"><div class="fila-faltas cab" style="--n:${n}"><div>Producto</div><div>Cantidad</div>${r.droguerias.map(d => `<div>${esc(d.nombre)}</div>`).join('')}</div>
      <div style="--n:${n}">${r.productos.map(fila).join('')}</div></div>
    <div class="acciones"><button class="btn mini" type="button" id="faltasAgregar" disabled>Agregar al pedido</button>
      <button class="btn sec mini" type="button" id="faltasMarcar">Marcar la primera con stock</button>
      <button class="btn sec mini" type="button" id="faltasCancelar">Cancelar</button></div>
    <p class="ayuda">Lo que agregues queda como un pedido nuevo a tu nombre, listo para <b>Exportar pendientes</b>.</p></div>`;
  vista.querySelectorAll('.fila-faltas').forEach(f => f.style.setProperty('--n', n));
  const marcas = () => [...vista.querySelectorAll('[data-fi]')];
  const actualizar = () => { const k = marcas().filter(c => c.checked).length; $('faltasAgregar').disabled = !k; $('faltasAgregar').textContent = k ? `Agregar ${k} al pedido` : 'Agregar al pedido'; };
  vista.addEventListener('change', actualizar);
  $('faltasCancelar').onclick = () => { vista.innerHTML = ''; };
  $('faltasMarcar').onclick = () => {
    marcas().forEach(c => { c.checked = false; });
    r.productos.forEach((p, i) => {
      const j = p.droguerias.findIndex(d => d.clase === 'ok');
      const k = j >= 0 ? j : p.droguerias.findIndex(d => d.clase === 'low');
      if (k >= 0) vista.querySelector(`[data-fi="${i}"][data-fj="${k}"]`).checked = true;
    });
    actualizar();
  };
  $('faltasAgregar').onclick = async ev => {
    const items = marcas().filter(c => c.checked).map(c => {
      const p = r.productos[c.dataset.fi], d = p.droguerias[c.dataset.fj];
      const cantidad = Math.max(1, Math.min(999, parseInt(vista.querySelector(`[data-fq="${c.dataset.fi}"]`).value, 10) || 1));
      return { drogueria: d.nombre, nombre: d.nombrePortal || p.nombre, cantidad, ean: p.ean, stock: d.estado };
    });
    ev.target.disabled = true;
    try {
      const ped = await api('/api/pedidos', { items, nota: `Desde la lista de faltas ${nombreArchivo}` });
      aviso(`✓ Pedido #${ped.id} creado con ${ped.items.length} producto${ped.items.length === 1 ? '' : 's'}`, 'ok');
      recargar();
    } catch (e) { aviso(e.message, 'alerta'); ev.target.disabled = false; }
  };
}

function htmlListaPedidos(todos, P) {
  let html = '';
  if (filtroEstado === null) filtroEstado = P.verTodos ? 'abiertos' : 'todos';
  if (P.exportar) {
    const botones = SITIOS.filter(x => EXPORTABLES.includes(x.id)).map(x => `<button class="btn sec mini" type="button" data-exp="${esc(x.id)}">${esc(x.nombre)}</button>`).join('');
    html += `<div class="exportar"><b>Exportar pendientes:</b>${botones}<span class="ayuda" style="margin:0 0 0 4px">Un archivo por droguería con todo lo pendiente, listo para subir a su portal.</span></div>`;
    const opciones = `<option value="todas">Lista de faltas (formato Suizo) → ver en todas</option>` + SITIOS.filter(x => EXPORTABLES.includes(x.id)).map(x => `<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('');
    html += `<div class="exportar"><b>Importar pedido:</b><select class="campo" id="impDrogueria" aria-label="Droguería del archivo">${opciones}</select>
      <input type="file" id="impArchivo" accept=".txt,.TXT,text/plain,*/*" hidden>
      <button class="btn sec mini" type="button" id="impElegir">Elegir archivo…</button>
      <span class="ayuda" style="margin:0 0 0 4px">Un archivo con el formato de la droguería (código de barras, cantidad y nombre). Se arma un pedido a tu nombre.</span></div>
      <div id="impVista"></div>`;
  }
  const texto = filtroTexto.trim().toLowerCase();
  const coincide = p => {
    const e = estadoPedido(p);
    if (filtroEstado === 'abiertos' ? !['pendiente', 'en_carrito'].includes(e) : filtroEstado !== 'todos' && e !== filtroEstado) return false;
    if (filtroUsuario && p.usuario !== filtroUsuario) return false;
    return !texto || `#${p.id} ${p.id} ${p.usuario} ${p.nota || ''} ${p.items.map(i => `${i.nombre} ${i.ean || ''}`).join(' ')}`.toLowerCase().includes(texto);
  };
  const lista = todos.filter(coincide);
  if (todos.length > 1 || filtroEstado !== 'todos') {
    const usuariosDe = [...new Set(todos.map(p => p.usuario))].sort();
    html += `<div class="exportar" style="flex-wrap:wrap"><b>Filtrar:</b>
      <select class="campo" data-filtro="estado" aria-label="Estado">${FILTROS_ESTADO.map(([v, t]) => `<option value="${v}" ${filtroEstado === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${P.verTodos && usuariosDe.length > 1 ? `<select class="campo" data-filtro="usuario" aria-label="Quién lo pidió"><option value="">Todos los usuarios</option>${usuariosDe.map(u => `<option ${filtroUsuario === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>` : ''}
      <input class="campo" data-filtro="texto" type="search" placeholder="Buscar producto, nota o N.º" value="${esc(filtroTexto)}" style="flex:1;min-width:10rem">
      <span class="ayuda" style="margin:0">${lista.length} de ${todos.length} pedido${todos.length === 1 ? '' : 's'}</span></div>`;
  }
  if (!todos.length) html += `<p class="vacio">${P.verTodos ? 'Todavía no hay pedidos.' : 'Todavía no hiciste pedidos.'}</p>`;
  else if (!lista.length) html += '<p class="vacio">Ningún pedido coincide con el filtro.</p>';
  for (const p of lista.slice(0, verHasta)) {
    html += `<div class="tarjeta"><h3>Pedido ${p.id}${P.verTodos ? ` · pidió <b>${esc(p.usuario)}</b>` : ''}<span style="float:right;display:inline-flex;gap:6px">${Object.values(p.envios).every(e => e.estado === 'pendiente') && (p.usuario === yo.usuario || P.resolver) ? `<button class="btn sec mini" type="button" data-cancelp="${p.id}" title="Todavía nadie lo trabajó: se puede cancelar">Cancelar pedido</button>` : ''}${yo.rol === 'admin' ? `<button class="btn sec mini" type="button" data-elimp="${p.id}">Eliminar pedido</button>` : ''}</span></h3>
      <div class="meta">${fecha(p.fecha)}${p.nota ? ` · “${esc(p.nota)}”` : ''}</div>`;
    for (const d of Object.keys(p.envios)) {
      const e = p.envios[d];
      const items = p.items.filter(i => i.drogueria === d);
      const attrs = i => `data-p="${p.id}" data-d="${esc(d)}" data-n="${esc(i.nombre)}" data-e="${esc(i.ean || '')}"`;
      const vistos = items.filter(i => i.stockFecha);
      const conStockAhora = vistos.filter(i => ['ok', 'low'].includes(estado(i.stock))).length;
      html += `<div class="drogsub"><div class="cab"><span>${esc(d)}${vistos.length ? ` <small class="cod">· hay stock en ${conStockAhora} de ${items.length}</small>` : ''}</span>${chipEstado(e)}</div><ul>` + items.map(i => {
        const extra = !P.exportar ? '' : i.ean
          ? `<span class="cod">${esc(i.ean)}</span>`
          : `<span class="acc"><input class="cant" style="width:10rem" inputmode="numeric" maxlength="13" placeholder="Código de barras" aria-label="Código de barras"><button class="add" type="button" data-ean-guardar ${attrs(i)}>Guardar</button></span>`;
        const falta = P.faltantes ? `<button class="add" type="button" data-falta ${attrs(i)} title="Agregar este producto al seguimiento de productos en falta">+ Seguir faltante</button>` : '';
        // Estado de stock: el visto AHORA (botón «Ver stock ahora») o, si no, el que tenía al pedirse.
        const chip = i.stock ? `<span class="chip ${estado(i.stock)}" title="${i.stockError ? esc(i.stockError) : ''}">${esc(i.stock)}</span><small class="cod">${i.stockFecha ? `visto ${hace(i.stockFecha)}` : 'al pedir'}</small>` : '';
        // El mismo producto (mismo código de barras) pedido en otra droguería del mismo pedido: se avisa para comparar.
        const tambien = i.ean ? p.items.filter(o => o.ean === i.ean && o.drogueria !== d) : [];
        const hint = tambien.length ? `<div class="meta" style="flex-basis:100%;margin:0">También en ${tambien.map(o => `${esc(o.drogueria)}${o.stock ? ` (${esc(o.stock)})` : ''}`).join(', ')}</div>` : '';
        return `<li class="col"><span>${esc(i.nombre)}</span><span class="acc">${chip}<b>× ${i.cantidad}</b>${extra}${falta}</span>${hint}</li>`;
      }).join('') + '</ul>';
      if (e.por) html += `<div class="meta">${esc(e.por)} · ${fecha(e.fecha)}${e.detalle ? ` · ${esc(e.detalle)}` : ''}</div>`;
      if ((P.resolver || P.exportar) && e.estado !== 'cancelado') {
        const acc = [];
        if (P.resolver && e.estado === 'pendiente') acc.push(['en_carrito', 'Ya lo cargué a mano'], ['rechazado', 'Rechazar']);
        if (P.resolver && e.estado === 'en_carrito') acc.push(['enviado', 'Marcar como enviado'], ['rechazado', 'Rechazar']);
        html += `<div class="acciones">` + acc.map(([a, t]) => `<button class="btn sec mini" type="button" data-p="${p.id}" data-d="${esc(d)}" data-a="${a}">${t}</button>`).join('') +
          (P.exportar ? `<button class="btn sec mini" type="button" data-stockp="${p.id}" data-stockd="${esc(d)}" title="Consulta a la droguería ahora, por código de barras, qué productos de este pedido tienen stock">Ver stock ahora</button>` +
          (EXPORTABLES.includes(idDe(d)) ? `<button class="btn sec mini" type="button" data-expp="${p.id}" data-expd="${esc(idDe(d))}">Exportar este pedido</button><label class="cod" style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-solo> solo lo que hay stock</label>` : '') : '') + '</div>';
      }
      html += '</div>';
    }
    html += '</div>';
  }
  if (lista.length > verHasta) html += `<p style="text-align:center"><button class="btn sec mini" type="button" data-mas>Mostrar más (${lista.length - verHasta} más)</button></p>`;
  return html;
}

function htmlVivo(seg) {
  const auto = seg.minutos > 0
    ? `Se revisa solo cada ${seg.minutos} min${seg.ultimo ? ` · última revisión ${hora(seg.ultimo)}` : ''}${seg.proximo ? ` · próxima ${hora(seg.proximo)}` : ''}`
    : 'La revisión automática está desactivada; los cambios se ven al instante cuando alguien consulta o modifica algo';
  return `<p class="vivo"><span class="punto" id="vivoPunto"></span><b id="vivoTxt"></b><span>${auto}</span></p>`;
}

// Disponibilidad AHORA en cada droguería de un producto en falta. Si en otra droguería hay stock, se destaca.
function htmlDisponibilidad(f, esAdmin) {
  const droguerias = SITIOS.filter(x => EXPORTABLES.includes(x.id));
  const d = f.disponibilidad || {};
  const celdas = droguerias.map(x => {
    const e = d[x.id];
    const propia = x.nombre === f.drogueria;
    const clase = e && ['ok', 'low', 'no', 'neu'].includes(e.clase) ? e.clase : 'neu';
    const texto = e ? e.estado : (f.ean || propia ? 'Sin consultar' : 'Sin código de barras');
    const titulo = e ? `${e.nombre ? e.nombre + ' · ' : ''}visto ${hace(e.fecha)}${e.error ? ' · ' + e.error : ''}` : '';
    return `<span class="celda-disp"><b>${esc(x.nombre)}${propia ? ' <small>(donde faltó)</small>' : ''}</b><span class="chip ${clase}" title="${esc(titulo)}">${esc(texto)}</span></span>`;
  }).join('');
  const otras = droguerias.filter(x => x.nombre !== f.drogueria && ['ok', 'low'].includes(d[x.id]?.clase)).map(x => x.nombre);
  const vistos = Object.values(d).map(e => e.fecha).filter(Boolean).sort().at(-1);
  return `<div class="disp"><div class="disp-fila">${celdas}</div>
    ${otras.length ? `<div class="disp-aviso">✓ Hay stock en <b>${esc(otras.join(' y '))}</b>.</div>` : ''}
    ${vistos ? `<div class="meta" style="margin:2px 0 0">Visto <span data-ts="${esc(vistos)}">${hace(vistos)}</span></div>` : ''}
    ${!f.ean ? `<div class="meta" style="margin:4px 0 0">Sin código de barras: solo se ve ${esc(f.drogueria)}.${esAdmin ? ` <input class="cant" style="width:10rem" inputmode="numeric" maxlength="13" placeholder="Código de barras" aria-label="Código de barras"><button class="add" type="button" data-fean="${f.id}">Guardar</button>` : ''}</div>` : ''}</div>`;
}

function htmlFaltantes(faltas, esAdmin, seg) {
  const abiertas = faltas.filter(f => f.estado !== 'resuelto');
  const resueltas = faltas.filter(f => f.estado === 'resuelto');
  const tarjeta = f => {
    const [clase, texto] = ESTADO_FALTANTE[f.estado];
    const quien = [...new Set(f.solicitudes.map(s => `${s.usuario} (${s.cantidad})`))].join(', ');
    return `<div class="tarjeta"><div class="cab" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <h3>${esc(f.nombre)}</h3><span class="chip ${clase}">${texto}</span></div>
      <div class="meta">${esc(f.drogueria)}${f.ean ? ` · ${esc(f.ean)}` : ''} · en falta desde ${fecha(f.desde)}</div>
      <div class="meta">Pidieron: ${esc(quien)} · pedidos ${[...new Set(f.solicitudes.map(s => '#' + s.pedido))].join(', ')}</div>
      ${f.estado === 'resuelto' ? '' : htmlDisponibilidad(f, esAdmin)}
      <div class="meta">${f.ultimaConsulta ? `Última consulta ${fecha(f.ultimaConsulta)}: ${esc(f.stockActual)}` : 'Todavía no se volvió a consultar.'}</div>
      ${f.notas.length ? `<div class="notas">${f.notas.map(n => `<div>${fecha(n.fecha)} · ${esc(n.por)}: ${esc(n.texto)}</div>`).join('')}</div>` : ''}
      ${esAdmin ? `<div class="acciones">
        ${f.estado === 'resuelto' ? '' : `<button class="btn sec mini" type="button" data-revisar="${f.id}">Consultar stock ahora</button>`}
        <button class="btn sec mini" type="button" data-nota="${f.id}">Agregar nota</button>
        ${f.estado === 'resuelto' ? `<button class="btn sec mini" type="button" data-id="${f.id}" data-estado="en_falta">Reabrir</button>`
          : `<button class="btn sec mini" type="button" data-id="${f.id}" data-estado="resuelto">Marcar como resuelto</button>`}</div>` : ''}</div>`;
  };
  const ultimaVista = abiertas.flatMap(f => Object.values(f.disponibilidad || {}).map(e => e.fecha)).filter(Boolean).sort().at(-1);
  let html = htmlVivo(seg);
  if (abiertas.length) html += `<p class="ayuda" style="margin:-6px 0 14px">Disponibilidad <b>en vivo</b>: ${esAdmin ? 'se consulta a las droguerías' : 'se actualiza'} cada ${Math.round(intervaloVivoMs / 1000)} s mientras tengas esta pantalla abierta${ultimaVista ? ` · última consulta <span data-ts="${esc(ultimaVista)}">${hace(ultimaVista)}</span>` : ''}.</p>`;
  html += esAdmin && abiertas.length ? `<div class="exportar"><b>Seguimiento:</b><button class="btn sec mini" type="button" data-revisar="">Consultar el stock de todos ahora</button>
      <span class="ayuda" style="margin:0 0 0 4px">Vuelve a buscar cada producto en su droguería y avisa cuando aparece stock.</span></div>` : '';
  html += abiertas.length ? abiertas.map(tarjeta).join('') : '<p class="vacio">No hay productos en falta. Cuando alguien pida algo sin stock, aparece acá para seguirlo.</p>';
  if (resueltas.length) html += `<details class="res"><summary>Resueltos (${resueltas.length})</summary>${resueltas.map(tarjeta).join('')}</details>`;
  return html;
}
