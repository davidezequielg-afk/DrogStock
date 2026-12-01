// CAPA INTERFACES (consola): consulta de stock por línea de comandos y apertura de la ventana de sesión.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../../config/entorno.js';
import { cargarSitios } from '../../aplicacion/catalogo.js';
import { consultarTodos } from '../../aplicacion/consultar-stock.js';

const csv = filas => {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  return ['drogueria,consulta,producto,stock', ...filas.map(r => [r.drogueria, r.consulta, r.nombre, r.stock].map(q).join(','))].join('\n');
};

// Abre la ventana de una droguería de sesión manual para iniciar sesión (y la deja abierta).
async function abrir(args, nombres) {
  const { abrirVentanaManual } = await import('../../infraestructura/navegador/sesion-manual.js');
  const s = cargarSitios(true).find(s => nombres.includes(s.id) && s.manual);
  if (!s) { console.log(`Uso: npm run abrir -- asoprofarma   (disponibles: ${cargarSitios(true).filter(s => s.manual).map(s => s.id).join(', ') || 'ninguna'})`); return 1; }
  if (!s.url) { console.log(`Falta ${s.id.toUpperCase()}_URL en el archivo .env.`); return 1; }
  const { yaAbierta } = await abrirVentanaManual(s, args.includes('--edge') ? 'msedge' : 'chrome');
  console.log(yaAbierta
    ? `La ventana de ${s.nombre} ya estaba abierta.`
    : `Iniciá sesión en ${s.nombre} en la ventana que se abrió y dejala abierta: la pantalla web busca ahí.`);
  return 0;
}

export async function main(args) {
  const nombres = args.filter(a => !a.startsWith('--'));
  if (args.includes('--abrir')) return abrir(args, nombres);

  let productos = nombres;
  const archivo = path.join(RAIZ, 'productos.txt');
  if (!productos.length && fs.existsSync(archivo)) {
    productos = fs.readFileSync(archivo, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  }
  if (!productos.length) {
    console.log('Uso: npm run stock -- "ibuprofeno 400" 7791234567890\n  o listá productos en productos.txt (uno por línea)');
    return 1;
  }

  const filas = await consultarTodos(cargarSitios(), productos);
  console.table(filas);
  fs.writeFileSync(path.join(RAIZ, 'resultado.csv'), '﻿' + csv(filas));
  console.log('Guardado en resultado.csv');
  return 0;
}
