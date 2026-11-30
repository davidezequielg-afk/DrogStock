// CAPA INTERFACES (web): arranque del servidor HTTP.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { entorno } from '../../config/entorno.js';
import { cargarSitios } from '../../aplicacion/catalogo.js';
import { mantenerSesiones } from '../../aplicacion/sesiones.js';
import { crearUsuarios } from '../../aplicacion/usuarios.js';
import { coleccionJson } from '../../infraestructura/almacen/coleccion.js';
import { crearFaltantes } from '../../aplicacion/faltantes.js';
import { iniciarSeguimiento } from '../../aplicacion/seguimiento.js';
import { consultarTodos } from '../../aplicacion/consultar-stock.js';
import { crearEventos, publicarRevision } from './eventos.js';
import { faltantesDeConfiguracion } from '../../dominio/resultado.js';
import { crearManejador, vigenteConPermisos } from './rutas.js';
import { crearPermisos } from '../../aplicacion/permisos.js';

// Primer arranque: sin usuarios nadie podría entrar, así que se crea el administrador inicial.
// Usa ADMIN_USUARIO / ADMIN_CLAVE del .env; si no hay clave, genera una al azar y la muestra UNA vez en la consola.
async function crearAdministradorInicial(usuarios) {
  if (usuarios.hayUsuarios()) return;
  const usuario = entorno.adminUsuario;
  const clave = entorno.adminClave || String(randomInt(0, 10000)).padStart(4, '0');
  await usuarios.crear({ usuario, clave, rol: 'admin' });
  console.log(`Administrador inicial creado -> usuario: ${usuario}  clave: ${entorno.adminClave ? '(la de ADMIN_CLAVE)' : clave}`);
  if (!entorno.adminClave) console.log('Anotá esa clave y cambiala desde la pantalla de Usuarios.');
}

export async function iniciarServidor() {
  process.on('uncaughtException', e => console.error('Error:', e.message));
  process.on('unhandledRejection', e => console.error('Error:', e?.message || e));

  const usuarios = crearUsuarios(coleccionJson('usuarios'));
  await crearAdministradorInicial(usuarios);
  // Se comparten con el seguimiento automático: el mismo servicio de faltantes y el mismo canal de avisos en vivo.
  const faltantes = crearFaltantes(coleccionJson('faltantes'));
  const permisos = crearPermisos(coleccionJson('permisos'));
  const eventos = crearEventos({ vigente: u => vigenteConPermisos(usuarios, permisos, u) });
  const seguimiento = iniciarSeguimiento({
    faltantes, consultar: consultarTodos, sitios: () => cargarSitios(true), minutos: entorno.faltantesMinutos,
    alCambiar: r => publicarRevision(eventos, r),
  });
  // Apagar y reiniciar desde la pantalla (solo admin). Al reiniciar se libera el puerto y se lanza un proceso nuevo con el mismo comando.
  let servidor;
  const cerrar = alTerminar => { servidor.close(alTerminar); servidor.closeAllConnections?.(); setTimeout(alTerminar, 3000).unref(); };
  const enDocker = Boolean(process.env.EN_DOCKER);
  const sistema = enDocker
    // Dentro de Docker el contenedor ES el proceso: al salir, Docker lo vuelve a levantar (restart: unless-stopped).
    // Apagarlo de verdad se hace desde afuera (docker compose stop), porque si no, la política de reinicio lo volvería a abrir.
    ? { reiniciar: () => cerrar(() => process.exit(1)), apagarNoDisponible: 'El programa corre dentro de Docker: para apagarlo usá «docker compose stop» (Reiniciar sí funciona desde acá).' }
    : {
      apagar: () => cerrar(() => process.exit(0)),
      reiniciar: () => cerrar(() => {
        let salida = 'ignore';
        try { const fd = openSync('servidor.log', 'a'); salida = fd; } catch { /* sin registro */ }
        spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { detached: true, stdio: ['ignore', salida, salida], windowsHide: true }).unref();
        process.exit(0);
      }),
    };
  servidor = http.createServer(crearManejador({ usuarios, faltantes, eventos, consultar: consultarTodos, estadoSeguimiento: seguimiento.estado, sistema, permisos }));
  servidor
    .on('error', e => {
      if (e.code === 'EADDRINUSE') { // ya hay un servidor en ese puerto: este proceso no hace falta
        console.log(`Ya hay un servidor corriendo en el puerto ${entorno.puerto}: este proceso se cierra. Si actualizaste el programa, reiniciá el servidor para que use los archivos nuevos.`);
        process.exit(0);
      }
      console.error(e);
    })
    .listen(entorno.puerto, entorno.host, () => {
      console.log(entorno.faltantesMinutos > 0 ? `Seguimiento de faltantes en vivo: se revisa cada ${entorno.faltantesMinutos} min` : 'Seguimiento automático de faltantes desactivado');
      console.log(`Servidor listo en el puerto ${entorno.puerto}${entorno.accesoClave ? ' (con clave de acceso)' : ' (SIN clave de acceso)'}`);
      // Deja en el registro qué droguerías están configuradas (y qué variable falta), para entender rápido un "sin configurar".
      for (const s of cargarSitios(true)) {
        const falta = faltantesDeConfiguracion(s);
        console.log(`[${s.nombre}] ${falta.length ? `FALTA completar en .env: ${falta.join(', ')}` : `configurada${s.soloCodigos ? ' (API directa: busca por código)' : ''}`}`);
      }
      mantenerSesiones(cargarSitios(true));
    });
}
