/* MiVid · la aplicación abre aunque no haya red; lo de Plex nunca se guarda aquí */
const V = 'mivid-5.0';
const SHELL = ['./', 'app.js', 'fondo.js', 'cristal.js', 'plex.js', 'styles.css', 'icon.svg', 'mc.png', 'tk.png', 'imdb.svg', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('mivid-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Plex va directo, sin caché
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((h) => h || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
