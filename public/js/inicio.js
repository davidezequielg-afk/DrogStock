// Arranque: pestañas, cierre de sesión y datos del usuario conectado. Se carga al final.

function ver(v, mensaje) {
  for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-selected', t.dataset.v === v);
  for (const [id, nombre] of [['vStock', 'stock'], ['vFaltas', 'faltas'], ['vProductos', 'productos'], ['vUsuarios', 'usuarios'], ['vAdmin', 'admin']]) $(id).hidden = nombre !== v;
  if (v === 'faltas') pintarFaltas().catch(e => { $('vFaltas').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'productos') pintarProductos().catch(e => { $('vProductos').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'admin') pintarAdministracion().catch(e => { $('vAdmin').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'usuarios') pintarUsuarios().catch(e => { $('vUsuarios').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
}

document.querySelectorAll('.tab').forEach(t => t.onclick = () => ver(t.dataset.v));

$('salir').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.replace('/login'); };

api('/api/yo').then(u => {
  yo = u;
  pintarAvisoSesiones();
  setInterval(pintarAvisoSesiones, 60_000); // quien no inició sesión no recibe avisos en vivo: se actualiza solo cada minuto
  const conSesion = Boolean(u.usuario);
  $('entrar').hidden = conSesion;
  $('saludo').hidden = $('salir').hidden = !conSesion;
  if (!conSesion) return;
  $('nombreUsuario').textContent = u.usuario;
  $('tabUsuarios').hidden = u.rol !== 'admin';
  $('tabAdmin').hidden = u.rol !== 'admin';
  const P = u.permisos || {};
  $('tabFaltas').hidden = !P.faltas; // la lista de faltas la ve quien el administrador habilite
  $('tabProductos').hidden = u.rol !== 'admin'; // la lista de productos y los catálogos son solo del administrador
  conectarEnVivo();
  // El servidor avisa al administrador si se reemplazaron archivos del programa y sigue corriendo con el código anterior.
  if (u.reiniciar) {
    const b = document.createElement('p');
    b.className = 'msg err'; b.setAttribute('role', 'alert');
    b.textContent = 'El programa se actualizó, pero el servidor sigue funcionando con la versión anterior. Reinicialo para que tome los cambios: reiniciá la PC, o en el Programador de tareas ejecutá de nuevo «Stock Droguerias».';
    document.querySelector('main').prepend(b);
  }
});
