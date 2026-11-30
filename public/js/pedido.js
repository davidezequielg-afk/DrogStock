// "Mi pedido": el usuario junta productos desde los resultados y los envía al encargado.

// ---------------------------------------------------------------------------------------------------------
// Usuario, pestañas, pedido (carrito), lista de pedidos y usuarios
// ---------------------------------------------------------------------------------------------------------
let yo = null;

let carrito = [];

const claveCarrito = () => `pedido:${yo?.usuario}`;

function guardarCarrito() {
  try { localStorage.setItem(claveCarrito(), JSON.stringify(carrito)); } catch {}
  $('nCarrito').textContent = carrito.reduce((a, i) => a + i.cantidad, 0);
}

function agregar(f, boton) {
  if (!yo?.usuario) { location.href = '/login'; return; } // pedir exige usuario; ver el stock no
  const previo = carrito.find(i => i.drogueria === f.drogueria && i.nombre === f.nombre);
  if (previo) previo.cantidad = Math.min(999, previo.cantidad + 1);
  else carrito.push({ drogueria: f.drogueria, nombre: f.nombre, cantidad: 1, stock: f.stock, ...(f.ean && { ean: f.ean }) });
  guardarCarrito();
  boton.classList.add('listo'); boton.textContent = '✓ Agregado';
  setTimeout(() => { boton.classList.remove('listo'); boton.textContent = '+ Pedir'; }, 1200);
}

function pintarCarrito(mensaje) {
  const porDrog = new Map();
  carrito.forEach((it, i) => { if (!porDrog.has(it.drogueria)) porDrog.set(it.drogueria, []); porDrog.get(it.drogueria).push([it, i]); });
  let html = mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '';
  if (!carrito.length) html += '<p class="vacio">Tu pedido está vacío. Buscá un producto y tocá “+ Pedir”.</p>';
  else {
    for (const [d, items] of porDrog) {
      html += `<div class="tarjeta"><h3>${esc(d)}</h3><ul>` + items.map(([it, i]) =>
        `<li><span>${esc(it.nombre)}</span><span class="acc"><input class="cant" type="number" min="1" max="999" value="${it.cantidad}" data-i="${i}" aria-label="Cantidad"><button class="add" data-q="${i}" type="button">Quitar</button></span></li>`).join('') + '</ul></div>';
    }
    html += `<div class="fila-form"><input class="campo" id="nota" maxlength="500" placeholder="Nota para el encargado (opcional)"></div>
      <button class="btn" id="enviarPedido" type="button">Enviar pedido al encargado</button>
      <p class="ayuda">El pedido no se envía a las droguerías: lo revisa el encargado, que verá que lo pediste vos.</p>`;
  }
  $('vCarrito').innerHTML = html;
  document.querySelectorAll('.cant').forEach(inp => inp.onchange = () => {
    const n = Math.max(1, Math.min(999, parseInt(inp.value, 10) || 1));
    carrito[inp.dataset.i].cantidad = n; guardarCarrito(); pintarCarrito();
  });
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { carrito.splice(b.dataset.q, 1); guardarCarrito(); pintarCarrito(); });
  if ($('enviarPedido')) $('enviarPedido').onclick = async ev => {
    ev.target.disabled = true;
    try {
      const nuevo = await api('/api/pedidos', { items: carrito, nota: $('nota').value });
      carrito = []; guardarCarrito();
      // Se lleva a «Mis pedidos» para que se vea el pedido recién enviado, con su número.
      ver('pedidos', { texto: `✓ Pedido #${nuevo.id} enviado. El encargado lo va a revisar. Mientras siga pendiente, podés cancelarlo desde acá.` });
    } catch (e) { pintarCarrito({ texto: e.message, err: true }); }
  };
}
