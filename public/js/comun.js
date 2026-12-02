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

const hora = ms => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

function aviso(texto, tipo = '') {
  const d = document.createElement('div');
  d.className = `aviso-vivo ${tipo}`; d.textContent = texto;
  d.onclick = () => d.remove(); // se cierra tocándolo
  $('avisos').appendChild(d);
  setTimeout(() => d.remove(), 9000);
}
