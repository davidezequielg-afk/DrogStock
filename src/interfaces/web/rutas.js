// CAPA INTERFACES (web): rutas HTTP. Solo traduce solicitudes web a llamadas de la capa de aplicación.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RAIZ } from '../../config/entorno.js';
import { PERMISOS } from '../../dominio/permisos.js';
import { crearPermisos } from '../../aplicacion/permisos.js';
import { estadoSesiones, verificarSesion, necesitaLoginManual } from '../../aplicacion/sesiones.js';
import { crearHistorialSesiones } from '../../aplicacion/historial-sesiones.js';
import { sitioConfigurado } from '../../dominio/resultado.js';
import { cargarSitios } from '../../aplicacion/catalogo.js';
import { consultarTodos, verificarFilas } from '../../aplicacion/consultar-stock.js';
import { crearUsuarios } from '../../aplicacion/usuarios.js';
import { normalizarEan } from '../../dominio/codigo-barras.js';
import { crearProductos } from '../../aplicacion/productos.js';
import { crearListaFaltas } from '../../aplicacion/lista-faltas.js';
import { crearCatalogoExterno, cargarCatalogoDeDrogueria } from '../../aplicacion/catalogo-externo.js';
import { crearCatalogoDds } from '../../aplicacion/catalogo-dds.js';
import { crearEventos } from './eventos.js';
import { crearVigilanteDeCodigo } from './actualizacion.js';
import { leerArchivo, drogueriaDeArchivo } from '../../dominio/importacion.js';
import { buscarEnTodasPorTandas } from '../../aplicacion/faltas.js';
import { coleccionJson } from '../../infraestructura/almacen/coleccion.js';
import { autorizado, crearSesiones, crearLimite, tokenDe, cookieSesion, cookieBorrada, mismoOrigen } from './auth.js';

const PUBLIC = path.join(RAIZ, 'public');
const pagina = nombre => fs.readFileSync(path.join(PUBLIC, nombre));
const ESTATICOS = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const json = (res, codigo, obj, cabeceras = {}) => {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', ...cabeceras });
  res.end(JSON.stringify(obj));
};

const leerBody = (req, max = 1e6) => new Promise(resolve => {
  let d = '';
  req.on('data', c => { d += c; if (d.length > max) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
});


// Se arma con sus dependencias para poder probarlo; servidor.js usa los archivos reales de datos/.
export function crearManejador({
  usuarios = crearUsuarios(coleccionJson('usuarios')),
  productos = crearProductos(coleccionJson('productos')),
  listaFaltas = crearListaFaltas(coleccionJson('lista-faltas')),
  catalogoExterno = crearCatalogoExterno(coleccionJson('catalogo-externo')),
  cargarCatalogo = () => cargarCatalogoDeDrogueria({ sitios: sitios(), catalogo: catalogoExterno }),
  consultar = consultarTodos,
  verificarProductos = verificarFilas,
  permisos = crearPermisos(coleccionJson('permisos')),
  eventos = crearEventos({ vigente: u => usuarios.obtener(u) }),
  vigilante = crearVigilanteDeCodigo(path.join(RAIZ, 'src')),
  catalogoDds = crearCatalogoDds(coleccionJson('catalogo-delsud'), { alCambiar: () => eventos.publicar({ tipo: 'productos' }) }),
  sesiones = crearSesiones(),
  limite = crearLimite(),
  limiteUsuario = crearLimite({ intentos: 20, ventanaMs: 15 * 60_000 }), // contra quien prueba claves desde varias IP
  sitios = () => cargarSitios(true),
  accesoOk = autorizado,
  historialSesiones = crearHistorialSesiones(coleccionJson('historial-sesiones')),
  // Cómo se inicia sesión en una droguería de login manual: abre la ventana en la PC servidor (se puede reemplazar en pruebas).
  abrirLogin = async sitio => {
    const manual = await import('../../infraestructura/navegador/sesion-manual.js');
    if (await manual.ventanaAbierta(sitio)) return { yaAbierta: true, abierta: true };
    // Servicio de Windows (sin pantalla): se abre en la sesión de la persona que está frente a la PC; si no se puede, directo.
    const interactiva = await import('../../infraestructura/navegador/sesion-interactiva.js');
    return (await interactiva.abrirEnSesionDelUsuario(sitio)) ?? { ...(await manual.abrirVentanaManual(sitio)), abierta: await manual.esperarVentana(sitio, 8000) };
  },
  verificar = verificarSesion,
  sistema = null, // { apagar(), reiniciar() }: lo arma servidor.js (quien conoce el proceso real)
} = {}) {
  // Falla con un mensaje claro (400) en vez de un error genérico.
  const intentar = async (res, fn) => {
    try { return await fn(); } catch (e) { return json(res, 400, { error: e.message }); }
  };

  // Lo que se encuentra con código de barras (búsquedas y listas de faltas) engrosa la lista propia de productos.
  const idDe = nombre => sitios().find(s => s.nombre === nombre)?.id;
  // La lista de Productos solo tiene lo que la persona agrega a propósito. Lo que se busca o se mira en la lista de faltas
  // no la engrosa: solo se actualiza el estado de lo que ya está en la lista.
  const registrarSiEstan = items => {
    const estan = new Set(productos.listar().map(p => p.ean));
    return productos.registrar(items.filter(i => estan.has(normalizarEan(i.ean))));
  };
  const aprender = filas => {
    try {
      const { nuevos, cambios } = registrarSiEstan(filas.filter(f => f.ean && f.nombre !== '-').map(f => ({ ean: f.ean, nombre: f.nombre, drogueria: idDe(f.drogueria), estado: f.stock })));
      if (cambios) eventos.publicar({ tipo: 'productos' });
      return nuevos;
    } catch (e) { console.error('[productos]', e.message); return 0; }
  };

  return async function manejar(req, res) {
    const url = req.url.split('?')[0];
    const esApi = url.startsWith('/api/');

    // Clave compartida opcional (ACCESO_CLAVE): si está definida, protege toda la pantalla.
    if (!accesoOk(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Stock Droguerias", charset="UTF-8"' });
      return res.end('Acceso restringido');
    }

    if (req.method === 'POST' && !mismoOrigen(req)) return json(res, 403, { error: 'Origen no permitido.' });

    // --- Públicas ---------------------------------------------------------------------------------------
    // Estilos y scripts de la pantalla (public/css y public/js): son código, no llevan datos. Solo se aceptan nombres
    // simples (sin carpetas ni "..") con extensión .css o .js.
    if (req.method === 'GET' && /^\/(css|js)\/[\w.-]+$/.test(url) && !url.includes('..')) {
      const tipo = ESTATICOS[path.extname(url)];
      const archivo = path.join(PUBLIC, url);
      if (!tipo || !fs.existsSync(archivo)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(archivo));
    }

    if (req.method === 'GET' && url === '/login') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(pagina('login.html'));
    }

    if (req.method === 'POST' && url === '/api/login') {
      const { usuario, clave } = await leerBody(req);
      const k = `${req.socket.remoteAddress}|${String(usuario).toLowerCase()}`;
      const ku = String(usuario).toLowerCase();
      if (limite.bloqueado(k) || limiteUsuario.bloqueado(ku)) return json(res, 429, { error: 'Demasiados intentos. Esperá un minuto.' });
      const u = await usuarios.verificar(usuario, clave);
      if (!u) { limite.fallo(k); limiteUsuario.fallo(ku); return json(res, 401, { error: 'Usuario o clave incorrectos.' }); }
      limite.ok(k); limiteUsuario.ok(ku);
      return json(res, 200, u, { 'Set-Cookie': cookieSesion(sesiones.crear(u.usuario)) });
    }

    // Ver el stock NO requiere usuario: lo puede consultar cualquiera que llegue a la pantalla.
    if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(pagina('index.html'));
    }

    if (req.method === 'GET' && url === '/api/sitios') {
      // Nunca se envían credenciales al navegador: solo si cada droguería está configurada.
      return json(res, 200, sitios().map(s => ({ id: s.id, nombre: s.nombre, configurado: sitioConfigurado(s) })));
    }

    if (req.method === 'POST' && url === '/api/stock') {
      const { productos: pedidas = [], sitios: ids = [] } = await leerBody(req); // (no llamarla `productos`: es el servicio de la lista propia)
      const consultas = pedidas.map(p => String(p).trim()).filter(Boolean).slice(0, 50);
      const elegidos = sitios().filter(s => ids.includes(s.id));
      if (!consultas.length || !elegidos.length) return json(res, 400, { error: 'Indicá al menos un producto y una droguería.' });
      try {
        // Para las droguerías que solo buscan por código: los nombres se traducen a códigos con la lista propia y, después,
        // con el catálogo completo cargado (sirve para que cualquiera pueda buscar por nombre).
        const indice = q => {
          const propios = catalogoDds.buscarCodigos(q, 30);          // catálogo de Del Sud: es lo más preciso y rápido
          return propios.length ? propios : [...new Set([...productos.buscarEans(q), ...catalogoExterno.buscarEans(q)])].slice(0, 20);
        };
        const estadoIndice = () => ({ catalogo: catalogoExterno.resumen().total + catalogoDds.estado().productos, lista: productos.listar().length });
        const t0 = Date.now();
        // Rápido: se devuelve apenas responden las droguerías. La confirmación por código de barras se pide aparte
        // (/api/stock/verificar) para que la pantalla muestre los resultados sin esperarla.
        const filas = await consultar(elegidos, consultas, { indice, estadoIndice, verificar: false });
        const ms = Date.now() - t0;
        aprender(filas);
        return json(res, 200, { filas, ms });
      } catch (e) {
        console.error(e);
        return json(res, 500, { error: e.message.split('\n')[0] });
      }
    }

    // Segundo paso de la búsqueda por nombre: con los productos ya mostrados, confirma por código de barras en las droguerías
    // que no los trajeron y devuelve la lista completa (la pantalla la vuelve a dibujar). Si falla, queda lo que ya se ve.
    if (req.method === 'POST' && url === '/api/stock/verificar') {
      const { productos: pedidas = [], sitios: ids = [], filas: actuales = [], eans: pedidos = null } = await leerBody(req);
      const consultas = pedidas.map(p => String(p).trim()).filter(Boolean).slice(0, 50);
      const elegidos = sitios().filter(s => ids.includes(s.id));
      if (!consultas.length || !elegidos.length || !Array.isArray(actuales)) return json(res, 400, { error: 'Faltan datos para verificar.' });
      const filasValidas = actuales.slice(0, 3000).filter(f => f && typeof f === 'object' && typeof f.consulta === 'string' && typeof f.drogueria === 'string' && typeof f.nombre === 'string');
      try {
        const t0 = Date.now();
        const soloEans = Array.isArray(pedidos) ? pedidos.slice(0, 200).map(String) : null;   // (opcional) solo los códigos de la página que se está mirando
        const filas = await verificarProductos(elegidos, filasValidas, consultas, soloEans);
        aprender(filas);
        return json(res, 200, { filas, ms: Date.now() - t0 });
      } catch (e) {
        console.error(e);
        return json(res, 500, { error: e.message.split('\n')[0] });
      }
    }

    // Qué droguerías de login manual tienen la sesión iniciada. Es público: sin esto, una droguería sin sesión simplemente no aparece.
    if (req.method === 'GET' && url === '/api/sesiones') return json(res, 200, estadoSesiones(sitios()));

    if (req.method === 'GET' && url === '/api/yo') {
      const n = sesiones.usuarioDe(tokenDe(req));
      const u = n && usuarios.obtener(n);
      // Al administrador se le avisa si el programa se actualizó pero el servidor sigue con el código anterior.
      return json(res, 200, u ? { ...u, permisos: permisos.de(u.rol), ...(u.rol === 'admin' && vigilante.hayCambios() && { reiniciar: true }) } : { usuario: null });
    }

    // --- Desde acá hace falta haber iniciado sesión ----------------------------------------------------
    const token = tokenDe(req);
    // Se vuelve a consultar al usuario cada vez: si lo desactivaron o le cambiaron el rol, rige al instante.
    const yo = (n => n && usuarios.obtener(n))(sesiones.usuarioDe(token));
    if (!yo) {
      if (esApi) return json(res, 401, { error: 'Iniciá sesión.' });
      res.writeHead(302, { Location: '/login', 'Set-Cookie': cookieBorrada });
      return res.end();
    }
    const prohibido = msg => { json(res, 403, { error: msg }); return false; };
    const soloAdmin = () => prohibido('Solo para administradores.');
    const sinPermiso = () => prohibido('Tu rol no tiene permiso para esto. Lo define el administrador.');
    const esAdmin = yo.rol === 'admin';
    const puede = permisos.de(yo.rol);

    if (req.method === 'POST' && url === '/api/logout') {
      sesiones.cerrar(token);
      return json(res, 200, {}, { 'Set-Cookie': cookieBorrada });
    }

    // --- Lista propia de productos y catálogos (solo admin) ----------------------------------------------------------
    if (req.method === 'GET' && url === '/api/productos') {
      if (!esAdmin) return soloAdmin();
      return json(res, 200, productos.listar());
    }
    if (req.method === 'POST' && url === '/api/productos') {
      if (!esAdmin) return soloAdmin();
      const { items } = await leerBody(req);
      return intentar(res, () => {
        if (!Array.isArray(items) || !items.length) throw new Error('Indicá al menos un producto con código de barras y nombre.');
        const r = productos.registrar(items.slice(0, 2000).map(i => ({ ean: i?.ean, nombre: i?.nombre })));
        if (!r.cambios) throw new Error('Nada para agregar: revisá que cada producto tenga un código de barras de 8 a 13 dígitos y un nombre.');
        eventos.publicar({ tipo: 'productos' });
        return json(res, 201, r);
      });
    }
    // Catálogo de Del Sud descargado con la API oficial (recorriendo códigos de material): estado, inicio/pausa y archivo JSON.
    if (req.method === 'GET' && url === '/api/productos/catalogo-delsud') {
      if (!esAdmin) return soloAdmin();
      return json(res, 200, catalogoDds.estado());
    }
    if (req.method === 'POST' && url === '/api/productos/catalogo-delsud') {
      if (!esAdmin) return soloAdmin();
      const { accion, hasta, desdeCero } = await leerBody(req);
      return intentar(res, () => {
        if (accion === 'detener') return json(res, 200, catalogoDds.detener());
        if (accion !== 'iniciar') throw new Error('Acción inválida.');
        return json(res, 200, catalogoDds.iniciar({ sitios: sitios(), hasta, desdeCero: Boolean(desdeCero) }));
      });
    }
    // Importa un catálogo de Del Sud (el JSON que se baja con «Descargar JSON», u otro con { productos: [{codigo, nombre, estado}] }).
    if (req.method === 'POST' && url === '/api/productos/catalogo-delsud/importar') {
      if (!esAdmin) return soloAdmin();
      const cuerpo = await leerBody(req, 40e6);
      return intentar(res, () => json(res, 200, catalogoDds.importar(cuerpo)));
    }
    if (req.method === 'GET' && url === '/api/productos/catalogo-delsud/descargar') {
      if (!esAdmin) return soloAdmin();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="catalogo-delsud.json"' });
      return res.end(JSON.stringify(catalogoDds.exportar(), null, 1));
    }

    // Catálogo de consulta (Asoprofarma): resumen y carga.
    if (req.method === 'GET' && url === '/api/productos/catalogo') {
      if (!esAdmin) return soloAdmin();
      return json(res, 200, catalogoExterno.resumen());
    }
    if (req.method === 'POST' && url === '/api/productos/catalogo') {
      if (!esAdmin) return soloAdmin();
      return intentar(res, async () => { const r = await cargarCatalogo(); eventos.publicar({ tipo: 'productos' }); return json(res, 200, r); });
    }
    // Actualiza, por código de barras, el estado de los productos de la lista en cada droguería.
    if (req.method === 'POST' && url === '/api/productos/actualizar') {
      if (!esAdmin) return soloAdmin();
      const { eans } = await leerBody(req);
      return intentar(res, async () => {
        const todas = sitios();
        const r = await productos.actualizar({ eans: Array.isArray(eans) && eans.length ? eans : null, sitios: todas, consultar });
        eventos.publicar({ tipo: 'productos' });
        return json(res, 200, r);
      });
    }
    const quitarProducto = url.match(/^\/api\/productos\/(\d+)\/quitar$/);
    if (req.method === 'POST' && quitarProducto) {
      if (!esAdmin) return soloAdmin();
      return intentar(res, () => { productos.quitar(quitarProducto[1]); eventos.publicar({ tipo: 'productos' }); return json(res, 200, {}); });
    }

    // --- Lista de faltas (quien tenga el permiso) -----------------------------------------------------------------
    // Cada archivo pertenece a una droguería (por su nombre: pedsec = Suizo, DDS.txt = Del Sud, pedido.txt = Asoprofarma, o la que se
    // elija). Se consulta cada producto en TODAS las droguerías; si tiene stock en la del archivo no está en falta y no entra. Los que
    // faltan en esa se guardan, con o sin stock en otra droguería. Un producto que ya está (de cualquier droguería) se omite. No crea pedidos.
    if (url.startsWith('/api/faltas')) {
      if (!puede.faltas) return sinPermiso();
      const vista = () => ({ droguerias: sitios().map(s => ({ id: s.id, nombre: s.nombre })), items: listaFaltas.listar() });
      if (req.method === 'GET' && url === '/api/faltas') return json(res, 200, vista());
      if (req.method === 'POST' && url === '/api/faltas/importar') {
        const { archivo, nombre, drogueria } = await leerBody(req, 3e6);
        return intentar(res, async () => {
          if (typeof archivo !== 'string' || !archivo) throw new Error('No llegó el contenido del archivo (está vacío o es demasiado grande). Elegí otro archivo.');
          const id = drogueria || drogueriaDeArchivo(nombre);
          const origen = sitios().find(s => s.id === id);
          if (!origen) throw new Error(`No sé de qué droguería es el archivo «${String(nombre ?? '').slice(0, 60)}». Elegila en la lista (pedsec = Suizo, DDS.txt = Del Sud, pedido.txt = Asoprofarma).`);
          const { items, errores, lineas } = leerArchivo(origen.id, Buffer.from(archivo, 'base64'));
          const encontrados = await buscarEnTodasPorTandas(items, sitios(), consultar);
          registrarSiEstan(encontrados.flatMap(p => [{ ean: p.ean, nombre: p.nombre }, ...p.droguerias.filter(d => d.encontrado).map(d => ({ ean: p.ean, nombre: p.nombre, drogueria: d.id, estado: d.estado, nombrePortal: d.nombrePortal }))]));
          const r = listaFaltas.agregar(encontrados, { origen: { id: origen.id, nombre: origen.nombre }, por: yo.usuario, archivo: String(nombre ?? '').slice(0, 80) });
          eventos.publicar({ tipo: 'productos' });
          return json(res, 200, { drogueria: { id: origen.id, nombre: origen.nombre }, lineas, enArchivo: items.length, totalErrores: errores.length, errores: errores.slice(0, 10), ...r, ...vista() });
        });
      }
      // Vuelve a consultar TODO lo que está en la lista: lo que ya tiene stock en su droguería de origen sale de la lista.
      if (req.method === 'POST' && url === '/api/faltas/actualizar') {
        return intentar(res, async () => {
          const guardados = listaFaltas.listar();
          const todas = sitios();
          const encontrados = await buscarEnTodasPorTandas(guardados.map(g => ({ ean: g.ean, nombre: g.nombre, cantidad: g.cantidad })), todas, consultar);
          const r = guardados.length ? listaFaltas.actualizar(encontrados) : { resueltos: 0, conStockEnOtra: 0 };
          return json(res, 200, { ...r, ...vista() });
        });
      }
      if (req.method === 'POST' && url === '/api/faltas/quitar') {
        const { ean } = await leerBody(req);
        return intentar(res, () => { listaFaltas.quitar(String(ean ?? '')); return json(res, 200, vista()); });
      }
      if (req.method === 'POST' && url === '/api/faltas/vaciar') { listaFaltas.vaciar(); return json(res, 200, vista()); }
    }

    // En vivo: la pantalla abre esta conexión y el servidor le avisa cuando cambia algo (ver eventos.js).
    if (req.method === 'GET' && url === '/api/eventos') return eventos.suscribir(res, yo.usuario);

    // --- Servidor: apagar / reiniciar (solo admin) ---------------------------------------------------------
    if (req.method === 'POST' && (url === '/api/sistema/apagar' || url === '/api/sistema/reiniciar')) {
      if (!esAdmin) return soloAdmin();
      if (!sistema) return json(res, 400, { error: 'Esta función no está disponible en este modo de arranque.' });
      const apagar = url.endsWith('/apagar');
      console.log(`[sistema] ${apagar ? 'Apagado' : 'Reinicio'} pedido por ${yo.usuario}`);
      json(res, 200, { ok: true, accion: apagar ? 'apagar' : 'reiniciar' });
      res.on('finish', () => setTimeout(() => (apagar ? sistema.apagar() : sistema.reiniciar()), 300));
      return;
    }

    // --- Sesiones de las droguerías con captcha o código por mail (solo admin) ---
    const sesionDeSitio = url.match(/^\/api\/sesiones\/([a-z0-9_-]+)\/(iniciar|verificar)$/i);
    if (req.method === 'GET' && url === '/api/sesiones/historial') {
      if (!esAdmin) return soloAdmin();
      return json(res, 200, historialSesiones.resumen());
    }
    if (req.method === 'POST' && sesionDeSitio) {
      if (!esAdmin) return soloAdmin();
      const sitio = sitios().find(x => x.id === sesionDeSitio[1] && necesitaLoginManual(x));
      if (!sitio) return json(res, 404, { error: 'Esa droguería no usa inicio de sesión manual.' });
      return intentar(res, async () => {
        if (sesionDeSitio[2] === 'iniciar') {
          if (!sitio.url) throw new Error(`Falta ${sitio.id.toUpperCase()}_URL en el archivo .env.`);
          const r = await abrirLogin(sitio);
          console.log(`[sesiones] ${yo.usuario} abrió el inicio de sesión de ${sitio.nombre}`);
          return json(res, 200, { yaAbierta: Boolean(r?.yaAbierta), abierta: r?.abierta !== false, servidor: os.hostname() });
        }
        return json(res, 200, await verificar(sitio));
      });
    }

    // --- Permisos por rol (solo admin) ---
    if (url === '/api/permisos') {
      if (!esAdmin) return soloAdmin();
      if (req.method === 'GET') return json(res, 200, { permisos: PERMISOS, roles: permisos.todos() });
      if (req.method === 'POST') {
        const { rol, permisos: cambios } = await leerBody(req);
        return intentar(res, () => { const r = permisos.guardar(rol, cambios); console.log(`[permisos] ${yo.usuario} cambió los permisos de ${rol}`); return json(res, 200, r); });
      }
    }

    // --- Usuarios (solo admin) ---------------------------------------------------------------------------
    if (url.startsWith('/api/usuarios')) {
      if (!esAdmin) return soloAdmin();
      if (req.method === 'GET' && url === '/api/usuarios') return json(res, 200, usuarios.listar());
      if (req.method === 'POST' && url === '/api/usuarios') {
        const { usuario, clave, rol } = await leerBody(req);
        return intentar(res, async () => json(res, 201, await usuarios.crear({ usuario, clave, rol })));
      }
      const accion = url.match(/^\/api\/usuarios\/([^/]+)\/(clave|activo|nombre|eliminar)$/);
      if (req.method === 'POST' && accion) {
        const nombre = decodeURIComponent(accion[1]);
        const { clave, activo, nuevo } = await leerBody(req);
        const actual = nombre.toLowerCase();
        return intentar(res, async () => {
          if (accion[2] === 'nombre') {
            const final = usuarios.renombrar(actual, nuevo);
            sesiones.renombrar(actual, final);
            return json(res, 200, { usuario: final });
          }
          if (accion[2] === 'eliminar') {
            if (actual === yo.usuario) throw new Error('No podés eliminar tu propio usuario.');
            usuarios.eliminar(actual);
            sesiones.cerrarDe(actual);
            return json(res, 200, {});
          }
          if (accion[2] === 'clave') await usuarios.cambiarClave(actual, clave);
          else usuarios.setActivo(actual, activo);
          sesiones.cerrarDe(actual); // al cambiar la clave o desactivar, se cierran sus sesiones
          return json(res, 200, {});
        });
      }
    }

    res.writeHead(404);
    res.end();
  };
}
