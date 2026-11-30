# Stock Droguerías — notas del proyecto

Datos que el dueño del proyecto pidió recordar:

- **Del Sud ya usa la API oficial** (número de cliente + clave, sin `@` en `DELSUD_USER`). **No necesita captcha ni ventana de Chrome.** El portal web de Del Sud (con reCAPTCHA) es solo un respaldo opcional y no hace falta.
- **Suizo** entra al portal web por HTTP con usuario y clave: sin navegador ni captcha. No hay API de Suizo en el código.
- **Asoprofarma** es la única que necesita una persona para el captcha (ventana de Chrome/Edge en Windows); se busca una API oficial sin captcha. No se evade ningún captcha.
- Por eso, en **Docker o en la nube funcionan Suizo y Del Sud**; Asoprofarma sigue necesitando una PC con Windows.
- Repositorio oficial: `davidezequielg-afk/DrogStock` (rama `main`). Las claves del `.env` nunca van a git (`.env`, `datos/`, `perfiles/` están ignorados).
- Respuestas y textos de la app en español (Argentina, voseo). Las pruebas se corren con `node --test` (131 al momento de escribir esto).
