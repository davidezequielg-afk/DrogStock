// Registro de portales. Para sumar una droguería: crear su archivo en esta carpeta y agregarlo acá.
//
// Contrato de un portal:
//   id         identificador corto; define las variables del .env (<ID>_URL, <ID>_USER, <ID>_PASS)
//   nombre     nombre para mostrar
//   http       { login(sitio) -> sesión, buscar(sesión, consulta) -> [{ nombre, stock }] }  (conexión directa, sin navegador)
//   manual?    true si el login lo hace una persona en una ventana (captcha); las credenciales del .env son opcionales
//   http.catalogoProductos?(sesión) -> [{ ean, nombre }]  catálogo completo del portal (sirve para buscar por nombre en las que solo buscan por código)
//   http.buscarCodigos?(sesión, códigos) -> [{ nombre, stock, ean?, codigo? }]  estado de varios códigos (barras o material) en UNA llamada
//   http.explorarMateriales?(sesión, desde, hasta) -> [{ codigo, nombre, estado }]  productos que existen en un rango de códigos de material
//   soloCodigos? (sitio) -> true si, con esa configuración, solo se puede buscar por código; para búsquedas por nombre la
//              aplicación le pasa los códigos de barras que encontraron las demás droguerías
//   urlInicio? página de la aplicación si está en otro dominio que el login
import { suizo } from './suizo.js';
import { asoprofarma } from './asoprofarma.js';
import { delsud } from './delsud.js';

// El orden es el de la pantalla: Asoprofarma va última porque depende de una sesión manual y suele ser la más lenta.
export const PORTALES = [suizo, delsud, asoprofarma];
