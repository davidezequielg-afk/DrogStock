// Junta, en UNA línea, el mismo producto de distintas droguerías aunque cada una lo escriba distinto.
// Son funciones puras (se prueban sin navegador); se cargan antes que stock.js.

// Para comparar sin tildes ni mayúsculas.
const sinTildes = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Nombre comparable entre droguerías: sin tildes, mayúsculas, espacios ni signos.
const claveNombre = n => sinTildes(n).replace(/[^a-z0-9]/g, '');

const palabras = n => sinTildes(n).replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean);

// 1) Mismas palabras y números, aceptando abreviaturas (SOB / SOBRES).
function mismoNombre(a, b) {
  const x = palabras(a), y = palabras(b);
  return x.length === y.length && x.length > 0 && x.every((t, i) => t === y[i] || (/^[a-z]+$/.test(t) && /^[a-z]+$/.test(y[i]) && Math.min(t.length, y[i].length) >= 3 && (t.startsWith(y[i]) || y[i].startsWith(t))));
}

// 2) Misma marca y misma presentación aunque se describa con otras palabras: «LOTEMAX GTS X 5 ML», «LOTEMAX 05% SUS OFT X 5ML» y
// «LOTEMAX 0,5% 5 ML SUSP» son el mismo producto. Se compara la primera palabra (la marca) y los números: los que llevan % se
// distinguen de los demás (0,5% no es 5 ml) y «05%» = «0,5%». Los números de uno tienen que estar todos en el otro; así
// «LACTULON 120 ML» y «LACTULON 250 ML», o «LOTRIAL 5 MG X 60» y «LOTRIAL 10 MG X 30», NO se juntan.
const marca = n => palabras(n).find(t => /^[a-z]{3,}$/.test(t)) ?? '';
function cifras(n) {
  const set = new Set();
  for (const m of sinTildes(n).replace(/(\d),(\d)/g, '$1$2').matchAll(/(\d+)\s*(%)?/g)) set.add((m[2] ? '%' : '') + m[1].replace(/^0+(?=\d)/, ''));
  return set;
}
// Forma farmacéutica (comprimido, jarabe, crema…): si los dos nombres la dicen y NO coincide, son productos distintos aunque tengan
// la misma marca y los mismos números (el mismo medicamento en comprimidos y en jarabe). «Gotas», «suspensión» y «solución» son la
// misma familia (líquido), porque cada droguería lo llama distinto.
const FORMAS = [
  ['solido', /^(comp|compr|comprimidos?|cp|cps|tab|tabs|tabletas?|caps|cap|capsulas?|grageas?)$/],
  ['liquido', /^(jbe|jar|jarabe|susp|sus|suspension|sol|solucion|gts|gotas|colirio|oft|oftalmic[oa]|elixir|emu|emulsion|loc|locion)$/],
  ['semisolido', /^(cr|crema|ung|unguento|pom|pomada|gel|pasta)$/],
  ['polvo', /^(pvo|polvo|sob|sobres?|granulado)$/],
  ['inyectable', /^(amp|ampollas?|iny|inyectable|jga|jeringa|vial)$/],
  ['spray', /^(spray|aerosol|atomizador|aer)$/],
];
const formas = n => new Set(palabras(n).flatMap(t => FORMAS.filter(([, re]) => re.test(t)).map(([f]) => f)));

function mismaPresentacion(a, b) {
  const ma = marca(a);
  if (!ma || ma !== marca(b)) return false;
  const fa = formas(a), fb = formas(b);
  if (fa.size && fb.size && ![...fa].some(f => fb.has(f))) return false;     // una dice comprimido y la otra jarabe: no son lo mismo
  const x = cifras(a), y = cifras(b);
  if (!x.size || !y.size) return false;
  const dentro = (p, q) => [...p].every(c => q.has(c));
  return dentro(x, y) || dentro(y, x);
}

const parecidos = (a, b) => claveNombre(a) === claveNombre(b) || mismoNombre(a, b) || mismaPresentacion(a, b);

// Junta las filas de UNA búsqueda en productos: el mismo producto de distintas droguerías queda en una sola línea.
// Se une por código de barras y, si no lo hay, por nombre igual o parecido (ver arriba).
function agruparProductos(items) {
  const grupos = new Map(), porNombre = new Map();
  const poner = (clave, f) => {
    let k = clave, n = 1;
    while (grupos.get(k)?.celdas[f.drogueria]) k = `${clave}#${++n}`; // dos productos de la misma droguería no se pisan
    if (!grupos.has(k)) grupos.set(k, { celdas: {} });
    grupos.get(k).celdas[f.drogueria] = f;
  };
  for (const f of items.filter(f => f.ean)) { const k = `e:${f.ean}`; if (!porNombre.has(claveNombre(f.nombre))) porNombre.set(claveNombre(f.nombre), k); poner(k, f); }
  for (const f of items.filter(f => !f.ean)) {
    // Sin código de barras: se une al producto de otra droguería que se llame igual o parecido; si no hay, queda solo.
    const parecido = [...grupos].find(([, g]) => !g.celdas[f.drogueria] && Object.values(g.celdas).some(c => parecidos(c.nombre, f.nombre)));
    poner(porNombre.get(claveNombre(f.nombre)) ?? parecido?.[0] ?? `n:${claveNombre(f.nombre)}`, f);
  }
  return [...grupos.values()];
}
