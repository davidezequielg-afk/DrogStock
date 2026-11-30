// CAPA INFRAESTRUCTURA: cliente HTTP con cookies y redirecciones manuales (para portales de pedidos).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

export class SesionHttp {
  cookies = new Map();

  #guardarCookies(res) {
    for (const c of res.headers.getSetCookie?.() || []) {
      const [par] = c.split(';');
      const i = par.indexOf('=');
      if (i > 0) this.cookies.set(par.slice(0, i).trim(), par.slice(i + 1).trim());
    }
  }

  // Devuelve { url, html } de la página final, siguiendo redirecciones y conservando cookies.
  async pedir(url, { metodo = 'GET', form } = {}) {
    for (let saltos = 0; saltos < 8; saltos++) {
      const res = await fetch(url, {
        method: metodo, redirect: 'manual',
        headers: {
          'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9',
          Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: form ? new URLSearchParams(form).toString() : undefined,
        signal: AbortSignal.timeout(30000),
      });
      this.#guardarCookies(res);
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location'), url).href; metodo = 'GET'; form = undefined; continue;
      }
      const buf = await res.arrayBuffer();
      const utf8 = /utf-?8/i.test(res.headers.get('content-type') || '');
      return { url, html: new TextDecoder(utf8 ? 'utf-8' : 'windows-1252').decode(buf) };
    }
    throw new Error('Demasiadas redirecciones');
  }
}

export const limpiarHtml = s => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").trim();
