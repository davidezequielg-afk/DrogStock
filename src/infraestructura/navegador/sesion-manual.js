// CAPA INFRAESTRUCTURA: sesión manual asistida. Se abre un Chrome/Edge normal (sin automatizar) para que la
// PERSONA inicie sesión sola, captcha incluido. Después la app se conecta a esa ventana ya abierta
// (puerto de depuración local) y trabaja con la sesión iniciada. No evade ninguna verificación.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { RAIZ } from '../../config/entorno.js';

const PUERTOS = { suizo: 9331, asoprofarma: 9332 };

const EXES = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  ],
  msedge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

export function buscarNavegador(preferido = 'chrome') {
  const orden = preferido === 'msedge' ? ['msedge', 'chrome'] : ['chrome', 'msedge'];
  for (const nombre of orden) {
    const exe = EXES[nombre].find(p => fs.existsSync(p));
    if (exe) return { nombre, exe };
  }
  throw new Error('No se encontró Chrome ni Edge instalados.');
}

export const puertoAbierto = puerto => new Promise(res => {
  const s = net.connect(puerto, '127.0.0.1');
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('error', () => res(false));
});

// Abre (o reutiliza) la ventana de esa droguería. Un perfil propio conserva la sesión entre usos.
// ¿Está abierta la ventana de esa droguería?
export const ventanaAbierta = sitio => PUERTOS[sitio.id] ? puertoAbierto(PUERTOS[sitio.id]) : Promise.resolve(false);

// Espera (hasta `ms`) a que la ventana de esa droguería esté abierta. Devuelve true/false.
export async function esperarVentana(sitio, ms = 20_000) {
  const hasta = Date.now() + ms;
  while (Date.now() < hasta) { if (await ventanaAbierta(sitio)) return true; await new Promise(r => setTimeout(r, 500)); }
  return false;
}

export async function abrirVentanaManual(sitio, preferido) {
  const puerto = PUERTOS[sitio.id];
  if (!puerto) throw new Error(`Sin puerto asignado para ${sitio.id}`);
  if (await puertoAbierto(puerto)) return { puerto, yaAbierta: true };
  const { nombre, exe } = buscarNavegador(preferido);
  const perfil = path.join(RAIZ, 'perfiles', sitio.id);
  fs.mkdirSync(perfil, { recursive: true });
  spawn(exe, [`--remote-debugging-port=${puerto}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check',
    // Un perfil nuevo de Edge abre una pantalla de bienvenida/sincronización que, al cerrarse, cierra toda la ventana.
    '--disable-sync', '--disable-features=msEdgeSyncConsent,msEdgeEnableSyncConfirmation', '--edge-skip-first-run',
    // Sin extensiones ni tareas de fondo: conectar por CDP a un Edge con sus extensiones internas tardaba ~7 s.
    '--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-background-networking',
    sitio.url],
    { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 40 && !(await puertoAbierto(puerto)); i++) await new Promise(r => setTimeout(r, 250));
  console.log(`Se abrió ${nombre} para ${sitio.nombre}.`);
  return { puerto, yaAbierta: false };
}

// Se conecta a la ventana ya abierta. browser.close() solo desconecta; la ventana sigue abierta.
export async function conectar(sitio) {
  process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
  const { chromium } = await import('playwright');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PUERTOS[sitio.id]}`);
  return { browser, ctx: browser.contexts()[0] };
}

// Ejecuta `trabajo(page)` en una pestaña nueva de la ventana con la sesión iniciada, y la cierra al terminar.
// Con { reutilizar: true } (recién abierta la ventana) usa su primera pestaña, que ya está cargando el sitio:
// se ahorra abrir y cargar otra, y no se cierra.
export async function conPagina(sitio, trabajo, { reutilizar = false } = {}) {
  if (!(await puertoAbierto(PUERTOS[sitio.id]))) {
    const e = new Error(`La ventana de ${sitio.nombre} no está abierta. Abrila con scripts\\abrir-${sitio.id}.bat e iniciá sesión.`);
    e.ventanaCerrada = true;
    throw e;
  }
  const { browser, ctx } = await conectar(sitio);
  try {
    // Recién abierta, la ventana puede no haber cargado su primera página todavía: se parte de la URL del sitio.
    const existente = ctx.pages().find(p => /^https?:/.test(p.url()) || p.url() === 'about:blank');
    if (reutilizar && existente) {
      // Si la pestaña todavía está en blanco (la ventana recién arranca), se la lleva al sitio sin esperar.
      if (!existente.url().startsWith('http')) await existente.goto(sitio.url, { waitUntil: 'domcontentloaded' });
      return await trabajo(existente);
    }
    const base = existente?.url().startsWith('http') ? existente.url() : sitio.url;
    const page = await ctx.newPage();
    try {
      // Algunos portales tienen la aplicación en otro dominio que el login (sitio.urlInicio).
      await page.goto(sitio.urlInicio ?? new URL('/', base).href, { waitUntil: 'domcontentloaded' });
      return await trabajo(page);
    } finally {
      await page.close().catch(() => {});
    }
  } finally {
    await browser.close(); // solo desconecta: la ventana sigue abierta
  }
}

// Borra el perfil guardado de ese portal (solo si su ventana está cerrada). Sirve para partir de una sesión limpia:
// si el token de renovación se usó por HTTP, el perfil conserva uno viejo ya anulado y no hay que leerlo de ahí.
export async function limpiarPerfil(sitio) {
  if (await puertoAbierto(PUERTOS[sitio.id])) return false;
  try { fs.rmSync(path.join(RAIZ, 'perfiles', sitio.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); return true; }
  catch { return false; }
}

// Cierra por completo la ventana de ese portal (cuando ya no hace falta: la sesión se renueva por HTTP).
export async function cerrarVentana(sitio) {
  if (!(await puertoAbierto(PUERTOS[sitio.id]))) return;
  const { browser } = await conectar(sitio);
  try {
    const cdp = await browser.newBrowserCDPSession();
    await cdp.send('Browser.close').catch(() => {});
  } catch { /* ya estaba cerrándose */ }
}
