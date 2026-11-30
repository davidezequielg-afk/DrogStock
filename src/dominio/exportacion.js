// CAPA DOMINIO: archivos de pedido que se suben a cada droguería. Son archivos de texto de ancho fijo
// (46 caracteres por línea, saltos CRLF). Los formatos salen de los archivos de ejemplo de cada droguería:
//
//   Del Sud y Asoprofarma:  EAN (13) + cantidad (3, alineada a la derecha) + nombre (30)
//   Suizo:                  EAN (13) + nombre (30) + cantidad (3, con ceros a la izquierda)
//
// Sin dependencias externas: recibe renglones y devuelve texto.

const ANCHO_NOMBRE = 30;

// Solo ASCII: los archivos de ejemplo usan codificaciones DOS/Windows distintas, y una letra con tilde mal
// interpretada ensucia el nombre. El producto se identifica por el código de barras, no por el nombre.
export const aAscii = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, ' ');

const nom30 = s => aAscii(s).trim().slice(0, ANCHO_NOMBRE).padEnd(ANCHO_NOMBRE);

export const FORMATOS = {
  delsud:      { linea: (ean, cant, nom) => `${ean}${String(cant).padStart(3)}${nom30(nom)}`, cierre: '\r\n\r\n' }, // el ejemplo termina con una línea en blanco
  asoprofarma: { linea: (ean, cant, nom) => `${ean}${String(cant).padStart(3)}${nom30(nom)}`, cierre: '\r\n' },
  suizo:       { linea: (ean, cant, nom) => `${ean}${nom30(nom)}${String(cant).padStart(3, '0')}`, cierre: '\r\n' },
};

// Nombre con el que cada portal espera recibir el archivo. El de Suizo no tiene extensión.
export const NOMBRES_ARCHIVO = { delsud: 'DDS.txt', asoprofarma: 'pedido.txt', suizo: 'pedsec' };

// Código de barras: solo dígitos, de 8 a 13; se completa con ceros a la izquierda hasta 13 (como en los ejemplos).
export function normalizarEan(valor) {
  const d = String(valor ?? '').replace(/\D/g, '');
  return d.length >= 8 && d.length <= 13 ? d.padStart(13, '0') : null;
}

// items: [{ nombre, cantidad, ean? }]. Los repetidos (mismo código) se suman. Los que no tienen código de barras
// válido no se pueden exportar: se devuelven en `omitidos` para avisarlo, no se inventa ningún código.
export function generarArchivo(formato, items) {
  const f = FORMATOS[formato];
  if (!f) throw new Error('Formato de exportación desconocido.');
  const porEan = new Map();
  const omitidos = [];
  for (const it of items) {
    const ean = normalizarEan(it.ean);
    if (!ean) { omitidos.push(it.nombre); continue; }
    const previo = porEan.get(ean);
    if (previo) previo.cantidad = Math.min(999, previo.cantidad + it.cantidad);
    else porEan.set(ean, { ean, nombre: it.nombre, cantidad: Math.min(999, it.cantidad) });
  }
  const lineas = [...porEan.values()].map(r => f.linea(r.ean, r.cantidad, r.nombre));
  return { texto: lineas.length ? lineas.join('\r\n') + f.cierre : '', lineas: lineas.length, omitidos };
}
