# Stock Droguerías

Pantalla web interna para consultar, en un solo lugar, el stock de productos en los portales de pedidos de droguerías. Cargás las credenciales de tu empresa en un archivo `.env` y la app inicia sesión por vos y te muestra, por cada producto, si hay stock.

Droguerías soportadas:

| Droguería | Cómo se consulta | Estado |
|---|---|---|
| **Suizo Argentina** | Directo por HTTP (inicio de sesión automático) | Funciona |
| **Droguería del Sud** | Dos modos. Con **número de cliente y clave** (`DELSUD_USER` sin `@`; no hace falta `DELSUD_URL`) usa la **API oficial** de DDS por HTTP, sin ventana ni captcha: **busca por código de barras o de material, no por nombre** (ver abajo). Con **correo** usa el portal web: el login (reCAPTCHA) se hace **una vez** en una ventana y después la sesión se renueva por HTTP | Funciona |
| **Asoprofarma** | Igual que Del Sud (catálogo completo + stock por troquel) | Funciona |

### Droguerías con login por captcha: Asoprofarma (y el portal web de Del Sud, que es opcional)

Su login tiene verificación anti-robots (reCAPTCHA), por eso la app **no inicia sesión por HTTP** ni evade el captcha: el login lo hace siempre una ventana de navegador real. Pero **solo hace falta una vez**; después todo es HTTP, sin ventana:

1. **Login (una vez)**: una ventana de Chrome o Edge inicia sesión. Hay dos formas:
   - **A mano**: `scripts\abrir-delsud.bat` / `scripts\abrir-asoprofarma.bat` (o `npm run abrir -- delsud`) abre la ventana y vos entrás.
   - **Automática (opcional)**: con `AUTOLOGIN_MANUAL=true` y `<ID>_USER` / `<ID>_PASS` en el `.env`, si no hay sesión la app hace **un solo intento** con un perfil limpio. Si el portal lo rechaza, no reintenta hasta reiniciar el servidor (para no bloquear la cuenta) y hay que entrar a mano.
2. **Se guarda el token de renovación** en `datos/<id>.json` (**tan sensible como una contraseña**; está en `.gitignore`) y la ventana se cierra.
3. **Renovación por HTTP**: es el mecanismo estándar OIDC (`refresh_token`) que usan las propias páginas. El servidor del portal ata el token al `User-Agent` del navegador que inició sesión (se guarda y se reenvía) y entrega un token **nuevo en cada uso** (se guarda siempre el último). Los tokens de acceso duran ~6 min (Asoprofarma) y 60 min (Del Sud); el servidor los renueva solo.
4. **Búsqueda**: directo a la API del portal, en paralelo y en milisegundos.

La ventana solo vuelve a abrirse si el token de renovación deja de servir (vencido o anulado). Verificado: después de 7 minutos sin uso, la renovación sigue funcionando y el arranque tarda ~1 s sin ninguna ventana. En Asoprofarma el stock es **Disponible / Sin stock** (la pantalla lo muestra como "Normal" / "Falta") y la búsqueda es por nombre, presentación, código de barras o troquel (no por droga).

> **Aviso:** esta herramienta usa cuentas de clientes de droguerías. Usala solo con cuentas propias y revisá que los términos de uso de cada portal permitan la consulta automatizada y el uso compartido. No evade captchas ni protecciones anti-robots: si un portal las usa, no se puede automatizar sin un acuerdo o API oficial.

## Qué hace

- Busca por **nombre** o por **código** (códigos de barras, troquel o código de droguería: cualquier número de 5 o más dígitos).
- Varios productos a la vez (separados por coma), consultados en paralelo.
- Muestra el stock con las mismas etiquetas en todas las droguerías: **Disponible / Poco stock / Sin stock** (Suizo informa Si / Pocos / No y se traduce), y un filtro "Solo con stock".
- Búsquedas rápidas: reutiliza la sesión iniciada en el portal (entre 0,05 y 1,2 s por búsqueda); el servidor arranca en ~2 s sin abrir ninguna ventana.
- Funciona en red: un servidor, varias PCs usándolo desde el navegador, con clave de acceso opcional.
- También disponible por consola, con exportación a CSV.

## Arquitectura

Código en capas. Las dependencias apuntan siempre hacia adentro: las capas externas conocen a las internas, nunca al revés.

```
src/
├── config/            Configuración: lee el .env y expone valores. Sin lógica.
│   └── entorno.js
├── dominio/           Reglas puras y formas de datos. No depende de nada externo.
│   ├── resultado.js       (filas de resultado, clasificación del stock, esCodigo)
│   ├── pedido.js          (roles, estados, validación de usuarios y de renglones de pedido)
│   ├── exportacion.js     (formato de archivo de pedido de cada droguería y su nombre)
│   └── importacion.js     (lectura de esos archivos, con sus codificaciones)
├── aplicacion/        Casos de uso: orquesta, no sabe de HTTP ni de HTML.
│   ├── catalogo.js        (portales + credenciales = "sitios")
│   ├── consultar-stock.js (consulta N productos en M droguerías)
│   ├── sesiones.js        (caché y renovación de sesiones)
│   ├── usuarios.js        (usuarios y claves con scrypt)
│   ├── pedidos.js         (pedidos, quién los pidió, exportación)
│   ├── faltantes.js       (seguimiento de productos en falta)
│   ├── seguimiento.js     (revisión automática de los faltantes)
│   └── faltas.js          (una lista de productos buscada en todas las droguerías)
├── infraestructura/   Todo lo que toca el exterior.
│   ├── almacen/           Archivos JSON en datos/ (usuarios, pedidos, sesiones)
│   ├── http/              Cliente HTTP con cookies
│   ├── oidc/              Renovación de sesión (Del Sud, Asoprofarma)
│   ├── navegador/         Ventana de Chrome/Edge solo para iniciar sesión con captcha
│   └── portales/          Un archivo por droguería + registro (index.js)
├── interfaces/        Cómo se usa la aplicación.
│   ├── web/               Servidor HTTP: rutas, sesiones (auth.js), avisos en vivo (eventos.js), arranque
│   └── cli/               Consola
├── crear-admin.js     Crea el administrador inicial (lo usa el instalador)
├── server.js          Punto de entrada web
└── index.js           Punto de entrada de consola
public/                Pantalla web, sin dependencias
├── index.html, login.html
├── css/estilos.css
└── js/                    comun, stock, pedido, pedidos, usuarios, envivo, inicio (se cargan en ese orden)
scripts/               Scripts de Windows que se instalan junto al programa (iniciar, abrir-*, servidor-oculto)
build-setup/           Cómo se arma el instalador setup.exe (build-setup.ps1, instalar.ps1, generar-setup.bat)
instaladores/          Lugar para el instalador de Node.js (para instalar sin internet)
test/                  Pruebas automáticas (node:test), por tema: dominio/, portales/, pedidos/, web/
datos/                 Se crea solo al usar la app: usuarios, pedidos y sesiones (no se sube a git)
```

Flujo de una búsqueda:

```
Navegador ─► interfaces/web ─► aplicacion/consultar-stock ─► infraestructura/portales/<drogueria>
 (public/)     (rutas, auth)      (sesiones, paralelismo)       (login + búsqueda + lectura de la tabla)
```

## Requisitos

- Windows 10/11 (el instalador y los scripts son para Windows; la app en sí es Node.js).
- [Node.js](https://nodejs.org) 20 o superior (LTS recomendado).
- Conexión a internet para llegar a los portales.

## Instalación rápida (local)

```bash
git clone <URL-DEL-REPOSITORIO>
cd stock-droguerias
npm install
copy .env.example .env     # y completá tus datos (ver Configuración)
npm run web
```

Abrí http://localhost:3000. En Windows también podés hacer doble clic en `scripts\iniciar.bat`.

## Instalación como servidor en una empresa (varias PCs)

Pensada para dejarla funcionando en una PC con Windows y que las demás entren desde el navegador, sin instalar nada más. Todo se hace con el instalador gráfico **`setup.exe`** (se descarga de *Releases* en GitHub o se genera con `build-setup\generar-setup.bat`, que necesita Windows y Node.js).

**En la PC servidor** (una sola vez): ejecutá `setup.exe` y elegí **Servidor**. El instalador te pide la carpeta, las claves de las droguerías y el **administrador del sistema**, y hace todo solo:
- copia el programa e instala Node.js si falta (usa el de `instaladores/` si está, así funciona sin internet),
- guarda tu configuración en el `.env` y crea el administrador (en disco queda solo el hash de su clave),
- abre el puerto 3000 en el firewall (redes privadas y de dominio),
- registra una tarea para que el servidor **arranque solo** con Windows.

**En cada PC de la empresa**: ejecutá `setup.exe` y elegí **Cliente**. Busca el servidor en la red y deja el ícono en el escritorio (no instala nada más).

Más detalle en [LEEME.txt](LEEME.txt). Recomendaciones: reservar una IP fija para el servidor en el router y, si la red no es de confianza, definir `ACCESO_CLAVE`.

## Configuración (`.env`)

Copiá `.env.example` como `.env`. **Nunca lo subas al repositorio** (ya está en `.gitignore`).

| Variable | Descripción |
|---|---|
| `ACCESO_USUARIO` / `ACCESO_CLAVE` | Clave compartida opcional para ver la pantalla (Basic Auth). Si `ACCESO_CLAVE` está vacía, no se pide nada. **Recomendado en red.** |
| `ADMIN_USUARIO` / `ADMIN_CLAVE` | Administrador que se crea en el primer arranque. La clave son 4 números; sin `ADMIN_CLAVE` se genera una al azar y se muestra en la consola / `servidor.log`. |
| `<ID>_URL` | Página de login de la droguería (`SUIZO_URL`, `ASOPROFARMA_URL`...). |
| `<ID>_USER` / `<ID>_PASS` | Usuario y contraseña de la droguería. |
| `ACTIVAS` | Droguerías que usa la consola (la pantalla web ofrece todas). |
| `FALTANTES_MINUTOS` | Cada cuántos minutos se revisa solo el stock de los productos en falta (10 por defecto; `0` lo desactiva). |
| `DELSUD_WEB_USER` / `DELSUD_WEB_PASS` | Cuenta del portal web de Del Sud (correo y clave), cuando `DELSUD_USER` es el número de cliente de la API. Opcional: solo se usan para entrar solo con `AUTOLOGIN_MANUAL`. |
| `AUTOLOGIN_MANUAL` | Con `true`, si no hay sesión en Del Sud / Asoprofarma se hace un solo intento de entrar con `<ID>_USER` / `<ID>_PASS`. |
| `PORT` / `HOST` | Puerto (3000) y dirección de escucha. `HOST=127.0.0.1` limita a la propia PC. |

## Pedidos y usuarios

**Ver el stock no requiere usuario.** Para pedir hay que iniciar sesión con usuario propio (botón *+ Pedir* en cada producto).

1. El usuario junta productos en **Mi pedido** y lo envía. Queda guardado con **quién lo pidió** y cuándo (`datos/pedidos.json`). La app **no envía nada** a las droguerías por sí sola.
2. El admin/encargado ve en **Pedidos recibidos** quién pidió qué, por droguería, y puede **exportar** el pedido, marcarlo como **cargado a mano** en el portal, **Rechazar** o **Marcar como enviado** cuando termina el pedido en el portal.
3. Al iniciar sesión, el **administrador** ve una pestaña **Usuarios** para crear usuarios eligiendo su rol, cambiarles el nombre o la clave, desactivarlos o eliminarlos. Las claves son de **4 números** y se guardan con scrypt. **Usuarios de la versión anterior** (claves de 6 números, `datos/usuarios.json`): no hace falta tocarlos. Entran escribiendo los **primeros 4 números** de su clave (sin los últimos 2) —o la clave completa de siempre— y desde ese momento su clave es de 4 números. Como las claves se guardan mezcladas (hash) y no se pueden recortar, la app reconoce ese caso probando las 100 posibilidades de los últimos 2 dígitos; la primera vez tarda ~1 s. Una clave anterior que no sea de 6 números sigue sirviendo tal cual hasta que el administrador la cambie. Al renombrar a un usuario, sus pedidos anteriores pasan a mostrar el nombre nuevo; al eliminarlo, sus pedidos se conservan.

| Rol | Puede |
|---|---|
| **Usuario** | Consultar stock y hacer pedidos; ve solo los suyos. |
| **Encargado** | Lo anterior, y ver los pedidos de todos (con quién los pidió) exportarlos a archivo, y marcarlos como cargados, enviados o rechazados. |
| **Administrador** | Todo lo del encargado, y administrar usuarios. |

El **instalador** (`setup.exe`) tiene una página *Administrador del sistema* donde se crea el primer administrador; en disco queda solo el hash de su clave (`src/crear-admin.js`). Si se reinstala sobre una carpeta que ya tiene usuarios, se conservan.

### Exportar pedidos y productos en falta

Solo para **encargados y administradores**, en la pestaña *Pedidos recibidos*:

- **Exportar pendientes**: genera un archivo de texto por droguería (Suizo, Del Sud, Asoprofarma) con todo lo pendiente, sumando cantidades por código de barras, listo para subir al portal. También hay *Exportar este pedido* en cada droguería de un pedido. El formato sale de los archivos de ejemplo de cada droguería (46 caracteres por línea, saltos CRLF):
  - Del Sud y Asoprofarma: código de barras (13) + cantidad (3, a la derecha) + nombre (30).
  - Suizo: código de barras (13) + nombre (30) + cantidad (3, con ceros).
  - Cada archivo se descarga con el nombre que espera su portal: **`DDS.txt`** (Del Sud), **`pedido.txt`** (Asoprofarma) y **`pedsec`** (Suizo, sin extensión). Siempre es el mismo nombre; si ya hay uno en la carpeta de descargas, el navegador le agrega "(1)".
  - Los nombres se exportan sin tildes (los ejemplos mezclan codificaciones); el producto se identifica por el código de barras.
- **Importar pedido** (también solo encargados y administradores): *Importar pedido* lee un archivo con el mismo formato de cada droguería (reconoce la droguería por el nombre `DDS.txt`, `pedido.txt` o `pedsec`) (por ejemplo el que genera el sistema de la farmacia), muestra primero qué se va a cargar y qué líneas tienen error, y al confirmar crea un pedido a nombre de quien importa. Entiende las codificaciones de los archivos de ejemplo (tildes y "ñ"), avisa si se eligió la droguería equivocada y no importa las líneas inválidas. Como el archivo trae el código de barras, lo importado ya se puede volver a exportar. Máximo 500 productos por pedido y 600 KB por archivo.
- **Lista de faltas en todas las droguerías**: en *Importar pedido*, la opción **Lista de faltas (formato Suizo)** (se elige sola si el archivo se llama `faltas…`, aunque termine en `.pdf`) lee el archivo con el formato de Suizo y busca **cada producto por código de barras en las tres droguerías**. Muestra una tabla con dónde aparece y con qué estado (Disponible / Poco stock / Sin stock / No aparece), y permite tildar de qué droguería agregar cada uno (con la cantidad editable; *Marcar la primera con stock* lo hace de una vez). Lo tildado se crea como un pedido a tu nombre, listo para **Exportar pendientes**; si se agrega algo sin stock, queda en el seguimiento de productos en falta. Hasta 150 productos por lista. Si una droguería no responde (por ejemplo, sin sesión iniciada) se avisa y no se insiste producto por producto. Tiene que ser un archivo de texto: un PDF de verdad no se puede leer.
- **Código de barras**: el archivo lo necesita. Se completa solo en Asoprofarma y cuando se buscó por código de barras y salió un único producto; si falta, el encargado lo escribe en el pedido. Los productos sin código **no se exportan** (se avisa cuáles) y no se inventa ningún código.
- **Seguimiento en vivo**: el servidor vuelve a consultar solo el stock de lo que está en falta cada `FALTANTES_MINUTOS` minutos (10 por defecto; `0` lo desactiva) y no hace nada si no hay nada en seguimiento. Las pantallas abiertas se actualizan al instante, sin recargar, y muestran un aviso emergente cuando entra un pedido nuevo o aparece stock (al encargado y a quien lo pidió). Si el stock vuelve a faltar, el producto vuelve a *En falta*. Una revisión que se cuelga se abandona a los 2 minutos.
- **Disponibilidad en vivo de un producto en falta**: en *Productos en falta*, cada producto muestra **el estado ahora en cada droguería** (no solo donde faltó) y un aviso verde «✓ Hay stock en Del Sud» si en otra sí hay. Mientras esa pantalla está abierta se consulta sola cada 30 segundos (la hace el encargado/admin y todos ven lo guardado; si hay varias pantallas, comparten la misma consulta de 15 s). Hace falta el **código de barras** del producto para ver las otras droguerías (si no lo tiene, se puede escribir en la tarjeta); sin él solo se sigue su droguería, para no confundir productos. Una droguería que no responde aparece como «Sin datos» con el motivo.
- **Productos en falta**: lo que se pide sin stock pasa a la sección *Productos en falta* (también se puede agregar a mano con el botón *En falta*). Un mismo producto pedido por varias personas es un solo seguimiento. El encargado puede **volver a consultar el stock** (uno o todos), agregar notas y marcarlo como resuelto; cuando aparece stock, se marca *¡Hay stock!*. Cada usuario ve el seguimiento de lo que pidió.

### Lista propia de productos

Pestaña **Productos** (encargado y admin): una lista con el **código de barras**, el nombre y el **último estado en cada droguería** de los productos que usa la farmacia (`datos/productos.json`).

- **Se llena sola** con todo lo que tenga código de barras: lo que se busca, se pide, se importa o aparece en una lista de faltas. También se puede **agregar a mano** y, al importar un archivo, con **Solo agregar a la lista de productos** (sirven tus archivos de las droguerías para arrancar con cientos de productos).
- **Actualizar estados** consulta cada código de barras en las tres droguerías y guarda el estado de cada una (Disponible / Poco stock / Sin stock / No aparece). Si una droguería no responde, lo informa y actualiza las demás.
- **Del Sud por nombre**: como la API de Del Sud solo entiende códigos, al buscar por nombre se buscan en esta lista los productos cuyo nombre coincide y se consulta su **estado actual por código de barras**. Solo encuentra productos que ya están en la lista.
- Hasta 20.000 productos. Un usuario común no ve la lista, pero las búsquedas por nombre la usan igual.
- **Catálogo de Del Sud en tu propia PC** (descarga única): en la pestaña Productos, **Descargar catálogo de Del Sud** recorre con la API oficial los códigos de material (de 100.000 a 400.000: unas 60 consultas de 5000, ~10 minutos, con pausas) y guarda **nombre, código de material y estado** de todos los productos en `datos/catalogo-delsud.json`. Se puede **pausar**, **retoma donde quedó** (también tras reiniciar) y **ampliar hasta 999.999**; si DDS rechaza o limita el uso, se detiene sola y no insiste. Con **Descargar JSON** te bajás el archivo. Con él, **cualquier persona puede buscar por nombre en Del Sud** y se consulta el estado actual por código de material. No trae **códigos de barras**: la API solo los devuelve si se consulta por ellos.
- **Velocidad de la búsqueda por nombre en Del Sud**: el nombre se busca en el catálogo guardado en tu PC (milisegundos) y el estado de **todos** los productos que coinciden se pide a la API en **una sola llamada**, sin esperar a las otras droguerías. Medido contra DDS real: **~0,2 s** con 1 o con 20 candidatos (antes 0,6 a 1,9 s). Si la conexión estuvo inactiva unos segundos, la primera consulta puede tardar hasta ~1 s más (abrir una conexión nueva). La pantalla muestra cuánto tardó cada búsqueda.
- **Catálogo de consulta (para que cualquiera busque por nombre en Del Sud)**: en la pestaña Productos, **Cargar catálogo de Asoprofarma** descarga su catálogo completo (~27.000 productos con código de barras; requiere Asoprofarma configurada y con sesión iniciada) y lo guarda en `datos/catalogo-externo.json`. No es tu lista: no se muestra producto por producto ni se actualiza solo. Con él, **cualquier persona que use la pantalla, con o sin usuario**, puede buscar por nombre en Del Sud: el servidor traduce el nombre a hasta 20 códigos de barras (primero tu lista, después el catálogo) y consulta el estado actual de cada uno en Del Sud por la API. Encuentra lo que Asoprofarma también vende (casi todo), con los nombres de Asoprofarma; conviene volver a cargarlo de vez en cuando.

> **Pendiente:** la carga automática del pedido en el carrito de cada droguería. Se sacó por ahora: hace falta conocer cómo agrega productos al carrito cada portal. Mientras tanto, el encargado exporta el archivo de pedido, lo sube en el portal y marca el pedido como cargado.

## Uso

**Pantalla web**: escribí el producto y apretá Enter. Para varios, separalos con coma. Al buscar, el panel se contrae y los resultados quedan a la vista.

**Consola**:

```bash
npm run stock -- "aveno" 7793742005565     # o listá productos en productos.txt
npm run abrir -- asoprofarma               # abre la ventana de sesión (también: delsud)
npm test                                   # pruebas
```

`npm run stock` guarda además `resultado.csv`.

## Agregar una droguería

1. **Entender el portal**: abrí el portal en el navegador, entrá, hacé una búsqueda y mirá en las herramientas de desarrollo (F12 → *Network*) cómo inicia sesión y cómo busca. No subas capturas ni archivos con datos de tu cuenta.
2. **Crear el portal**: copiá `src/infraestructura/portales/suizo.js` y adaptalo. Un portal exporta:
   ```js
   export const miDrogueria = {
     id: 'midrogueria',            // define MIDROGUERIA_URL / _USER / _PASS en el .env
     nombre: 'Mi Droguería',
     http: { login(sitio) {...}, buscar(sesion, consulta) {...} },  // buscar devuelve [{ nombre, stock }]
   };
   ```
   Si el login tiene captcha, mirá `delsud.js` (sesión iniciada a mano una vez y renovada por HTTP).
3. **Registrarlo** en `src/infraestructura/portales/index.js`.
4. **Probar**: escribí un test con un fragmento real de la respuesta (ver `test/portales/suizo.test.js`).

## Seguridad

- Las credenciales viven solo en el `.env` del servidor y **nunca se envían al navegador**.
- Con `ACCESO_CLAVE` la pantalla pide usuario y clave; sin ella cualquiera en la red puede consultar con las cuentas de la empresa.
- No compartas la carpeta completa en la red: contiene el `.env`.
- Los portales se consultan solo con las cuentas que cargaste; no se guarda ningún dato de los productos.

## Limitaciones

- **Del Sud con la API oficial no busca por nombre** (la API de stock de DDS solo entiende códigos), así que para buscar por nombre la app usa, en este orden:
  1. el **portal web de Del Sud** (cuenta con correo), si hay una sesión iniciada: ejecutá una vez `scripts\abrir-delsud.bat`, entrá con tu correo y dejá la ventana (la sesión se renueva sola por HTTP). Los códigos siguen yendo por la API. Si querés que la app pueda entrar sola, agregá `DELSUD_WEB_USER` y `DELSUD_WEB_PASS` (con `AUTOLOGIN_MANUAL=true`);
  2. el **catálogo de DDS** (`ObtenerCatalogoProductos`), si DDS lo habilita en tu cuenta: la app lo detecta sola (si no hay permiso responde "Acceso denegado" y no insiste por 6 horas);
  3. los **códigos de barras que encuentran las otras droguerías** (por ejemplo Asoprofarma, que trae el código de cada producto);
  4. si nada de eso es posible, un aviso que lo explica.

- Los portales informan si hay o no stock (Suizo además "Poco stock"), no cantidades exactas.
- La búsqueda por nombre de Suizo coincide con el nombre comercial del producto, no con la droga (para medicamentos, buscá por marca o por código).
- Se muestran hasta 30 resultados por búsqueda.
- Portales con captcha o verificación anti-robots (por ejemplo reCAPTCHA) no se pueden automatizar.

## Pruebas

```bash
npm test
```

Están en `test/`, ordenadas por tema: `dominio/` (reglas puras), `portales/` (lectura de cada droguería y renovación de sesión), `pedidos/` (usuarios, pedidos, exportar/importar, faltantes y avisos en vivo) y `web/` (autenticación).

## Archivos de apoyo

| Archivo | Para qué |
|---|---|
| `setup.exe` | Instalador gráfico (servidor o cliente). |
| `build-setup\generar-setup.bat` | Genera `setup.exe` (doble clic; necesita Windows y Node.js). |
| `scripts\iniciar.bat` | Inicia el servidor y abre la pantalla (uso local). |
| `scripts\servidor-oculto.vbs` | Arranca el servidor sin ventana (lo usa la tarea de inicio de Windows). |
| `scripts\abrir-delsud.bat`, `scripts\abrir-asoprofarma.bat` | Abren la ventana para iniciar sesión a mano en esas droguerías. |
| `.env.example` | Plantilla de configuración. |

## Licencia

A definir por el autor del repositorio.


## Stock dentro de un pedido

Cada droguería del pedido tiene **Ver stock ahora** (`POST /api/pedidos/:id/stock`): consulta cada producto por código de barras y guarda su estado. Al exportar, `soloStock=1` deja solo los que tienen stock confirmado (Disponible o Poco stock). El botón **+ Seguir faltante** agrega un producto al seguimiento.

El catálogo de Del Sud también se puede **importar** desde un archivo JSON (botón «Importar JSON» en Productos): sirve para llevar el catálogo descargado a otra PC o restaurarlo.

## Apagar y reiniciar el servidor

El administrador tiene en la pestaña **Usuarios** la tarjeta «Servidor» con los botones **Reiniciar** (cierra el programa y lo vuelve a abrir solo, útil después de actualizar archivos) y **Apagar** (para volver a usarlo hay que abrir `iniciar.bat` o reiniciar la PC).

## Lista de productos y borrado de pedidos

La pestaña **Productos** solo contiene lo que agregás vos; los pedidos, búsquedas e importaciones no la llenan (solo actualizan el estado de lo que ya está). Solo el **admin** puede eliminar pedidos (botón «Eliminar pedido»).

## Administración: permisos por rol

El administrador tiene una pestaña **Administración** donde elige, para **Encargado** y **Usuario**, qué puede hacer cada uno: hacer pedidos, ver los pedidos de todos, marcarlos como enviados/rechazados, exportar e importar archivos, seguir productos en falta y ver la lista de productos. El administrador siempre puede todo. Sin cambios rige lo de siempre (el encargado todo; el usuario solo pedir). Se guarda en `datos/permisos.json` y el servidor lo hace cumplir en cada pedido; a quien ya tiene el programa abierto le llega al recargar.

## Pedidos: confirmación, cancelación y filtros

Al enviar un pedido se muestra su número en «Mis pedidos». Mientras todas sus droguerías estén pendientes, lo puede **cancelar** quien lo pidió o quien resuelve pedidos (queda registrado). La lista tiene filtros por estado, usuario y texto (producto, nota o número), muestra 20 y carga más con «Mostrar más». Cada producto indica si su stock es «al pedir» o cuándo se vio, y avisa si el mismo código de barras está pedido en otra droguería.

## Docker

Para correr el programa en un contenedor (en tu PC, un servidor o la nube):

```bash
cp .env.example .env        # completá las claves (el .env NO entra en la imagen: se pasa al arrancar)
docker compose up -d --build
```

- Se entra en `http://localhost:3000` (otro puerto: `PUERTO_WEB=8080` en el `.env`).
- Los datos (usuarios, pedidos, catálogos) quedan en el volumen `stock-datos`: sobreviven a actualizar la imagen.
- `docker compose logs -f stock` muestra el registro; `docker compose stop` lo apaga.
- El botón **Reiniciar** de la pantalla funciona (el contenedor se reinicia solo). **Apagar** se hace con `docker compose stop`.
- Para actualizar: `git pull` (o reemplazar los archivos) y `docker compose up -d --build`.
- Dirección https pública sin abrir puertos: túnel de Cloudflare opcional, ver los comentarios de `docker-compose.yml` (`docker compose --profile tunel up -d`).

**Límite importante:** dentro de Docker no hay pantalla, así que no pueden abrirse las ventanas de Chrome para iniciar sesión con captcha. Funcionan **Suizo** (login HTTP) y **Del Sud por API**. **Asoprofarma** (y el portal web de Del Sud, que es opcional y no hace falta porque Del Sud ya usa la API) siguen necesitando el servidor en una PC con Windows, o una API oficial sin captcha.

## Publicar como sitio web (sin depender de `localhost`)

Con un servidor que tenga IP pública (un VPS de cualquier proveedor, con Docker instalado) y un dominio:

```bash
git clone https://github.com/davidezequielg-afk/DrogStock && cd DrogStock
cp .env.example .env     # completá: claves de las droguerías, ADMIN_USUARIO/ADMIN_CLAVE, y lo de abajo
```

En el `.env`:

```
DOMINIO=stock.tudominio.com
TRUST_PROXY=1
PUERTO_WEB=127.0.0.1:3000
```

En el DNS del dominio, un registro **A** hacia la IP del servidor. Abrí los puertos 80 y 443 y levantalo:

```bash
docker compose --profile web up -d --build
```

Caddy consigue y renueva solo el certificado https; el sitio queda en `https://stock.tudominio.com`. `TRUST_PROXY=1` hace que el programa use la IP real de cada visitante (límite de intentos de login) y marque la cookie de sesión como `Secure`. **No actives `TRUST_PROXY=1` si el puerto 3000 queda abierto a internet** (por eso `PUERTO_WEB=127.0.0.1:3000`).

Recomendado para un sitio público: poné `ACCESO_CLAVE` en el `.env` (clave compartida de entrada) además del login de cada usuario. Dentro del servidor funcionan **Suizo** y **Del Sud (API)**; **Asoprofarma** no (captcha) hasta tener una API oficial.
