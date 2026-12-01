// CAPA INTERFACES (web): avisos en vivo a las pantallas abiertas (Server-Sent Events). El navegador mantiene una
// conexión y el servidor le avisa cuando algo cambia; si la conexión se corta, el navegador se reconecta solo.
// vigente(usuario) -> { usuario, rol } | null: se vuelve a consultar en cada aviso, así un usuario desactivado,
// eliminado o con otro rol no recibe nada que ya no le corresponde.
export function crearEventos({ vigente = u => ({ usuario: u, rol: 'usuario' }), pingMs = 25_000 } = {}) {
  const abiertos = new Set();
  return {
    suscribir(res, usuario) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      const s = { res, usuario };
      abiertos.add(s);
      const ping = setInterval(() => res.write(': ping\n\n'), pingMs); // mantiene viva la conexión
      ping.unref?.();
      res.on('close', () => { clearInterval(ping); abiertos.delete(s); });
    },
    // tipo: 'productos' | 'sesiones' (qué pantalla refrescar). aviso: texto para mostrar a todos los conectados. Sin aviso, solo se refresca.
    publicar({ tipo, aviso }) {
      for (const s of abiertos) {
        const u = vigente(s.usuario);
        if (!u) { s.res.end(); continue; }
        const dato = { tipo };
        if (aviso) dato.aviso = aviso;
        s.res.write(`data: ${JSON.stringify(dato)}\n\n`);
      }
    },
    conectados: () => abiertos.size,
  };
}
