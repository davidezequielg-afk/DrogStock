// Arranque: pestañas, cierre de sesión y datos del usuario conectado. Se carga al final.

function ver(v, mensaje) {
  for (const t of document.querySelectorAll('.tab')) { t.setAttribute('aria-selected', t.dataset.v === v); t.tabIndex = t.dataset.v === v ? 0 : -1; }   // (con teclado: Tab llega a la pestaña activa y las flechas pasan a las otras)
  for (const [id, nombre] of [['vStock', 'stock'], ['vFaltas', 'faltas'], ['vProductos', 'productos'], ['vUsuarios', 'usuarios'], ['vAdmin', 'admin']]) $(id).hidden = nombre !== v;
  if (v === 'faltas') pintarFaltas().catch(e => { $('vFaltas').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'productos') pintarProductos().catch(e => { $('vProductos').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'admin') pintarAdministracion().catch(e => { $('vAdmin').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
  if (v === 'usuarios') pintarUsuarios().catch(e => { $('vUsuarios').innerHTML = `<p class="msg err">${esc(e.message)}</p>`; });
}

document.querySelectorAll('.tab').forEach(t => t.onclick = () => ver(t.dataset.v));

// Flechas, Inicio y Fin cambian de pestaña (solo entre las que se ven).
$('tabs').onkeydown = ev => {
  const tabs = [...document.querySelectorAll('.tab')].filter(t => !t.hidden);
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const destino = { ArrowRight: tabs[(i + 1) % tabs.length], ArrowLeft: tabs[(i - 1 + tabs.length) % tabs.length], Home: tabs[0], End: tabs[tabs.length - 1] }[ev.key];
  if (!destino) return;
  ev.preventDefault(); destino.focus(); ver(destino.dataset.v);
};

$('salir').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.replace('/login'); };

api('/api/yo').then(u => {
  yo = u;
  pintarAvisoSesiones();
  setInterval(pintarAvisoSesiones, 60_000); // quien no inició sesión no recibe avisos en vivo: se actualiza solo cada minuto
  const conSesion = Boolean(u.usuario);   // (la lista de faltas es para cualquiera: su pestaña siempre se ve)
  $('entrar').hidden = conSesion;
  $('saludo').hidden = $('salir').hidden = !conSesion;
  if (!conSesion) return;
  $('nombreUsuario').textContent = u.usuario;
  $('tabUsuarios').hidden = u.rol !== 'admin';
  $('tabAdmin').hidden = u.rol !== 'admin';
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
