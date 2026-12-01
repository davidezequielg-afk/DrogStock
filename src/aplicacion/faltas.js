// CAPA APLICACIÓN: una lista de productos (por ejemplo, la lista de faltas de la farmacia) se busca por código de
// barras en todas las droguerías, para ver en cuáles aparece y con qué estado de stock.
import { clasificarStock } from '../dominio/resultado.js';

export const MAX_CONSULTA = 150;
const SIN_RESULTADO = 'No aparece';

// items: [{ ean, nombre, cantidad }]. sitios: droguerías a consultar. consultar(sitios, consultas) -> filas (consultarTodos).
// Devuelve [{ ean, nombre, cantidad, droguerias: [{ id, nombre, estado, clase, encontrado, error?, nombrePortal? }] }].
export async function buscarEnTodas(items, sitios, consultar) {
  const unicos = [...new Map(items.map(i => [i.ean, { ...i }])).values()];
  if (items.length !== unicos.length) { // el mismo código repetido en la lista: se suman las cantidades
    for (const u of unicos) u.cantidad = Math.min(999, items.filter(i => i.ean === u.ean).reduce((a, i) => a + i.cantidad, 0));
  }
  if (unicos.length > MAX_CONSULTA) throw new Error(`La lista tiene ${unicos.length} productos; se pueden consultar hasta ${MAX_CONSULTA} por vez.`);

  const resultados = await Promise.all(sitios.map(s => consultarSitio(s, unicos.map(u => u.ean), consultar)));
  return unicos.map(u => ({
    ...u,
    droguerias: sitios.map((s, i) => ({ id: s.id, nombre: s.nombre, ...resultados[i].get(u.ean) })),
  }));
}

const esError = f => f.nombre === '-' && String(f.stock).startsWith('error');
const dePortal = (f, ean) => ({ estado: f.stock, clase: clasificarStock(f.stock), encontrado: true, nombrePortal: f.nombre, ...(f.ean && f.ean !== ean && { eanPortal: f.ean }) });

// Se consulta primero UN producto: si el portal no responde (sin sesión, sin configurar) se sabe enseguida y no se
// insiste con el resto, que solo repetiría el mismo intento de iniciar sesión una y otra vez.
async function consultarSitio(sitio, eans, consultar) {
  const mapa = new Map();
  const fallo = mensaje => { for (const e of eans) mapa.set(e, { estado: mensaje, clase: 'neu', encontrado: false, error: true }); return mapa; };
  const volcar = filas => {
    for (const ean of eans) {
      const suyas = filas.filter(f => f.consulta === ean);
      const hallada = suyas.find(f => f.nombre !== '-' && f.ean === ean) ?? suyas.find(f => f.nombre !== '-');
      if (hallada) mapa.set(ean, dePortal(hallada, ean));
      else if (suyas.some(esError)) mapa.set(ean, { estado: suyas.find(esError).stock.replace(/^error:\s*/, ''), clase: 'neu', encontrado: false, error: true });
      else if (suyas.length) mapa.set(ean, { estado: SIN_RESULTADO, clase: 'neu', encontrado: false });
    }
  };
  try {
    const [primero, ...resto] = eans;
    const filas = await consultar([sitio], [primero]);
    const global = filas.find(f => f.consulta === '*' && esError(f));
    if (global) return fallo(global.stock.replace(/^error:\s*/, ''));
    volcar(filas);
    if (mapa.get(primero)?.error) return fallo(mapa.get(primero).estado);
    if (resto.length) volcar(await consultar([sitio], resto));
  } catch (e) {
    return fallo(String(e.message).split('\n')[0]);
  }
  for (const e of eans) if (!mapa.has(e)) mapa.set(e, { estado: SIN_RESULTADO, clase: 'neu', encontrado: false });
  return mapa;
}

// Una lista larga se consulta por tandas (buscarEnTodas admite MAX_CONSULTA por vez), de a una para no saturar los portales.
// Los códigos repetidos se suman antes de partir. Tope: MAX_LISTA productos por archivo.
export const MAX_LISTA = 1500;
export async function buscarEnTodasPorTandas(items, sitios, consultar, tanda = MAX_CONSULTA) {
  const unicos = [...new Map(items.map(i => [i.ean, { ...i }])).values()];
  for (const u of unicos) if (items.length !== unicos.length) u.cantidad = Math.min(999, items.filter(i => i.ean === u.ean).reduce((a, i) => a + i.cantidad, 0));
  if (unicos.length > MAX_LISTA) throw new Error(`El archivo tiene ${unicos.length} productos; se pueden consultar hasta ${MAX_LISTA} por archivo. Partilo en dos.`);
  const out = [];
  for (let i = 0; i < unicos.length; i += tanda) out.push(...await buscarEnTodas(unicos.slice(i, i + tanda), sitios, consultar));
  return out;
}
