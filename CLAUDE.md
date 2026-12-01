# Stock Droguerías — notas del proyecto

Datos que el dueño del proyecto pidió recordar:

- **Del Sud ya usa la API oficial** (número de cliente + clave, sin `@` en `DELSUD_USER`). **No necesita captcha ni ventana de Chrome.** El portal web de Del Sud (con reCAPTCHA) es solo un respaldo opcional y no hace falta.
- **Suizo** entra al portal web por HTTP con usuario y clave: sin navegador ni captcha. No hay API de Suizo en el código.
- **Asoprofarma** es la única que necesita una persona para el captcha (ventana de Chrome/Edge en Windows); se busca una API oficial sin captcha. No se evade ningún captcha.
- **Decisión del dueño:** el servidor corre en **una PC de la compañía (Windows, con el instalador `setup.exe`), accesible por la red local** (`http://NOMBRE-PC:3000`). **No se usa Docker, ni Tailscale, ni nube.** Por eso Asoprofarma (captcha con ventana de Chrome) sí funciona.
- Repositorio oficial: `davidezequielg-afk/DrogStock` (rama `main`). Las claves del `.env` nunca van a git (`.env`, `datos/`, `perfiles/` están ignorados).
- Respuestas y textos de la app en español (Argentina, voseo). Las pruebas se corren con `node --test` (131 al momento de escribir esto).
