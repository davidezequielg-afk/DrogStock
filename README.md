# Stock Droguerías

Pantalla web interna para consultar, en un solo lugar, el stock de productos en los portales de pedidos de droguerías. Cargás las credenciales de tu empresa en un archivo `.env` y la app inicia sesión por vos y te muestra, por cada producto, si hay stock.

Droguerías soportadas:

| Droguería | Cómo se consulta | Estado |
|---|---|---|
| **Suizo Argentina** | Directo por HTTP (inicio de sesión automático) | Funciona |
| **Droguería del Sud** | **API oficial** de DDS por HTTP con **número de cliente y clave** (`DELSUD_USER` sin `@`; no hace falta `DELSUD_URL`): sin ventana, sin captcha y sin inicio de sesión manual. **Busca por código de barras o de material, no por nombre** (ver abajo) | Funciona |
| **Asoprofarma** | Igual que Del Sud (catálogo completo + stock por troquel) | Funciona |

### Droguería con login por captcha: Asoprofarma

Su login tiene verificación anti-robots (reCAPTCHA), por eso la app **no inicia sesión por HTTP** ni evade el captcha: el login lo hace siempre una ventana de navegador real. Pero **solo hace falta una vez**; después todo es HTTP, sin ventana:

1. **Login (una vez)**: una ventana de Chrome o Edge inicia sesión. Hay dos formas:
   - **A mano**: `scripts\abrir-asoprofarma.bat` (o `npm run abrir -- asoprofarma`) abre la ventana y vos entrás.
   - **Automática (opcional)**: con `AUTOLOGIN_MANUAL=true` y `<ID>_USER` / `<ID>_PASS` en el `.env`, si no hay sesión la app hace **un solo intento** con un perfil limpio. Si el portal lo rechaza, no reintenta hasta reiniciar el servidor (para no bloquear la cuenta) y hay que entrar a mano.
2. **Se guarda el token de renovación** en `datos/<id>.json` (**tan sensible como una contraseña**; está en `.gitignore`) y la ventana se cierra.
3. **Renovación por HTTP**: es el mecanismo estándar OIDC (`refresh_token`) que usan las propias páginas. El servidor del portal ata el token al `User-Agent` del navegador que inició sesión (se guarda y se reenvía) y entrega un token **nuevo en cada uso** (se guarda siempre el último). Los tokens de acceso duran ~6 min en Asoprofarma; el servidor los renueva solo.
4. **Búsqueda**: directo a la API del portal, en paralelo y en milisegundos.

La ventana solo vuelve a abrirse si el token de renovación deja de servir (vencido o anulado). Verificado: después de 7 minutos sin uso, la renovación sigue funcionando y el arranque tarda ~1 s sin ninguna ventana. En Asoprofarma el stock es **Disponible / Sin stock** (la pantalla lo muestra como "Normal" / "Falta") y la búsqueda es por nombre, presentación, código de barras o troquel (no por droga).

> **Aviso:** esta herramienta usa cuentas de clientes de droguerías. Usala solo con cuentas propias y revisá que los términos de uso de cada portal permitan la consulta automatizada y el uso compartido. No evade captchas ni protecciones anti-robots: si un portal las usa, no se puede automatizar sin un acuerdo o API oficial.

## Qué hace

- Busca por **nombre** o por **código** (códigos de barras, troquel o código de droguería: cualquier número de 5 o más dígitos).
- Varios productos a la vez (separados por coma), consultados en paralelo.
- Muestra cada producto en **una línea**, con un recuadro de color por droguería. El mismo producto escrito distinto en cada droguería (por ejemplo «LOTEMAX GTS X 5 ML», «LOTEMAX 05% SUS OFT X 5ML» y «LOTEMAX 0,5% 5 ML SUSP») se junta en una sola línea: se compara la marca y los números (volumen, dosis, porcentaje); en la línea se muestra un solo nombre (al pasar el mouse sobre un estado se ve cómo lo llama esa droguería y su código de barras). Presentaciones distintas (120 ml / 250 ml) no se juntan (Suizo, Del Sud y, al final, Asoprofarma). Etiquetas iguales en todas: **Disponible / Poco stock / Sin stock** (Suizo informa Si / Pocos / No y se traduce), y un filtro "Solo con stock".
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
│   ├── usuario.js         (roles y validación de usuarios y claves)
│   ├── codigo-barras.js   (normalizar un código de barras)
│   └── importacion.js     (lectura del archivo de faltas, con sus codificaciones)
├── aplicacion/        Casos de uso: orquesta, no sabe de HTTP ni de HTML.
│   ├── catalogo.js        (portales + credenciales = "sitios")
│   ├── consultar-stock.js (consulta N productos en M droguerías)
│   ├── sesiones.js        (caché y renovación de sesiones)
│   ├── usuarios.js        (usuarios y claves con scrypt)
│   ├── historial-sesiones.js (cuánto dura cada sesión de Asoprofarma)
│   ├── productos.js, catalogo-dds.js, catalogo-externo.js (lista de productos y catálogos)
│   └── faltas.js          (una lista de productos buscada en todas las droguerías)
├── infraestructura/   Todo lo que toca el exterior.
│   ├── almacen/           Archivos JSON en datos/ (usuarios, lista de faltas, sesiones)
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
└── js/                    comun, stock, sesiones, faltas, usuarios, administracion, productos, envivo, inicio (se cargan en ese orden)
scripts/               Scripts de Windows que se instalan junto al programa (iniciar, abrir-*, servidor-oculto)
build-setup/           Cómo se arma el instalador setup.exe (build-setup.ps1, instalar.ps1, generar-setup.bat)
instaladores/          Lugar para el instalador de Node.js (para instalar sin internet)
test/                  Pruebas automáticas (node:test), por tema: dominio/, portales/, pedidos/ (lista de faltas, productos, catálogos, sesiones) y web/
datos/                 Se crea solo al usar la app: usuarios, lista de faltas, productos y sesiones (no se sube a git)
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
| `AUTOLOGIN_MANUAL` | Con `true`, si no hay sesión en Del Sud / Asoprofarma se hace un solo intento de entrar con `<ID>_USER` / `<ID>_PASS`. |
| `PORT` / `HOST` | Puerto (3000) y dirección de escucha. `HOST=127.0.0.1` limita a la propia PC. |

## Usuarios y lista de faltas

**Ver el stock y usar la lista de faltas no requiere usuario**: cualquiera que abra la página (hoy el programa es para una sola farmacia) puede buscar stock, importar el archivo de faltas, quitar productos y vaciar la lista. El programa no tiene pedidos: solo consulta el stock, muestra la lista de faltas y administra usuarios. Los usuarios sirven para la parte de administración.

- **Usuarios** (solo administrador): pestaña **Usuarios** para crear usuarios eligiendo su rol, cambiarles el nombre o la clave, desactivarlos o eliminarlos. Las claves son de **4 números** y se guardan con scrypt. **Usuarios de la versión anterior** (claves de 6 números) entran con su clave de siempre o con las primeras 4 cifras, y pasan solos a 4.
- **Roles**: **Administrador** (todo: usuarios, Administración, la pestaña Productos y los botones de servidor), **Encargado** y **Usuario** (por ahora iguales: la lista de faltas y el stock los usa cualquiera, con o sin usuario).
- **Administración** (solo administrador): muestra quién puede usar cada parte (Stock y Lista de faltas: todos; Productos, Usuarios y Administración: solo admin) y el estado de las sesiones de las droguerías. Ya no hay permisos por rol: el historial de git tiene ese código por si más adelante hace falta separar farmacias.
- **Lista de faltas**: pestaña visible para todos. **Cada archivo pertenece a una droguería**, que se reconoce por su nombre: **`pedsec`** (o `faltas…`) = Suizo, **`DDS.txt`** = Del Sud, **`pedido.txt`** = Asoprofarma; si el nombre no lo dice, se elige en «El archivo es de:». Se lee con el formato de esa droguería y **cada producto se consulta solo, por código de barras, en todas las droguerías**. Si el producto **tiene stock en la droguería del archivo, no está en falta y no aparece**. Los que faltan ahí quedan guardados (`datos/lista-faltas.json`, con la etiqueta «Falta en …») en **dos secciones**: **«Hay stock en otra droguería»** (se ve en cuál, en verde o amarillo; se saca con **Quitar** cuando ya se resolvió) y **«No hay en ninguna droguería»**. La lista se va completando: un producto que ya está **se omite aunque venga de otra droguería** (nunca aparece dos veces). Botones: **Volver a consultar el stock** (lo que ahora tiene stock en su droguería sale de la lista y el resto pasa de una sección a la otra si cambia), **Quitar** y **Vaciar la lista**. Es solo para **mirar**: no crea pedidos ni hay casillas.

El **instalador** (`setup.exe`) tiene una página *Administrador del sistema* donde se crea el primer administrador; en disco queda solo el hash de su clave (`src/crear-admin.js`). Si se reinstala sobre una carpeta que ya tiene usuarios, se conservan.

### Lista propia de productos (solo administrador)

Pestaña **Productos**: una lista con el **código de barras**, el nombre y el **último estado en cada droguería** de los productos que usa la farmacia (`datos/productos.json`).

- Tiene **solo lo que el administrador agrega a mano**; buscar o ver una lista de faltas no la llena (solo actualiza el estado de lo que ya está).
- **Actualizar estados** consulta cada código de barras en las droguerías y guarda el estado de cada una. Si una droguería no responde, lo informa y actualiza las demás.
- **Del Sud por nombre**: como la API de Del Sud solo entiende códigos, al buscar por nombre se usan los catálogos y esta lista para traducir el nombre a códigos de barras y se consulta su **estado actual**.
- Hasta 20.000 productos.
- **Catálogo de Del Sud en tu propia PC** (descarga única): **Descargar catálogo de Del Sud** recorre con la API oficial los códigos de material (de 100.000 a 400.000, ~10 minutos, con pausas) y guarda nombre y estado (`datos/catalogo-delsud.json`). También se puede **Descargar JSON** y **Importar JSON** (llevarlo a otra PC o restaurarlo).
- **Catálogo de Asoprofarma**: **Cargar catálogo de Asoprofarma** descarga su catálogo completo (~27.000 productos con código de barras; requiere Asoprofarma con sesión iniciada) y sirve para buscar por nombre en Del Sud.

## Verificación por código de barras y otras protecciones

- **Verificación por código de barras:** en una búsqueda por nombre, Asoprofarma informa el código de barras de cada producto. Con esos códigos el programa consulta a **Suizo y Del Sud por código**: así se sabe con certeza cuál es ese mismo producto en cada una y no se confunde con otro parecido. Lo que no se puede verificar (por ejemplo, si Asoprofarma no tiene sesión) se junta por parecido de nombre y forma farmacéutica (comprimido, jarabe, crema…: si no coincide, no se junta).
- **Rapidez y páginas:** los resultados se muestran apenas responden las droguerías, **de a 10 productos por página** y con el contador de páginas abajo (en Stock y en Lista de faltas). La verificación por código de barras va después, en segundo plano y **de a una página por vez**: primero los productos de la página que se está mirando y, mientras tanto, la siguiente, y la siguiente (si saltás a otra página, sigue por ahí). Mientras confirma aparece «confirmando por código de barras…» arriba. Los productos se ordenan siempre igual (primero los que empiezan con lo escrito y después por orden alfabético), así las páginas no se mueven al confirmar. La confirmación puede juntar dos líneas que eran el mismo producto: en ese caso el total baja un poco.
- **Avisos y Lista de faltas:** si una droguería no responde, Stock muestra una línea chica («No se pudo consultar … Avisale al administrador»); el detalle técnico lo ve solo el administrador. En la **Lista de faltas** hay un buscador (nombre o código), el origen del archivo se dice una sola vez y **«Quitar» se puede «Deshacer» durante 6 segundos**. Las pestañas se manejan también con las flechas del teclado.
- **Más resultados:** cada droguería muestra hasta 30 por búsqueda; si llegó al tope, avisa «Muestra solo los primeros 30: escribí más letras». Buscando por las primeras letras, Suizo trae primero lo que empieza con lo escrito.
- **Lista de faltas:** un archivo puede tener hasta 1500 productos (se consultan por tandas). Si una droguería no se pudo consultar (por ejemplo Asoprofarma sin sesión), el producto queda en **«No se pudo confirmar»** y no en «No hay en ninguna droguería»; se indica cuándo se consultó el stock por última vez (en rojo si pasó más de un día).
- **Respaldo diario:** el servidor copia usuarios, lista de faltas, productos e historial de sesiones a `datos/respaldos/AAAA-MM-DD/` (al arrancar y cada 6 horas; se conservan los últimos 7 días). No se copian las sesiones de las droguerías.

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
  1. el **catálogo de DDS** (`ObtenerCatalogoProductos`), si DDS lo habilita en tu cuenta: la app lo detecta sola (si no hay permiso responde "Acceso denegado" y no insiste por 6 horas);
  2. los **códigos de barras que encuentran las otras droguerías** (por ejemplo Asoprofarma, que trae el código de cada producto);
  3. si nada de eso es posible, un aviso que lo explica.

- Los portales informan si hay o no stock (Suizo además "Poco stock"), no cantidades exactas.
- La búsqueda por nombre de Suizo coincide con el nombre comercial del producto, no con la droga (para medicamentos, buscá por marca o por código).
- Se muestran hasta 30 resultados por búsqueda.
- Portales con captcha o verificación anti-robots (por ejemplo reCAPTCHA) no se pueden automatizar.

## Pruebas

```bash
npm test
```

Están en `test/`, ordenadas por tema: `dominio/` (reglas puras), `portales/` (lectura de cada droguería y renovación de sesión), `pedidos/` (lista de faltas, productos, catálogos y estado de sesiones) y `web/` (autenticación).

## Archivos de apoyo

| Archivo | Para qué |
|---|---|
| `setup.exe` | Instalador gráfico (servidor o cliente). |
| `build-setup\generar-setup.bat` | Genera `setup.exe` (doble clic; necesita Windows y Node.js). |
| `scripts\iniciar.bat` | Inicia el servidor y abre la pantalla (uso local). |
| `scripts\servidor-oculto.vbs` | Arranca el servidor sin ventana (lo usa la tarea de inicio de Windows). |
| `scripts\abrir-asoprofarma.bat` | Abre la ventana para iniciar sesión a mano en Asoprofarma. |
| `.env.example` | Plantilla de configuración. |

## Licencia

A definir por el autor del repositorio.


## Apagar y reiniciar el servidor

El administrador tiene en la pestaña **Usuarios** la tarjeta «Servidor» con los botones **Reiniciar** (cierra el programa y lo vuelve a abrir solo, útil después de actualizar archivos) y **Apagar** (para volver a usarlo hay que abrir `iniciar.bat` o reiniciar la PC).

## Verificar si un login pide captcha o un código por mail

`scripts\verificar-login.bat` (o `node scripts/verificar-login.js`) pregunta la URL del login, el usuario y la clave, abre una ventana y hace **un solo intento** de entrar, como lo haría una persona. Informa si la página tiene captcha, si pidió un **código por mail** y si se pudo entrar. No resuelve ni evade nada: si aparece un captcha o el pedido de código, espera (5 minutos por defecto, `--espera=600` para más) a que lo completes vos en la ventana, y al terminar la deja abierta 60 s más (`--cierre=`).

El navegador de la prueba se guarda en `perfiles/verificacion`. **Repetí la prueba con el mismo perfil**: si la segunda vez no pide el código, el portal recuerda el navegador (el código se pide una sola vez); si lo pide de nuevo, lo pide en cada ingreso. Necesita Chrome o Edge instalado.

## Sesión de Asoprofarma (captcha + código por mail)

Asoprofarma pide captcha y un código por mail en cada ingreso nuevo. Una persona inicia sesión **una vez** y después el programa renueva la sesión solo, por HTTP. Cuando la sesión vence del todo:
- Aparece un **aviso rojo** arriba de todas las pantallas («Asoprofarma: no hay sesión iniciada…»), para que nadie se entere porque una búsqueda no trae nada.
- El **administrador** ve el botón **«Iniciar sesión en Asoprofarma»**: abre la ventana de login **en la PC servidor, en la sesión de quien esté frente a ella** (el servidor instalado corre como servicio de Windows y no tiene pantalla, así que el programa crea la tarea programada «Stock Droguerias - Login asoprofarma» —para el grupo Usuarios— que ejecuta `scripts\abrir-asoprofarma.bat` en esa sesión; si no se puede, la abre directo). Si no estás frente a esa PC, entrá por Escritorio Remoto. Ahí se escribe el usuario, el captcha y el código del mail, y después se toca **«Ya inicié sesión»** para confirmarlo.
- En **Administración → Sesiones de las droguerías con captcha** queda el historial: cuántas sesiones cerraron y cuánto duró cada una (promedio, la más larga y las últimas), para saber cada cuánto hay que repetirlo.
