// Droguerías con captcha o código por mail (Asoprofarma): aviso cuando la sesión venció y botones para iniciarla.

// Minutos → texto corto ("45 min", "3 h 10 min", "2 días 4 h").
const duracion = m => m == null ? '—' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${Math.floor(m / 1440)} día${m >= 2880 ? 's' : ''}${Math.floor((m % 1440) / 60) ? ` ${Math.floor((m % 1440) / 60)} h` : ''}`;

const esperandoLogin = {}; // id → true: ya se abrió la ventana en la PC servidor y falta confirmar que se inició sesión

async function pintarAvisoSesiones() {
  const el = $('avisoSesiones');
  if (!el) return;
  let lista; try { lista = await api('/api/sesiones'); } catch { return; }
  const caidas = lista.filter(s => s.estado === 'sin_sesion');
  for (const id of Object.keys(esperandoLogin)) if (!caidas.some(s => s.id === id)) delete esperandoLogin[id];
  const admin = yo?.rol === 'admin';
  el.innerHTML = caidas.map(s => `<div class="msg err" role="alert" style="margin:0 0 14px">
      <b>${esc(s.nombre)}</b>: no hay sesión iniciada, así que sus productos no aparecen en las búsquedas.
      ${admin
        ? (esperandoLogin[s.id]
          ? (esperandoLogin[s.id].abierta === false
            ? `No pude confirmar que la ventana se abriera en la <b>PC servidor</b> (${esc(esperandoLogin[s.id].servidor || '')}). Revisá esa PC, o abrí <b>scripts\\abrir-${esc(s.id)}.bat</b> ahí. <button class="btn sec mini" type="button" data-ses-iniciar="${esc(s.id)}">Volver a abrir</button> · cuando entres, tocá <button class="btn mini" type="button" data-ses-verificar="${esc(s.id)}">Ya inicié sesión</button>`
            : `${esperandoLogin[s.id].yaAbierta ? 'La ventana ya estaba abierta' : 'Se abrió la ventana de inicio de sesión'} en la <b>PC servidor</b> (${esc(esperandoLogin[s.id].servidor || '')}): ahí escribí tu usuario, el captcha y el código que llega por mail. Si no estás frente a esa PC, entrá por Escritorio Remoto. Después tocá <button class="btn mini" type="button" data-ses-verificar="${esc(s.id)}">Ya inicié sesión</button>`)
          : `<button class="btn mini" type="button" data-ses-iniciar="${esc(s.id)}">Iniciar sesión en ${esc(s.nombre)}</button>`)
        : 'Avisale al administrador para que la inicie.'}</div>`).join('');
  el.querySelectorAll('[data-ses-iniciar]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    b.textContent = 'Abriendo…';
    try { esperandoLogin[b.dataset.sesIniciar] = await api(`/api/sesiones/${b.dataset.sesIniciar}/iniciar`, {}); pintarAvisoSesiones(); }
    catch (e) { aviso(e.message, 'alerta'); b.disabled = false; }
  });
  el.querySelectorAll('[data-ses-verificar]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Verificando…';
    try {
      const r = await api(`/api/sesiones/${b.dataset.sesVerificar}/verificar`, {});
      if (r.ok) { delete esperandoLogin[b.dataset.sesVerificar]; aviso('✓ Sesión iniciada.', 'ok'); } else aviso(`Todavía no hay sesión: ${r.motivo}`, 'alerta');
    } catch (e) { aviso(e.message, 'alerta'); }
    pintarAvisoSesiones(); if (!$('vAdmin').hidden) pintarAdministracion().catch(() => {});
  });
}

// Tarjeta para la pestaña Administración: estado actual y cuánto duró cada sesión (para saber cada cuánto hay que repetir el login).
async function htmlSesionesAdmin() {
  const [estado, hist] = await Promise.all([api('/api/sesiones'), api('/api/sesiones/historial')]);
  if (!estado.length) return '';
  const filas = estado.map(s => {
    const h = hist.find(x => x.id === s.id) || {};
    return `<tr style="border-top:1px solid var(--line,#e2e8f0)"><td style="padding:8px 4px"><b>${esc(s.nombre)}</b></td>
      <td>${s.estado === 'activa' ? `<span class="chip ok">Activa</span> <small class="cod">desde ${fecha(s.desde)}</small>` : s.estado === 'sin_sesion' ? '<span class="chip no">Sin sesión</span>' : '<span class="chip neu">Sin datos</span>'}</td>
      <td style="text-align:center">${h.sesiones ?? 0}</td><td style="text-align:center">${duracion(h.promedioMin ?? null)}</td><td style="text-align:center">${duracion(h.mayorMin ?? null)}</td>
      <td><small class="cod">${(h.ultimasMin || []).map(duracion).join(' · ') || '—'}</small></td></tr>`;
  }).join('');
  return `<div class="tarjeta"><h3>Sesiones de las droguerías con captcha</h3>
    <p class="ayuda" style="margin:0 0 8px">Cada vez que una sesión se pierde queda anotado cuánto duró: así se sabe cada cuánto hay que volver a iniciarla (captcha y código por mail). Mientras la sesión sigue viva, el programa la renueva solo.</p>
    <table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:6px 4px">Droguería</th><th style="text-align:left">Ahora</th><th>Sesiones<br>cerradas</th><th>Duración<br>promedio</th><th>La más<br>larga</th><th style="text-align:left">Últimas</th></tr></thead><tbody>${filas}</tbody></table></div>`;
}
