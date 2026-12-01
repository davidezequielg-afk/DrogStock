// CAPA INTERFACES (web): rutas HTTP. Solo traduce pedidos web a llamadas de la capa de aplicación.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../../config/entorno.js';
import { puedeResolver } from '../../dominio/pedido.js';
import { PERMISOS } from '../../dominio/permisos.js';
import { crearPermisos } from '../../aplicacion/permisos.js';
import { estadoSesiones, verificarSesion, necesitaLoginManual } from '../../aplicacion/sesiones.js';
import { crearHistorialSesiones } from '../../aplicacion/historial-sesiones.js';
import { sitioConfigurado } from '../../dominio/resultado.js';
import { cargarSitios } from '../../aplicacion/catalogo.js';
import { consultarTodos } from '../../aplicacion/consultar-stock.js';
import { crearUsuarios } from '../../aplicacion/usuarios.js';
import { normalizarEan } from '../../dominio/exportacion.js';
import { crearPedidos } from '../../aplicacion/pedidos.js';
import { crearFaltantes } from '../../aplicacion/faltantes.js';
import { crearProductos } from '../../aplicacion/productos.js';
import { crearCatalogoExterno, cargarCatalogoDeDrogueria } from '../../aplicacion/catalogo-externo.js';
import { crearCatalogoDds } from '../../aplicacion/catalogo-dds.js';
import { clasificarStock } from '../../dominio/resultado.js';
import { crearEventos, publicarRevision } from './eventos.js';
import { crearVigilanteDeCodigo } from './actualizacion.js';
import { generarArchivo, FORMATOS, NOMBRES_ARCHIVO } from '../../dominio/exportacion.js';
import { leerArchivo } from '../../dominio/importacion.js';
import { buscarEnTodas } from '../../aplicacion/faltas.js';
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

// Usuario vigente con lo que puede ver (para los avisos en vivo).
export const vigenteConPermisos = (usuarios, permisos, u) => { const x = usuarios.obtener(u); return x && { ...x, todos: permisos.de(x.rol).verTodos }; };

// Se arma con sus dependencias para poder probarlo; servidor.js usa los archivos reales de datos/.
export function crearManejador({
  usuarios = crearUsuarios(coleccionJson('usuarios')),
  pedidos = crearPedidos(coleccionJson('pedidos')),
  faltantes = crearFaltantes(coleccionJson('faltantes')),
  productos = crearProductos(coleccionJson('productos')),
  catalogoExterno = crearCatalogoExterno(coleccionJson('catalogo-externo')),
  cargarCatalogo = () => cargarCatalogoDeDrogueria({ sitios: sitios(), catalogo: catalogoExterno }),
  consultar = consultarTodos,
  permisos = crearPermisos(coleccionJson('permisos')),
  eventos = crearEventos({ vigente: u => vigenteConPermisos(usuarios, permisos, u) }),
  estadoSeguimiento = () => ({ minutos: 0 }),
  vigilante = crearVigilanteDeCodigo(path.join(RAIZ, 'src')),
  catalogoDds = crearCatalogoDds(coleccionJson('catalogo-delsud'), { alCambiar: () => eventos.publicar({ tipo: 'productos' }) }),
  sesiones = crearSesiones(),
  limite = crearLimite(),
  limiteUsuario = crearLimite({ intentos: 20, ventanaMs: 15 * 60_000 }), // contra quien prueba claves desde varias IP
  sitios = () => cargarSitios(true),
  accesoOk = autorizado,
  historialSesiones = crearHistorialSesiones(coleccionJson('historial-sesiones')),
  // Cómo se inicia sesión en una droguería de login manual: abre la ventana en la PC servidor (se puede reemplazar en pruebas).
  abrirLogin = async sitio => { const { abrirVentanaManual } = await import('../../infraestructura/navegador/sesion-manual.js'); return abrirVentanaManual(sitio); },
  verificar = verificarSesion,
  sistema = null, // { apagar(), reiniciar() }: lo arma servidor.js (quien conoce el proceso real)
} = {}) {
  // Falla con un mensaje claro (400) en vez de un error genérico.
  const intentar = async (res, fn) => {
    try { return await fn(); } catch (e) { return json(res, 400, { error: e.message }); }
  };

  // Lo que se encuentra con código de barras (búsquedas, pedidos, importaciones) engrosa la lista propia de productos.
  const idDe = nombre => sitios().find(s => s.nombre === nombre)?.id;
  // La lista de Productos solo tiene lo que la persona agrega a propósito. Lo que se busca, se pide o se importa como pedido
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
  const aprenderDePedido = pedido => {
    try { registrarSiEstan(pedido.items.filter(i => i.ean).map(i => ({ ean: i.ean, nombre: i.nombre, drogueria: idDe(i.drogueria), estado: i.stock }))); } catch (e) { console.error('[productos]', e.message); }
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
      return json(res, 200, sitios().map(s => ({ id: s.id, nombre: s.nombre, configurado: sitioConfigurado(s), archivo: NOMBRES_ARCHIVO[s.id] })));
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
        const filas = await consultar(elegidos, consultas, { indice, estadoIndice });
        const ms = Date.now() - t0;
        aprender(filas);
        return json(res, 200, { filas, ms });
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

    // --- Desde acá (pedidos y usuarios) hace falta haber iniciado sesión ----------------------------------------------------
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

    // --- Pedidos -----------------------------------------------------------------------------------------
    if (req.method === 'GET' && url === '/api/pedidos') return json(res, 200, pedidos.listar({ ...yo, todos: puede.verTodos }));

    if (req.method === 'POST' && url === '/api/pedidos') {
      if (!puede.pedir) return sinPermiso();
      const { items, nota } = await leerBody(req);
      return intentar(res, () => {
        const pedido = pedidos.crear({ usuario: yo.usuario, items, nota }, sitios().map(s => s.nombre));
        const enFalta = faltantes.registrar(pedido); // lo que se pidió sin stock queda en seguimiento
        aprenderDePedido(pedido);
        eventos.publicar({ tipo: 'pedidos', aviso: `Nuevo pedido #${pedido.id} de ${pedido.usuario}` });
        if (enFalta.length) eventos.publicar({ tipo: 'faltantes' });
        return json(res, 201, pedido);
      });
    }

    // --- Exportar (solo encargado y admin): archivo de pedido en el formato de cada droguería --------------
    if (req.method === 'GET' && url === '/api/exportar') {
      if (!puede.exportar) return sinPermiso();
      const q = new URL(req.url, 'http://x').searchParams;
      const sitio = sitios().find(s => s.id === q.get('drogueria'));
      if (!sitio || !FORMATOS[sitio.id]) return json(res, 400, { error: 'Esa droguería no tiene formato de exportación.' });
      const soloConStock = q.get('soloStock') === '1';
      const { texto, lineas, omitidos } = generarArchivo(sitio.id, pedidos.itemsParaExportar(sitio.nombre, q.get('pedido'), { soloConStock }));
      if (!lineas) {
        if (soloConStock) return json(res, 404, { error: 'Ningún producto tiene stock confirmado. Tocá «Ver stock ahora» en la droguería antes de exportar solo lo que hay.' });
        return json(res, omitidos.length ? 400 : 404, { error: omitidos.length
          ? `Ningún producto tiene código de barras (${omitidos.length} sin código). Completalo en el pedido y probá de nuevo.`
          : `No hay pedidos pendientes para ${sitio.nombre}.` });
      }
      const nombreArchivo = NOMBRES_ARCHIVO[sitio.id];
      res.writeHead(200, {
        // Sin extensión (Suizo) se manda como binario: así el navegador no le agrega ".txt".
        'Content-Type': nombreArchivo.includes('.') ? 'text/plain; charset=us-ascii' : 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${nombreArchivo}"`,
        'X-Lineas': String(lineas), 'X-Omitidos': encodeURIComponent(JSON.stringify(omitidos)),
      });
      return res.end(Buffer.from(texto, 'latin1'));
    }

    // --- Importar (solo encargado y admin): un archivo de pedido con el formato de la droguería --------------
    // Sin `confirmar` solo muestra qué se va a cargar; con `confirmar` crea el pedido a nombre de quien importa.
    if (req.method === 'POST' && url === '/api/importar') {
      if (!puede.exportar) return sinPermiso();
      const { drogueria, archivo, nombre, confirmar, modo } = await leerBody(req);
      return intentar(res, () => {
        const sitio = sitios().find(s => s.id === drogueria);
        if (!sitio || !FORMATOS[sitio.id]) throw new Error('Elegí una droguería con formato de archivo de pedido.');
        if (typeof archivo !== 'string' || !archivo) throw new Error('No llegó el contenido del archivo (está vacío o es demasiado grande). Elegí otro archivo.');
        const { items, errores, lineas } = leerArchivo(sitio.id, Buffer.from(archivo, 'base64'));
        const resumen = { lineas, total: items.length, totalErrores: errores.length, errores: errores.slice(0, 10), muestra: items.slice(0, 10) };
        if (modo === 'lista') { // solo se agregan a la lista propia de productos, sin crear ningún pedido
          const { nuevos } = productos.registrar(items.map(i => ({ ean: i.ean, nombre: i.nombre })));
          eventos.publicar({ tipo: 'productos' });
          return json(res, 200, { ...resumen, agregados: nuevos });
        }
        if (!confirmar) return json(res, 200, resumen);
        const pedido = pedidos.crear({
          usuario: yo.usuario, nota: `Importado del archivo ${String(nombre ?? '').slice(0, 80)}`.trim(),
          items: items.map(i => ({ ...i, drogueria: sitio.nombre })),
        }, sitios().map(s => s.nombre));
        eventos.publicar({ tipo: 'pedidos', aviso: `Nuevo pedido #${pedido.id} importado por ${pedido.usuario}` });
        return json(res, 201, { ...resumen, pedido });
      });
    }

    // --- Lista propia de productos (encargado y admin) ----------------------------------------------------------
    if (req.method === 'GET' && url === '/api/productos') {
      if (!puede.productos) return sinPermiso();
      return json(res, 200, productos.listar());
    }
    if (req.method === 'POST' && url === '/api/productos') {
      if (!puede.productos) return sinPermiso();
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
      if (!puede.productos) return sinPermiso();
      return json(res, 200, catalogoDds.estado());
    }
    if (req.method === 'POST' && url === '/api/productos/catalogo-delsud') {
      if (!puede.productos) return sinPermiso();
      const { accion, hasta, desdeCero } = await leerBody(req);
      return intentar(res, () => {
        if (accion === 'detener') return json(res, 200, catalogoDds.detener());
        if (accion !== 'iniciar') throw new Error('Acción inválida.');
        return json(res, 200, catalogoDds.iniciar({ sitios: sitios(), hasta, desdeCero: Boolean(desdeCero) }));
      });
    }
    // Importa un catálogo de Del Sud (el JSON que se baja con «Descargar JSON», u otro con { productos: [{codigo, nombre, estado}] }).
    if (req.method === 'POST' && url === '/api/productos/catalogo-delsud/importar') {
      if (!puede.productos) return sinPermiso();
      const cuerpo = await leerBody(req, 40e6);
      return intentar(res, () => json(res, 200, catalogoDds.importar(cuerpo)));
    }
    if (req.method === 'GET' && url === '/api/productos/catalogo-delsud/descargar') {
      if (!puede.productos) return sinPermiso();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="catalogo-delsud.json"' });
      return res.end(JSON.stringify(catalogoDds.exportar(), null, 1));
    }

    // Catálogo de consulta (Asoprofarma): resumen y carga.
    if (req.method === 'GET' && url === '/api/productos/catalogo') {
      if (!puede.productos) return sinPermiso();
      return json(res, 200, catalogoExterno.resumen());
    }
    if (req.method === 'POST' && url === '/api/productos/catalogo') {
      if (!puede.productos) return sinPermiso();
      return intentar(res, async () => { const r = await cargarCatalogo(); eventos.publicar({ tipo: 'productos' }); return json(res, 200, r); });
    }
    // Actualiza, por código de barras, el estado de los productos de la lista en cada droguería.
    if (req.method === 'POST' && url === '/api/productos/actualizar') {
      if (!puede.productos) return sinPermiso();
      const { eans } = await leerBody(req);
      return intentar(res, async () => {
        const exportables = sitios().filter(s => FORMATOS[s.id]);
        const r = await productos.actualizar({ eans: Array.isArray(eans) && eans.length ? eans : null, sitios: exportables, consultar });
        eventos.publicar({ tipo: 'productos' });
        return json(res, 200, r);
      });
    }
    const quitarProducto = url.match(/^\/api\/productos\/(\d+)\/quitar$/);
    if (req.method === 'POST' && quitarProducto) {
      if (!puede.productos) return sinPermiso();
      return intentar(res, () => { productos.quitar(quitarProducto[1]); eventos.publicar({ tipo: 'productos' }); return json(res, 200, {}); });
    }

    // Una lista (formato Suizo) se busca en TODAS las droguerías: para cada producto, dónde aparece y con qué estado.
    // No crea nada; después se agregan al pedido los que se quieran (POST /api/pedidos).
    if (req.method === 'POST' && url === '/api/importar/buscar') {
      if (!puede.exportar) return sinPermiso();
      const { archivo } = await leerBody(req);
      return intentar(res, async () => {
        if (typeof archivo !== 'string' || !archivo) throw new Error('No llegó el contenido del archivo (está vacío o es demasiado grande). Elegí otro archivo.');
        const { items, errores, lineas } = leerArchivo('suizo', Buffer.from(archivo, 'base64'));
        const exportables = sitios().filter(s => FORMATOS[s.id]);
        const encontrados = await buscarEnTodas(items, exportables, consultar);
        registrarSiEstan(encontrados.flatMap(p => [{ ean: p.ean, nombre: p.nombre }, ...p.droguerias.filter(d => d.encontrado).map(d => ({ ean: p.ean, nombre: p.nombre, drogueria: d.id, estado: d.estado, nombrePortal: d.nombrePortal }))]));
        eventos.publicar({ tipo: 'productos' });
        return json(res, 200, { lineas, totalErrores: errores.length, errores: errores.slice(0, 10), droguerias: exportables.map(s => ({ id: s.id, nombre: s.nombre })), productos: encontrados });
      });
    }

    // Consulta AHORA el stock de los productos de una droguería de un pedido (por código de barras) y lo deja en el pedido.
    const stockPedido = url.match(/^\/api\/pedidos\/(\d+)\/stock$/);
    if (req.method === 'POST' && stockPedido) {
      if (!puede.exportar) return sinPermiso();
      const { drogueria } = await leerBody(req);
      return intentar(res, async () => {
        const sitio = sitios().find(s => s.nombre === drogueria);
        const pedido = pedidos.obtener(stockPedido[1]);
        if (!sitio || !pedido) throw new Error('El pedido o la droguería no existen.');
        const items = pedido.items.filter(i => i.drogueria === drogueria);
        const conCodigo = items.filter(i => i.ean);
        const porEan = {};
        const unicos = [...new Map(conCodigo.map(i => [i.ean, i])).values()];
        for (let k = 0; k < unicos.length; k += 100) {                            // en tandas: cada consulta admite hasta 150 productos
          const r = await buscarEnTodas(unicos.slice(k, k + 100).map(i => ({ ean: i.ean, nombre: i.nombre, cantidad: 1 })), [sitio], consultar);
          for (const x of r) { const d = x.droguerias[0]; porEan[x.ean] = { estado: d.encontrado ? d.estado : (d.error ? 'Sin datos' : 'No aparece'), ...(d.error && { error: d.estado }) }; }
        }
        const actualizado = pedidos.guardarStock(stockPedido[1], drogueria, porEan);
        try { registrarSiEstan(conCodigo.map(i => ({ ean: i.ean, nombre: i.nombre, drogueria: sitio.id, estado: porEan[i.ean]?.estado })).filter(x => x.estado && !['Sin datos', 'No aparece'].includes(x.estado))); } catch (e) { console.error('[productos]', e.message); }
        eventos.publicar({ tipo: 'pedidos' });
        const estados = Object.values(porEan);
        return json(res, 200, { pedido: actualizado, revisados: estados.length, conStock: estados.filter(e => ['ok', 'low'].includes(clasificarStock(e.estado))).length, sinCodigo: items.length - conCodigo.length, errores: [...new Set(estados.filter(e => e.error).map(e => e.error))] });
      });
    }

    const ean = url.match(/^\/api\/pedidos\/(\d+)\/ean$/);
    if (req.method === 'POST' && ean) {
      if (!puede.exportar) return sinPermiso();
      const { drogueria, nombre, ean: codigo } = await leerBody(req);
      return intentar(res, () => { const r = pedidos.actualizarEan(ean[1], drogueria, nombre, codigo); eventos.publicar({ tipo: 'pedidos' }); return json(res, 200, r); });
    }

    // --- Seguimiento de productos en falta ----------------------------------------------------------------
    // En vivo: la pantalla abre esta conexión y el servidor le avisa cuando cambia algo (ver eventos.js).
    if (req.method === 'GET' && url === '/api/eventos') return eventos.suscribir(res, yo.usuario);
    if (req.method === 'GET' && url === '/api/seguimiento') return json(res, 200, estadoSeguimiento());

    if (req.method === 'GET' && url === '/api/faltantes') return json(res, 200, faltantes.listar({ ...yo, todos: puede.verTodos || puede.faltantes || puede.verFaltantes }));

    const marcarFalta = url.match(/^\/api\/pedidos\/(\d+)\/falta$/);
    if (req.method === 'POST' && marcarFalta) {
      if (!puede.faltantes) return sinPermiso();
      const { drogueria, nombre, ean } = await leerBody(req);
      return intentar(res, () => { const f = faltantes.marcar(pedidos.obtener(marcarFalta[1]), drogueria, nombre, ean); eventos.publicar({ tipo: 'faltantes' }); return json(res, 201, f); });
    }

    if (req.method === 'POST' && url === '/api/faltantes/revisar') {
      if (!puede.faltantes) return sinPermiso();
      const { id, vivo } = await leerBody(req);
      return intentar(res, async () => {
        // `vivo`: la pantalla lo pide cada pocos segundos; si ya se revisó hace menos de 15 s se reutiliza esa revisión.
        const r = await faltantes.revisar({ ids: id ? [Number(id)] : null, sitios: sitios(), consultar, por: yo.usuario, fresco: vivo ? 15_000 : 0 });
        publicarRevision(eventos, r);
        return json(res, 200, r);
      });
    }

    const eanFaltante = url.match(/^\/api\/faltantes\/(\d+)\/ean$/);
    if (req.method === 'POST' && eanFaltante) {
      if (!puede.faltantes) return sinPermiso();
      const { ean: codigo } = await leerBody(req);
      return intentar(res, () => { const f = faltantes.ean(eanFaltante[1], codigo); eventos.publicar({ tipo: 'faltantes' }); return json(res, 200, f); });
    }

    const seguimiento = url.match(/^\/api\/faltantes\/(\d+)\/(nota|estado)$/);
    if (req.method === 'POST' && seguimiento) {
      if (!puede.faltantes) return sinPermiso();
      const { texto, estado } = await leerBody(req);
      return intentar(res, () => {
        const r = seguimiento[2] === 'nota' ? faltantes.nota(seguimiento[1], texto, yo.usuario) : faltantes.estado(seguimiento[1], estado, yo.usuario);
        eventos.publicar({ tipo: 'faltantes' });
        return json(res, 200, r);
      });
    }

    // Cancelar un pedido todavía sin trabajar: lo puede hacer quien lo pidió, o quien resuelve pedidos.
    const cancelarPedido = url.match(/^\/api\/pedidos\/(\d+)\/cancelar$/);
    if (req.method === 'POST' && cancelarPedido) {
      const p = pedidos.obtener(cancelarPedido[1]);
      if (p && p.usuario !== yo.usuario && !puede.resolver) return sinPermiso();
      return intentar(res, () => { const r = pedidos.cancelar(cancelarPedido[1], { por: yo.usuario }); eventos.publicar({ tipo: 'pedidos', aviso: `${yo.usuario} canceló el pedido #${r.id}` }); return json(res, 200, r); });
    }

    // Solo el admin elimina pedidos.
    const eliminarPedido = url.match(/^\/api\/pedidos\/(\d+)\/eliminar$/);
    if (req.method === 'POST' && eliminarPedido) {
      if (!esAdmin) return soloAdmin();
      return intentar(res, () => { const r = pedidos.eliminar(eliminarPedido[1]); console.log(`[pedidos] ${yo.usuario} eliminó el pedido #${r.id} de ${r.usuario}`); eventos.publicar({ tipo: 'pedidos' }); return json(res, 200, { ok: true }); });
    }

    // Solo el encargado o el admin marca un pedido como enviado o rechazado.
    const resolver = url.match(/^\/api\/pedidos\/(\d+)\/resolver$/);
    if (req.method === 'POST' && resolver) {
      if (!puede.resolver) return sinPermiso();
      const { drogueria, estado, detalle } = await leerBody(req);
      return intentar(res, () => { const r = pedidos.resolver(resolver[1], drogueria, estado, { por: yo.usuario, detalle }); eventos.publicar({ tipo: 'pedidos' }); return json(res, 200, r); });
    }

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
          return json(res, 200, { yaAbierta: Boolean(r?.yaAbierta) });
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
            pedidos.renombrarUsuario(actual, final); // el historial de pedidos conserva quién los hizo
            faltantes.renombrarUsuario(actual, final);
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
