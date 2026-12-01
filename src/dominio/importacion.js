// CAPA DOMINIO: lectura de los archivos de pedido de cada droguería (la lista de faltas se lee en el formato de Suizo).
// Mismos formatos de ancho fijo:
//   Del Sud y Asoprofarma:  EAN (13) + cantidad (3, a la derecha) + nombre (30)
//   Suizo:                  EAN (13) + nombre (30) + cantidad (3)
// Es tolerante con lo que no cambia el significado (espacios al final, saltos CRLF/LF, líneas en blanco) y estricto
// con lo que sí: una línea sin código de barras o sin cantidad válida no se importa y se informa con su número.
import { normalizarEan } from './codigo-barras.js';

// Tabla de la página de códigos DOS cp850 (bytes 0x80-0xFF): la usan los archivos de Suizo y Del Sud.
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';
const WIN1252 = new TextDecoder('windows-1252');

// Los archivos de ejemplo no usan todos la misma codificación (Suizo y Del Sud, DOS cp850; Asoprofarma mezcla cp850
// y Windows en una misma línea de la "ñ"), así que se decodifica byte a byte: cada byte es un carácter, y se
// conservan las columnas. Un archivo UTF-8 válido también se acepta.
export function decodificar(bytes, formato) {
  const b = Buffer.from(bytes);
  const sinBom = b.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? b.subarray(3) : b;
  if (sinBom.some(x => x > 127)) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(sinBom); } catch { /* no es UTF-8: se sigue */ }
  }
  let out = '';
  for (const x of sinBom) {
    if (x < 0x80) out += String.fromCharCode(x);
    else if (formato === 'asoprofarma' && !(x >= 0xa0 && x <= 0xa5)) out += WIN1252.decode(Uint8Array.of(x)); // 0xA0-0xA5 = á í ó ú ñ Ñ en cp850
    else out += CP850[x - 0x80];
  }
  return out.replace(/ /g, ' ');
}

const COLUMNAS = {
  delsud:      l => ({ ean: l.slice(0, 13), cant: l.slice(13, 16), nombre: l.slice(16) }),
  asoprofarma: l => ({ ean: l.slice(0, 13), cant: l.slice(13, 16), nombre: l.slice(16) }),
  suizo:       l => ({ ean: l.slice(0, 13), cant: l.slice(43, 46), nombre: l.slice(13, 43) }),
};

// A qué droguería pertenece un archivo, por su nombre: «pedsec» (y «faltas…») es de Suizo, «DDS.txt» de Del Sud y «pedido.txt» de
// Asoprofarma. Devuelve el id de la droguería o null si el nombre no lo dice.
export function drogueriaDeArchivo(nombre) {
  const base = String(nombre ?? '').toLowerCase().replace(/\.[^.]*$/, '').trim();
  if (/pedsec|suizo|^falta/.test(base)) return 'suizo';
  if (/^dds|delsud|del sud/.test(base)) return 'delsud';
  if (/^pedido|asopro/.test(base)) return 'asoprofarma';
  return null;
}

export function leerArchivo(formato, bytes) {
  const leer = COLUMNAS[formato];
  if (!leer) throw new Error('Esa droguería no tiene formato de archivo de pedido.');
  if (Buffer.from(bytes).subarray(0, 4).toString('latin1') === '%PDF') {
    throw new Error('Ese archivo es un PDF de verdad, no un archivo de texto. Guardalo como texto (.txt) con el formato de la droguería.');
  }
  const texto = decodificar(bytes, formato);
  const items = [];
  const errores = [];
  let lineas = 0;
  texto.split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return;
    lineas++;
    const { ean, cant, nombre } = leer(linea);
    const codigo = /^\d{13}$/.test(ean) ? normalizarEan(ean) : null;
    const cantidad = /^\s*\d{1,3}\s*$/.test(cant) ? Number(cant) : NaN;
    if (!codigo) return errores.push({ linea: i + 1, motivo: 'no empieza con un código de barras de 13 dígitos' });
    if (!Number.isInteger(cantidad) || cantidad < 1) return errores.push({ linea: i + 1, motivo: 'la cantidad no es un número válido' });
    items.push({ ean: codigo, cantidad, nombre: nombre.trim() || codigo });
  });
  // Si casi nada se pudo leer, casi seguro se eligió la droguería equivocada: se avisa en vez de importar basura.
  if (lineas && items.length / lineas < 0.5) {
    throw new Error(`El archivo no tiene el formato de esta droguería (solo ${items.length} de ${lineas} líneas se pudieron leer). Revisá que hayas elegido la droguería correcta.`);
  }
  if (!lineas) throw new Error('El archivo está vacío.');
  return { items, errores, lineas };
}
