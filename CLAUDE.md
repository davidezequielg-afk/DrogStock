# Stock Droguerías — notas del proyecto

Datos que el dueño del proyecto pidió recordar:

- **Del Sud usa SOLO la API oficial** (número de cliente + clave, sin `@` en `DELSUD_USER`). **No tiene captcha ni inicio de sesión manual**: el dueño pidió sacar el portal web de Del Sud (ya no existe en el código; `abrir-delsud.bat` y `DELSUD_WEB_*` se eliminaron). Busca por código; por nombre usa el catálogo propio.
- **Suizo** entra al portal web por HTTP con usuario y clave: sin navegador ni captcha. No hay API de Suizo en el código.
- **Asoprofarma** es la única que necesita una persona para el captcha (ventana de Chrome/Edge en Windows); se busca una API oficial sin captcha. No se evade ningún captcha.
- **Verificado por el dueño con `scripts/verificar-login`:** el login de Asoprofarma tiene **captcha** y además pide un **código por mail en cada ingreso nuevo** (no recuerda el navegador). Una persona inicia sesión una vez y después el programa renueva la sesión por HTTP; la pestaña Administración muestra cuánto dura cada sesión. No se automatiza el captcha ni el código del mail.
- **Decisión del dueño:** el servidor corre en **una PC de la compañía (Windows, con el instalador `setup.exe`), accesible por la red local** (`http://NOMBRE-PC:3000`). **No se usa Docker, ni Tailscale, ni nube.** Por eso Asoprofarma (captcha con ventana de Chrome) sí funciona.
- Repositorio oficial: `davidezequielg-afk/DrogStock` (rama `main`). Las claves del `.env` nunca van a git (`.env`, `datos/`, `perfiles/` están ignorados).
- **Sin «pedir»:** el dueño pidió sacar la opción de pedir (no hay botón «+ Pedir», ni «Mi pedido», ni carrito, ni ruta para que un usuario cree pedidos). Los pedidos se crean solo al **importar un archivo** (encargado/admin). Existe la pestaña «Lista de faltas» (solo mirar, sin casillas) y el Stock se ve en una línea por producto con un recuadro de color por droguería.
- Respuestas y textos de la app en español (Argentina, voseo). Las pruebas se corren con `node --test` (131 al momento de escribir esto).
