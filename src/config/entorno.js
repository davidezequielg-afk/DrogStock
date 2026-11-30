// CAPA CONFIG: lee el .env una sola vez y expone la configuración. No tiene lógica de negocio.
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
// El .env se busca junto al proyecto, sin depender de desde qué carpeta se ejecute.
dotenv.config({ path: path.join(RAIZ, '.env') });

const lista = v => (v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

export const entorno = {
  puerto: Number(process.env.PORT || 3000),
  // 0.0.0.0 = accesible desde otras PCs de la red. 127.0.0.1 = solo esta PC.
  host: process.env.HOST || '0.0.0.0',
  // Clave compartida OPCIONAL para toda la pantalla (como antes). Aparte, pedir exige iniciar sesión con usuario propio.
  accesoUsuario: process.env.ACCESO_USUARIO || 'stock',
  accesoClave: process.env.ACCESO_CLAVE || '',
  // Cada cuántos minutos se vuelve a consultar el stock de los productos en falta (0 = no revisar solo).
  faltantesMinutos: Math.max(0, Number.isFinite(Number(process.env.FALTANTES_MINUTOS || 10)) ? Number(process.env.FALTANTES_MINUTOS || 10) : 10),
  // Administrador inicial (solo se usa si todavía no hay usuarios).
  adminUsuario: (process.env.ADMIN_USUARIO || 'admin').trim().toLowerCase(),
  adminClave: process.env.ADMIN_CLAVE || '',
  // Si es true, cuando la sesión de Del Sud no está iniciada se intenta UNA vez entrar con DELSUD_USER / DELSUD_PASS.
  autologinManual: /^(1|true|si|sí)$/i.test(process.env.AUTOLOGIN_MANUAL || ''),
  // null = todas las droguerías definidas
  sitiosActivos: lista(process.env.ACTIVAS).length ? lista(process.env.ACTIVAS) : null,
};

// Credenciales de una droguería: variables <ID>_URL, <ID>_USER y <ID>_PASS.
export function credencialesDe(id) {
  const p = id.toUpperCase();
  const e = n => (process.env[`${p}_${n}`] || '').trim();
  // WEB_USER / WEB_PASS: cuenta del portal web cuando, además, se usa una API con otro usuario (ej. Del Sud: API + portal).
  return { url: e('URL'), user: e('USER'), pass: e('PASS'), webUser: e('WEB_USER'), webPass: e('WEB_PASS') };
}
