// Pestaña Usuarios (solo administrador): crear, renombrar, cambiar clave, desactivar y eliminar.

// Roles que se pueden elegir al crear un usuario (los permisos reales los controla el servidor).
const ROLES = {
  usuario: { nombre: 'Usuario', ayuda: 'Usuario: puede consultar el stock y hacer pedidos. Ve solo sus propios pedidos.' },
  encargado: { nombre: 'Encargado', ayuda: 'Encargado: además ve los pedidos de todos (con quién los pidió) exporta los pedidos a archivo, y los marca como cargados, enviados o rechazados.' },
  admin: { nombre: 'Administrador', ayuda: 'Administrador: todo lo del encargado y además crea, desactiva y cambia la clave de los usuarios.' },
};

async function pintarUsuarios(mensaje) {
  const lista = await api('/api/usuarios');
  let html = (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<form class="fila-form" id="nuevoUsuario" autocomplete="off">
      <input class="campo" id="nuU" placeholder="Usuario" required autocapitalize="none">
      <input class="campo" id="nuC" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="Clave (4 números)" required autocomplete="new-password">
      <select class="campo" id="nuR" aria-label="Rol">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}">${r.nombre}</option>`).join('')}</select>
      <button class="btn" type="submit">Crear</button></form>
      <p class="ayuda" id="ayudaRol" style="margin:-6px 4px 18px"></p>`;
  html += `<div class="tarjeta"><div class="cab" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><h3>Servidor <span class="meta">el programa que corre en esta PC</span></h3>
    <span class="acciones" style="margin:0"><button class="btn sec mini" id="srvReiniciar" type="button">Reiniciar</button><button class="btn sec mini" id="srvApagar" type="button">Apagar</button></span></div></div>`;
  for (const u of lista) {
    html += `<div class="tarjeta"><div class="cab" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3>${esc(u.usuario)} <span class="meta">${(ROLES[u.rol] || {}).nombre || u.rol}${u.activo ? '' : ' · desactivado'}</span></h3>
      <span class="acciones" style="margin:0"><button class="btn sec mini" data-u="${esc(u.usuario)}" data-x="nombre" type="button">Cambiar nombre</button>
      <button class="btn sec mini" data-u="${esc(u.usuario)}" data-x="clave" type="button">Cambiar clave</button>
      <button class="btn sec mini" data-u="${esc(u.usuario)}" data-x="activo" data-v="${!u.activo}" type="button">${u.activo ? 'Desactivar' : 'Activar'}</button>
      ${u.usuario === yo.usuario ? '' : `<button class="btn sec mini" data-u="${esc(u.usuario)}" data-x="eliminar" type="button">Eliminar</button>`}</span></div></div>`;
  }
  $('vUsuarios').innerHTML = html;
  const esperarServidor = async () => {
    for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 1500)); try { if ((await fetch('/api/yo')).status < 500) return location.reload(); } catch { /* todavía arrancando */ } }
    $('vUsuarios').insertAdjacentHTML('afterbegin', '<p class="msg err">El servidor no volvió a responder. Abrilo con iniciar.bat o reiniciá la PC.</p>');
  };
  $('srvReiniciar').onclick = async () => {
    if (!confirm('¿Reiniciar el servidor? Se corta la conexión unos segundos y se pierde la sesión de las consultas en curso.')) return;
    try { await api('/api/sistema/reiniciar', {}); } catch (e) { return aviso(e.message, 'alerta'); }
    aviso('Reiniciando el servidor…', 'ok'); esperarServidor();
  };
  $('srvApagar').onclick = async () => {
    if (!confirm('¿Apagar el servidor? Nadie va a poder usar el programa hasta que lo vuelvas a abrir (iniciar.bat) o reinicies la PC.')) return;
    try { await api('/api/sistema/apagar', {}); } catch (e) { return aviso(e.message, 'alerta'); }
    $('vUsuarios').innerHTML = '<p class="msg">El servidor se apagó. Para volver a usarlo abrí <b>iniciar.bat</b> o reiniciá la PC.</p>';
  };
  const ayudaRol = () => { $('ayudaRol').textContent = ROLES[$('nuR').value].ayuda; };
  $('nuR').onchange = ayudaRol; $('nuR').value = 'usuario'; ayudaRol();
  $('nuevoUsuario').onsubmit = async ev => {
    ev.preventDefault();
    try { await api('/api/usuarios', { usuario: $('nuU').value, clave: $('nuC').value, rol: $('nuR').value }); pintarUsuarios({ texto: 'Usuario creado.' }); }
    catch (e) { pintarUsuarios({ texto: e.message, err: true }); }
  };
  document.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => {
    try {
      const u = encodeURIComponent(b.dataset.u);
      if (b.dataset.x === 'clave') {
        const clave = prompt(`Nueva clave para ${b.dataset.u} (4 números):`);
        if (!clave) return;
        await api(`/api/usuarios/${u}/clave`, { clave });
        pintarUsuarios({ texto: 'Clave cambiada.' });
      } else if (b.dataset.x === 'nombre') {
        const nuevo = prompt(`Nuevo nombre para ${b.dataset.u}:`, b.dataset.u);
        if (!nuevo || nuevo.trim().toLowerCase() === b.dataset.u) return;
        const r = await api(`/api/usuarios/${u}/nombre`, { nuevo });
        if (b.dataset.u === yo.usuario) { yo.usuario = r.usuario; $('nombreUsuario').textContent = r.usuario; }
        pintarUsuarios({ texto: `Ahora se llama ${r.usuario}. Sus pedidos anteriores conservan el nombre nuevo.` });
      } else if (b.dataset.x === 'eliminar') {
        if (!confirm(`¿Eliminar al usuario ${b.dataset.u}? Ya no va a poder ingresar. Sus pedidos anteriores se conservan.`)) return;
        await api(`/api/usuarios/${u}/eliminar`, {});
        pintarUsuarios({ texto: 'Usuario eliminado.' });
      } else {
        await api(`/api/usuarios/${u}/activo`, { activo: b.dataset.v === 'true' });
        pintarUsuarios();
      }
    } catch (e) { pintarUsuarios({ texto: e.message, err: true }); }
  });
}
