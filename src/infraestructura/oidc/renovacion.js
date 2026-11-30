// CAPA INFRAESTRUCTURA: renovación estándar de tokens OIDC (grant refresh_token), por HTTP y sin navegador.
// Es lo mismo que hacen por detrás las propias páginas del portal. El inicio de sesión con captcha se hizo antes,
// en una ventana real; acá solo se renueva el acceso de esa sesión.
//
// Particularidades verificadas en Asoprofarma:
//  - El servidor ata el token al User-Agent del navegador que inició sesión: hay que enviar el mismo (si no: "ContextChanged").
//  - Cada renovación entrega un token de renovación NUEVO y anula el anterior: siempre hay que guardar el último.

export class SesionInvalida extends Error {
  constructor(mensaje) { super(mensaje); this.invalido = true; }
}

// Devuelve { token, refresh, exp } (exp en milisegundos). Lanza SesionInvalida si el servidor rechaza el token
// de renovación (vencido, ya usado, o atado a otro navegador); cualquier otro fallo se lanza como Error común.
// clientSecret: solo para portales cuyo cliente web lo incluye en su propio código público (Del Sud).
export async function renovarToken({ endpoint, clientId, clientSecret, refreshToken, scope, userAgent }) {
  const cuerpo = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
  if (clientSecret) cuerpo.set('client_secret', clientSecret);
  if (scope) cuerpo.set('scope', scope);
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...(userAgent ? { 'User-Agent': userAgent } : {}) },
    body: cuerpo,
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.access_token) {
    return { token: j.access_token, refresh: j.refresh_token ?? refreshToken, exp: Date.now() + Number(j.expires_in ?? 300) * 1000 };
  }
  if (r.status === 400 || r.status === 401) throw new SesionInvalida(`el servidor rechazó la renovación (${j.error ?? r.status})`);
  throw new Error(`falló la renovación de la sesión (HTTP ${r.status})`);
}
