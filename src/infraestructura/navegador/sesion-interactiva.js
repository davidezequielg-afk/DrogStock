// CAPA INFRAESTRUCTURA: abre el inicio de sesión manual en la sesión del USUARIO que está frente a la PC.
//
// El servidor instalado con setup.exe corre como servicio de Windows (cuenta SYSTEM, sin pantalla): una ventana de Chrome lanzada
// directamente desde ahí queda invisible. Para que el botón «Iniciar sesión» muestre la ventana, se usa una tarea programada que
// corre scripts\abrir-<droguería>.bat como usuario común (grupo Usuarios); Windows la ejecuta en la sesión de quien está logueado.
// Solo Windows; en otros sistemas (o si algo falla) devuelve null y se abre la ventana directamente.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { RAIZ } from '../../config/entorno.js';
import { esperarVentana } from './sesion-manual.js';

export const nombreDeTarea = sitio => `Stock Droguerias - Login ${sitio.id}`;

// ¿El servidor corre en una sesión con pantalla (iniciar.bat) o como servicio? En una sesión con pantalla se abre directo.
export const sesionInteractiva = (env = process.env) => /^(console|rdp-tcp)/i.test(env.SESSIONNAME ?? '');

// Script de PowerShell que crea (o reemplaza) la tarea y la ejecuta. Las comillas simples se duplican para ir dentro de '...'.
export function scriptTarea({ nombre, bat }) {
  const q = s => String(s).replace(/'/g, "''");
  return [
    `$ErrorActionPreference = 'Stop'`,
    `$accion = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c ""' + '${q(bat)}' + '""')`,
    `$usuarios = New-ScheduledTaskPrincipal -GroupId 'BUILTIN\\Users' -RunLevel Limited`,
    `Register-ScheduledTask -TaskName '${q(nombre)}' -Action $accion -Principal $usuarios -Force | Out-Null`,
    `Start-ScheduledTask -TaskName '${q(nombre)}'`,
  ].join('\n');
}

const correr = (comando, args) => new Promise(resolve => {
  const p = spawn(comando, args, { windowsHide: true, stdio: 'ignore' });
  p.on('error', () => resolve(1));
  p.on('exit', c => resolve(c ?? 1));
});

// Devuelve { yaAbierta: false, via: 'tarea', abierta } si pudo lanzarla, o null si no corresponde / no se pudo.
export async function abrirEnSesionDelUsuario(sitio, { plataforma = process.platform, env = process.env, ejecutar = correr, esperar = esperarVentana } = {}) {
  if (plataforma !== 'win32' || sesionInteractiva(env)) return null;
  const bat = path.join(RAIZ, 'scripts', `abrir-${sitio.id}.bat`);
  if (!fs.existsSync(bat)) return null;
  const cod = await ejecutar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
    Buffer.from(scriptTarea({ nombre: nombreDeTarea(sitio), bat }), 'utf16le').toString('base64')]);
  if (cod !== 0) return null;
  return { yaAbierta: false, via: 'tarea', abierta: await esperar(sitio) };
}
