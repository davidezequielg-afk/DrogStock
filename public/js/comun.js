// Utilidades compartidas por todas las pantallas: acceso al DOM, escape de HTML, llamadas a la API, fechas y avisos.

let yo = null; // usuario conectado (lo completa inicio.js al cargar la página)

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const api = async (ruta, cuerpo) => {
  const r = await fetch(ruta, cuerpo === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  if (r.status === 401) { location.replace('/login'); throw new Error('Sesión vencida'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Error');
  return d;
};

const fecha = iso => new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });

// Fecha corta de 24 h para listas («2/12 12:27»): sin «p. m.» ni año.
const fechaDeLista = iso => new Date(iso).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');

const hora = ms => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

// Aviso con un botón (por ejemplo «Deshacer»): desaparece solo a los `ms`.
function avisoConAccion(texto, etiqueta, alHacer, ms = 6000) {
  const d = document.createElement('div');
  d.className = 'aviso-vivo con-accion';
  const t = document.createElement('span'); t.textContent = texto;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sec mini'; b.textContent = etiqueta;
  b.onclick = ev => { ev.stopPropagation(); d.remove(); alHacer(); };
  d.append(t, b);
  $('avisos').appendChild(d);
  setTimeout(() => d.remove(), ms);
  return d;
}

function aviso(texto, tipo = '') {
  const d = document.createElement('div');
  d.className = `aviso-vivo ${tipo}`; d.textContent = texto;
  d.onclick = () => d.remove(); // se cierra tocándolo
  $('avisos').appendChild(d);
  setTimeout(() => d.remove(), 9000);
}
