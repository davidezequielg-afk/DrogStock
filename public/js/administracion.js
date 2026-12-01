// Pestaña Administración (solo administrador): quién puede qué y el estado de las sesiones de las droguerías.

async function pintarAdministracion(mensaje) {
  let html = (mensaje ? `<p class="msg ${mensaje.err ? 'err' : ''}">${esc(mensaje.texto)}</p>` : '') +
    `<p class="ayuda" style="margin:0 0 14px">Quién puede usar cada parte del programa. El <b>Administrador</b> siempre puede todo.</p>
    <div class="tarjeta"><table class="permisos" style="width:100%;border-collapse:collapse"><tbody>
    <tr><td style="padding:10px 4px"><b>Stock y Lista de faltas</b><div class="ayuda" style="margin:2px 0 0">Los puede usar cualquiera que abra la página, sin iniciar sesión: buscar stock, importar el archivo de faltas, quitar productos y vaciar la lista.</div></td>
      <td style="text-align:right"><span class="chip ok">Todos</span></td></tr>
    <tr style="border-top:1px solid var(--line,#e2e8f0)"><td style="padding:10px 4px"><b>Lista de productos, catálogos, usuarios y esta pestaña</b><div class="ayuda" style="margin:2px 0 0">Pestañas «Productos», «Usuarios» y «Administración». Hace falta iniciar sesión como administrador.</div></td>
      <td style="text-align:right"><span class="chip neu">Solo admin</span></td></tr>
    </tbody></table></div>`;
  html += await htmlSesionesAdmin().catch(() => '');
  $('vAdmin').innerHTML = html;
}
