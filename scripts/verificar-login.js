// Verifica si el login de un portal se puede hacer "solo" o si pide captcha.
// Uso:  node scripts/verificar-login.js            (pregunta URL, usuario y clave)
//       node scripts/verificar-login.js --url=https://... --usuario=xxx        (la clave: variable VERIF_CLAVE o se pregunta)
//       --navegador=RUTA   usar un Chrome/Edge concreto      --espera=90   segundos para resolver un captcha a mano
//
// Qué hace: abre una ventana visible, escribe usuario y clave como lo haría una persona y aprieta «Ingresar», UNA sola vez
// (para no bloquear la cuenta). Informa si hay captcha y si se pudo entrar. NO resuelve ni evade ningún captcha: si aparece,
// lo dice y, si querés, espera a que lo resuelvas vos en la ventana.
import readline from 'node:readline';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));

function preguntar(texto, { oculto = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) { rl._writeToOutput = s => { if (s.includes(texto)) rl.output.write(s); else if (s === '\r\n' || s === '\n') rl.output.write(s); }; }
    rl.question(texto, r => { rl.close(); resolve(r.trim()); });
  });
}

const URL_CAPTCHA = /recaptcha|hcaptcha|turnstile|captcha|arkoselabs|funcaptcha/i;

async function abrirNavegador() {
  const opciones = { headless: Boolean(args.headless) }; // --headless solo para pruebas automáticas
  if (args.navegador && args.navegador !== true) return chromium.launch({ ...opciones, executablePath: args.navegador });
  for (const channel of ['chrome', 'msedge']) { try { return await chromium.launch({ ...opciones, channel }); } catch { /* probar el siguiente */ } }
  return chromium.launch(opciones);
}

// ¿Hay un captcha en la página? Por pedidos de red hechos y por lo que se ve en la página.
async function hayCaptcha(page, pedidos) {
  const enRed = [...pedidos].filter(u => URL_CAPTCHA.test(u));
  const enPagina = await page.evaluate(() => {
    const marcas = [];
    for (const el of document.querySelectorAll('iframe[src], script[src], .g-recaptcha, [data-sitekey], .h-captcha, .cf-turnstile, [class*="captcha" i], [id*="captcha" i]')) {
      const t = el.src || el.className || el.id || '';
      if (/captcha|turnstile|data-sitekey/i.test(String(t)) || el.hasAttribute('data-sitekey')) marcas.push(String(t).slice(0, 90) || 'data-sitekey');
    }
    return marcas;
  }).catch(() => []);
  return { enRed, enPagina };
}

// ¿La página parece "ya adentro"? (no hay campo de clave a la vista y apareció algo típico de una sesión iniciada)
async function pareceAdentro(page, urlLogin) {
  const hayClave = await page.locator('input[type="password"]:visible').count().catch(() => 1);
  const salida = await page.locator('text=/cerrar sesi[oó]n|salir|logout|mi cuenta/i').first().isVisible().catch(() => false);
  const cambioUrl = page.url().split(/[?#]/)[0] !== urlLogin.split(/[?#]/)[0];
  return hayClave === 0 && (salida || cambioUrl);
}

async function main() {
  let url = args.url && args.url !== true ? args.url : await preguntar('URL del login (ej. https://...): ');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const usuario = args.usuario && args.usuario !== true ? args.usuario : await preguntar('Usuario: ');
  const clave = process.env.VERIF_CLAVE || await preguntar('Clave (no se muestra): ', { oculto: true });
  const esperaMs = (Number(args.espera) || 90) * 1000;
  if (!usuario || !clave) { console.log('Hace falta usuario y clave.'); process.exit(2); }

  console.log('\n[1/4] Abriendo el navegador…');
  const navegador = await abrirNavegador();
  const page = await (await navegador.newContext()).newPage();
  const pedidos = new Set();
  page.on('request', r => pedidos.add(r.url()));
  const resultado = { captcha: false, pruebas: [], veredicto: '' };

  try {
    console.log(`[2/4] Abriendo ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('input[type="password"]', { timeout: 25_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const campoClave = page.locator('input[type="password"]:visible').first();
    if (!(await campoClave.count())) { resultado.veredicto = 'NO SE PUDO EVALUAR: no encontré un formulario de login con campo de clave en esa dirección. Revisá que sea la URL de la pantalla de login.'; return resultado; }

    let c = await hayCaptcha(page, pedidos);
    if (c.enRed.length || c.enPagina.length) { resultado.captcha = true; resultado.pruebas.push(...c.enRed.slice(0, 3), ...c.enPagina.slice(0, 3)); }

    console.log('[3/4] Escribiendo usuario y clave, y apretando «Ingresar» (un solo intento)…');
    const campoUsuario = page.locator('input[type="email"]:visible, input[name*="user" i]:visible, input[name*="mail" i]:visible, input[name*="login" i]:visible, input[type="text"]:visible').first();
    if (await campoUsuario.count()) await campoUsuario.fill(usuario); else console.log('   (no encontré el campo de usuario: probá escribirlo vos en la ventana)');
    await campoClave.fill(clave);
    const boton = page.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:visible:has-text("Ingresar"), button:visible:has-text("Iniciar"), button:visible:has-text("Entrar"), button:visible:has-text("Login")').first();
    if (await boton.count()) await boton.click().catch(() => {}); else await campoClave.press('Enter');

    await page.waitForTimeout(4000);
    c = await hayCaptcha(page, pedidos);
    if (c.enRed.length || c.enPagina.length) { resultado.captcha = true; resultado.pruebas = [...new Set([...resultado.pruebas, ...c.enRed.slice(0, 3), ...c.enPagina.slice(0, 3)])]; }
    // ¿se ve un desafío (imágenes / casilla «no soy un robot») delante del formulario?
    const desafio = await page.locator('iframe[src*="recaptcha" i]:visible, iframe[title*="recaptcha" i]:visible, iframe[src*="hcaptcha" i]:visible, iframe[src*="turnstile" i]:visible').count().catch(() => 0);

    if (await pareceAdentro(page, url)) {
      resultado.veredicto = resultado.captcha
        ? 'ENTRÓ SOLA, aunque la página tiene un captcha (puede ser invisible o puntuar en silencio). Probá repetirlo 2 o 3 veces en distintos momentos antes de confiar.'
        : 'ENTRÓ SOLA: no se detectó ningún captcha. El login se puede automatizar.';
      return resultado;
    }
    if (resultado.captcha || desafio) {
      console.log(`[4/4] La página muestra un captcha y no entró sola. Si querés, resolvelo vos en la ventana: espero hasta ${Math.round(esperaMs / 1000)} s…`);
      const hasta = Date.now() + esperaMs;
      while (Date.now() < hasta) { if (await pareceAdentro(page, url)) { resultado.veredicto = 'CON CAPTCHA: NO entra sola. Entró recién cuando lo resolviste vos a mano. Hace falta una persona (o una API oficial).'; return resultado; } await page.waitForTimeout(1500); }
      resultado.veredicto = 'CON CAPTCHA: NO entró sola (y no se resolvió a tiempo). Hace falta una persona o una API oficial.';
      return resultado;
    }
    const aviso = await page.locator('[role="alert"], .error, .alert, .alert-danger, .mat-error, .invalid-feedback, [class*="error" i]').first().innerText({ timeout: 1500 }).catch(() => '');
    resultado.veredicto = `NO ENTRÓ y no se vio ningún captcha. ${aviso ? `El portal dijo: «${aviso.trim().slice(0, 150)}». ` : ''}Revisá el usuario y la clave (¡no repitas el intento muchas veces: puede bloquear la cuenta!).`;
    return resultado;
  } finally {
    console.log('\nCerrando el navegador en 5 s…'); await new Promise(r => setTimeout(r, 5000)); await navegador.close().catch(() => {});
  }
}

main().then(r => {
  if (!r) return;
  console.log('\n================ RESULTADO ================');
  console.log(`¿Hay captcha?  ${r.captcha ? 'SÍ' : 'No se detectó'}`);
  if (r.pruebas.length) console.log('Pruebas:\n  - ' + r.pruebas.join('\n  - '));
  console.log(`\n${r.veredicto}\n`);
}).catch(e => { console.error('\nError inesperado:', e.message); process.exit(1); });
