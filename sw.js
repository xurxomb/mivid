/* MiVID · la aplicación se abre con lo guardado, sin esperar a la red; los carteles de Plex se guardan solo en este dispositivo */
const V = 'mivid-5.5', CARTELES = 'mivid-carteles', TOPE = 800;
const SHELL = ['./', 'app.js', 'fondo.js', 'cristal.js', 'plex.js', 'styles.css', 'icon.svg', 'mc.png', 'tk.png', 'imdb.svg', 'manifest.webmanifest',
  'logos/nfx.svg', 'logos/mxx.svg', 'logos/prv.svg', 'logos/dnp.svg', 'logos/mp9.svg', 'logos/atp.svg', 'logos/sst.svg', 'logos/fil.svg'];
const DE_LA_APP = new Set(SHELL.map((f) => new URL(f, self.location).pathname));
// cada versión se descarga entera y de una vez (con ?v= para no coger copias viejas); si falla algo, sigue la anterior
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(V);
  await Promise.all(SHELL.map(async (f) => {
    const r = await fetch(`${f}?v=${V}`, { cache: 'reload' });
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    await c.put(f, r);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('mivid-') && k !== V && k !== CARTELES).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

let puestos = 0;
async function cartel(req, u, espera) {
  const q = new URLSearchParams(u.search); q.delete('X-Plex-Token');            // la clave no se guarda con la imagen
  const k = `${u.origin}${u.pathname}?${q}`, c = await caches.open(CARTELES), ya = await c.match(k);
  if (ya) return ya;
  let r;
  try { r = await fetch(req.url, { mode: 'cors', credentials: 'omit' }); } catch { return fetch(req); }
  if (r.ok) {
    const copia = r.clone();
    espera((async () => {
      await c.put(k, copia);
      if (++puestos % 40 === 1) { const ks = await c.keys(); await Promise.all(ks.slice(0, Math.max(0, ks.length - TOPE)).map((x) => c.delete(x))); }   // fuera los más antiguos
    })().catch(() => {}));
  }
  return r;
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (e.request.destination === 'image' && u.pathname.endsWith('/photo/:/transcode')) { e.respondWith(cartel(e.request, u, (p) => e.waitUntil(p))); return; }
  if (u.origin !== location.origin) return;                                     // lo demás de Plex va directo
  const red = () => fetch(e.request);
  if (DE_LA_APP.has(u.pathname)) {
    e.respondWith(caches.open(V).then((c) => c.match(u.origin + u.pathname)).then((h) => h || red()));
    return;
  }
  e.respondWith(red().then((r) => {
    if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(V).then((x) => x.put(u.origin + u.pathname, c)).catch(() => {})); }
    return r;
  }).catch(() => caches.match(u.origin + u.pathname).then((h) => h || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
