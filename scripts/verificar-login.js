// Verifica si el login de un portal se puede hacer "solo", si pide captcha y/o un código por mail,
// y si ese código se pide SIEMPRE o solo la primera vez.
//
// Uso:  node scripts/verificar-login.js            (pregunta URL, usuario y clave)
//   --url=https://...  --usuario=xxx   (la clave: variable VERIF_CLAVE o se pregunta)
//   --espera=300       segundos que espera, tras apretar «Ingresar», a que entres (captcha o código del mail)  [300]
//   --cierre=60        segundos que deja la ventana abierta al terminar, para que mires                         [60]
//   --perfil=RUTA      carpeta donde se guarda el navegador de la prueba (por defecto perfiles/verificacion)
//   --navegador=RUTA   usar un Chrome/Edge concreto
//   --codigo=123456    (solo para pruebas automáticas) completa el código de mail
//
// Qué hace: abre una ventana visible con un perfil que se GUARDA entre pruebas (como el navegador de una persona),
// escribe usuario y clave y aprieta «Ingresar» UNA sola vez. Si aparece un captcha o un pedido de código por mail, lo dice
// y espera a que lo completes VOS en la ventana. Al repetir la prueba con el mismo perfil se ve si el portal vuelve a pedir
// el código. NO resuelve ni evade ningún captcha ni verificación.
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const num = (v, def) => (Number.isFinite(Number(v)) && v !== true && v !== undefined ? Number(v) : def);
const dormir = ms => new Promise(r => setTimeout(r, ms));

function preguntar(texto, { oculto = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) { rl._writeToOutput = s => { if (s.includes(texto) || s === '\r\n' || s === '\n') rl.output.write(s); }; }
    rl.question(texto, r => { rl.close(); resolve(r.trim()); });
  });
}

const URL_CAPTCHA = /recaptcha|hcaptcha|turnstile|captcha|arkoselabs|funcaptcha/i;

async function abrirContexto(carpeta) {
  const base = { headless: Boolean(args.headless) }; // --headless solo para pruebas automáticas
  if (args.navegador && args.navegador !== true) return chromium.launchPersistentContext(carpeta, { ...base, executablePath: args.navegador });
  for (const channel of ['chrome', 'msedge']) { try { return await chromium.launchPersistentContext(carpeta, { ...base, channel }); } catch { /* probar el siguiente */ } }
  return chromium.launchPersistentContext(carpeta, base);
}

// ¿Hay un captcha? Por pedidos de red hechos y por lo que se ve en la página.
async function hayCaptcha(page, pedidos) {
  const enRed = [...pedidos].filter(u => URL_CAPTCHA.test(u) && u !== page.url());
  const enPagina = await page.evaluate(() => {
    const marcas = [];
    for (const el of document.querySelectorAll('iframe[src], script[src], .g-recaptcha, [data-sitekey], .h-captcha, .cf-turnstile, [class*="captcha" i], [id*="captcha" i]')) {
      const t = el.src || el.className || el.id || '';
      if (/captcha|turnstile/i.test(String(t)) || el.hasAttribute('data-sitekey')) marcas.push(String(t).slice(0, 90) || 'data-sitekey');
    }
    return marcas;
  }).catch(() => []);
  return { enRed, enPagina };
}

// ¿La página pide un código (el que llega por mail / SMS / app)? Un campo corto de código y sin campo de clave.
const SEL_CODIGO = 'input[autocomplete="one-time-code"]:visible, input[name*="cod" i]:visible, input[name*="token" i]:visible, input[name*="otp" i]:visible, input[name*="verif" i]:visible, input[id*="cod" i]:visible, input[id*="otp" i]:visible, input[placeholder*="código" i]:visible, input[placeholder*="codigo" i]:visible, input[placeholder*="code" i]:visible';
async function pideCodigo(page) {
  if (await page.locator('input[type="password"]:visible').count().catch(() => 1)) return false;
  if (await page.locator(SEL_CODIGO).count().catch(() => 0)) return true;
  return page.locator('text=/c[oó]digo (de )?(verificaci[oó]n|seguridad|acceso)|te (enviamos|mandamos)|enviado a tu (correo|mail|e-?mail)|verification code/i').first().isVisible().catch(() => false);
}

async function pareceAdentro(page, urlLogin) {
  if (await page.locator('input[type="password"]:visible').count().catch(() => 1)) return false;
  if (await pideCodigo(page)) return false;
  const salida = await page.locator('text=/cerrar sesi[oó]n|salir|logout|mi cuenta/i').first().isVisible().catch(() => false);
  const cambioUrl = page.url().split(/[?#]/)[0] !== urlLogin.split(/[?#]/)[0];
  return salida || cambioUrl;
}

async function main() {
  let url = args.url && args.url !== true ? args.url : await preguntar('URL del login (ej. https://...): ');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const usuario = args.usuario && args.usuario !== true ? args.usuario : await preguntar('Usuario: ');
  const clave = process.env.VERIF_CLAVE || await preguntar('Clave (no se muestra): ', { oculto: true });
  const esperaMs = num(args.espera, 300) * 1000, cierreMs = num(args.cierre, 60) * 1000;
  const carpeta = path.resolve(args.perfil && args.perfil !== true ? args.perfil : 'perfiles/verificacion');
  if (!usuario || !clave) { console.log('Hace falta usuario y clave.'); process.exit(2); }

  fs.mkdirSync(carpeta, { recursive: true });
  const archivoHist = path.join(carpeta, 'historial-verificacion.json');
  let historial = []; try { historial = JSON.parse(fs.readFileSync(archivoHist, 'utf8')); } catch { /* primera vez */ }
  const corrida = historial.length + 1;

  console.log(`\n[1/4] Abriendo el navegador (prueba N.º ${corrida}${corrida > 1 ? ', con el perfil guardado de las anteriores' : ''})…`);
  const contexto = await abrirContexto(carpeta);
  const page = contexto.pages()[0] || await contexto.newPage();
  const pedidos = new Set();
  page.on('request', r => pedidos.add(r.url()));
  const r = { captcha: false, pruebas: [], codigo: false, entro: false, veredicto: '', corrida };

  try {
    console.log(`[2/4] Abriendo ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('input[type="password"]', { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1500);

    // Si ya hay una sesión guardada de la prueba anterior, se intenta cerrarla para probar el login de nuevo.
    if (await pareceAdentro(page, url)) {
      console.log('      Ya había una sesión iniciada (guardada de la prueba anterior). Intento cerrarla para volver a probar el login…');
      const salir = page.locator('a:visible, button:visible, [role="menuitem"]:visible').filter({ hasText: /cerrar sesi[oó]n|salir|logout/i }).first();
      if (await salir.count()) { await salir.click().catch(() => {}); await page.waitForTimeout(2500); await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {}); await page.waitForSelector('input[type="password"]', { timeout: 15_000 }).catch(() => {}); }
    }
    const campoClave = page.locator('input[type="password"]:visible').first();
    if (!(await campoClave.count())) {
      r.veredicto = (await pareceAdentro(page, url))
        ? 'NO SE PUDO PROBAR EL LOGIN: ya estaba adentro con la sesión guardada y no encontré cómo cerrarla. Cerrá sesión a mano en la ventana y repetí la prueba.'
        : 'NO SE PUDO EVALUAR: no encontré un formulario de login con campo de clave en esa dirección. Revisá que sea la URL de la pantalla de login.';
      return r;
    }
    const nota = c => { if (c.enRed.length || c.enPagina.length) { r.captcha = true; r.pruebas = [...new Set([...r.pruebas, ...c.enRed.slice(0, 3), ...c.enPagina.slice(0, 3)])]; } };
    nota(await hayCaptcha(page, pedidos));

    console.log('[3/4] Escribiendo usuario y clave, y apretando «Ingresar» (un solo intento)…');
    const campoUsuario = page.locator('input[type="email"]:visible, input[name*="user" i]:visible, input[name*="mail" i]:visible, input[name*="login" i]:visible, input[type="text"]:visible').first();
    if (await campoUsuario.count()) await campoUsuario.fill(usuario); else console.log('      (no encontré el campo de usuario: escribilo vos en la ventana)');
    await campoClave.fill(clave);
    const boton = page.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:visible:has-text("Ingresar"), button:visible:has-text("Iniciar"), button:visible:has-text("Entrar"), button:visible:has-text("Login")').first();
    if (await boton.count()) await boton.click().catch(() => {}); else await campoClave.press('Enter');

    // Espera a que entre: si aparece un captcha o un pedido de código, lo avisa y espera a que lo resuelvas vos.
    console.log(`[4/4] Esperando hasta ${Math.round(esperaMs / 1000)} s a que se complete el ingreso…`);
    const hasta = Date.now() + esperaMs; let avisoCodigo = false, avisoCaptcha = false, codigoPuesto = false;
    await page.waitForTimeout(3000);
    while (Date.now() < hasta) {
      nota(await hayCaptcha(page, pedidos));
      if (await pareceAdentro(page, url)) { r.entro = true; break; }
      if (await pideCodigo(page)) {
        r.codigo = true;
        if (!avisoCodigo) { avisoCodigo = true; console.log('      >> El portal pide un CÓDIGO (llega por mail). Escribilo vos en la ventana y confirmá. Te espero…'); }
        if (args.codigo && args.codigo !== true && !codigoPuesto) {
          codigoPuesto = true;
          await page.locator(SEL_CODIGO).first().fill(String(args.codigo)).catch(() => {});
          const b2 = page.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:visible:has-text("Verificar"), button:visible:has-text("Confirmar"), button:visible:has-text("Ingresar")').first();
          if (await b2.count()) await b2.click().catch(() => {}); else await page.keyboard.press('Enter');
        }
      } else if (!avisoCaptcha && (r.captcha && await page.locator('iframe[src*="recaptcha" i]:visible, iframe[src*="hcaptcha" i]:visible, iframe[src*="turnstile" i]:visible').count().catch(() => 0))) {
        avisoCaptcha = true; console.log('      >> Apareció un CAPTCHA. Resolvelo vos en la ventana. Te espero…');
      }
      await page.waitForTimeout(1500);
    }

    if (r.entro) {
      r.veredicto = r.codigo
        ? `ENTRÓ, pero pidió un CÓDIGO por mail${r.captcha ? ' y la página tiene captcha' : ''}. No entra solo con usuario y clave: hace falta una persona para el código.${corrida === 1 ? ' REPETÍ la prueba (mismo perfil) para ver si esta vez NO lo vuelve a pedir.' : ''}`
        : `ENTRÓ SOLO con usuario y clave${r.captcha ? ' (la página tiene captcha, pero no se mostró; probá repetirlo en otro momento)' : ' y sin pedir captcha ni código'}.`;
      const previa = historial.filter(h => h.entro).at(-1);
      if (previa?.codigo && !r.codigo) r.veredicto += `\n>>> La prueba anterior pidió el código y ESTA NO: el portal recuerda el navegador. El código se pide una sola vez (mientras se use este mismo perfil).`;
      if (previa?.codigo && r.codigo) r.veredicto += `\n>>> La prueba anterior también pidió el código, y esta también: el portal lo pide en CADA ingreso (no recuerda el navegador).`;
    } else {
      const aviso = await page.locator('[role="alert"], .error, .alert, .alert-danger, .mat-error, .invalid-feedback, [class*="error" i]').first().innerText({ timeout: 1500 }).catch(() => '');
      r.veredicto = r.codigo || r.captcha
        ? `NO ENTRÓ a tiempo (${r.codigo ? 'pedía el código de mail' : 'había captcha'}). Repetí la prueba y completalo en la ventana dentro del tiempo (podés alargarlo con --espera=600).`
        : `NO ENTRÓ y no se vio captcha ni pedido de código. ${aviso ? `El portal dijo: «${aviso.trim().slice(0, 150)}». ` : ''}Revisá usuario y clave (¡no repitas el intento muchas veces: puede bloquear la cuenta!).`;
    }
    return r;
  } finally {
    historial.push({ fecha: new Date().toISOString(), captcha: r.captcha, codigo: r.codigo, entro: r.entro });
    try { fs.writeFileSync(archivoHist, JSON.stringify(historial, null, 1)); } catch { /* no es grave */ }
    if (cierreMs > 0) console.log(`\nLa ventana queda abierta ${Math.round(cierreMs / 1000)} s más para que mires (después se cierra)…`);
    await dormir(cierreMs); await contexto.close().catch(() => {});
  }
}

main().then(r => {
  if (!r) return;
  console.log('\n================ RESULTADO ================');
  console.log(`Prueba N.º ${r.corrida}`);
  console.log(`¿Hay captcha?        ${r.captcha ? 'SÍ' : 'No se detectó'}`);
  console.log(`¿Pidió código mail?  ${r.codigo ? 'SÍ' : 'No'}`);
  console.log(`¿Entró?              ${r.entro ? 'Sí' : 'No'}`);
  if (r.pruebas.length) console.log('Pruebas del captcha:\n  - ' + r.pruebas.join('\n  - '));
  console.log(`\n${r.veredicto}\n`);
}).catch(e => { console.error('\nError inesperado:', e.message); process.exit(1); });
