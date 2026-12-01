// Pestaña Administración (solo administrador): elige qué puede ver y hacer cada rol.

const NOMBRE_ROL = { encargado: 'Encargado', usuario: 'Usuario' };

async function pintarAdministracion(mensaje) {
  const { permisos, roles } = await api('/api/permisos');
  const columnas = Object.keys(roles);
  let html = (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<p class="ayuda" style="margin:0 0 14px">Elegí qué puede ver y hacer cada rol. El <b>Administrador</b> siempre puede todo. Los cambios se aplican en el momento en el servidor; a quienes ya tienen el programa abierto les llegan al recargar la página.</p>
    <div class="tarjeta"><table class="permisos" style="width:100%;border-collapse:collapse">
      <thead><tr><th style="text-align:left;padding:6px 4px">Permiso</th>${columnas.map(r => `<th style="padding:6px 12px">${NOMBRE_ROL[r] || esc(r)}</th>`).join('')}</tr></thead><tbody>` +
    permisos.map(p => `<tr style="border-top:1px solid var(--line,#e2e8f0)"><td style="padding:10px 4px"><b>${esc(p.nombre)}</b><div class="ayuda" style="margin:2px 0 0">${esc(p.ayuda)}</div></td>` +
      columnas.map(r => `<td style="text-align:center"><input type="checkbox" data-rol="${r}" data-permiso="${p.id}" ${roles[r][p.id] ? 'checked' : ''} aria-label="${esc(p.nombre)} para ${NOMBRE_ROL[r] || r}"></td>`).join('') + '</tr>').join('') +
    '</tbody></table></div>';
  html += await htmlSesionesAdmin().catch(() => '');
  $('vAdmin').innerHTML = html;
  document.querySelectorAll('#vAdmin [data-permiso]').forEach(c => c.onchange = async () => {
    c.disabled = true;
    try {
      await api('/api/permisos', { rol: c.dataset.rol, permisos: { [c.dataset.permiso]: c.checked } });
      aviso(`Guardado: ${NOMBRE_ROL[c.dataset.rol]} ${c.checked ? 'sí' : 'no'} puede «${permisos.find(p => p.id === c.dataset.permiso).nombre.toLowerCase()}».`, 'ok');
      c.disabled = false;
    } catch (e) { pintarAdministracion({ texto: e.message, err: true }); }
  });
}
