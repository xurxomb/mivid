/* ==========================================================
   MiVid · acceso a Plex
   ----------------------------------------------------------
   · Inicio de sesión con el flujo oficial de Plex (PIN). El token se guarda
     solo en este navegador (localStorage) y únicamente se envía a Plex.
   · Usa todos los servidores a los que tienes acceso (propios y compartidos)
     y todas sus bibliotecas de películas y series.
   · Nada del catálogo se sube a GitHub: va directo de Plex al dispositivo.
   ========================================================== */
(() => {
  'use strict';

  const K = 'mivid.plex.';
  const get = (k) => { try { return JSON.parse(localStorage.getItem(K + k)); } catch { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(K + k) : localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* */ } };

  let cid = get('cid');
  if (!cid) { cid = 'mivid-' + (crypto.randomUUID?.() || Math.random().toString(36).slice(2)); set('cid', cid); }
  const HDR = { Accept: 'application/json', 'X-Plex-Product': 'MiVid', 'X-Plex-Client-Identifier': cid, 'X-Plex-Device-Name': 'MiVid', 'X-Plex-Language': 'es' };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function req(url, { method = 'GET', token, timeout = 25000, idioma } = {}) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), timeout);
    try {
      const r = await fetch(url, { method, signal: c.signal, headers: { ...HDR, ...(token && { 'X-Plex-Token': token }), ...(idioma && { 'X-Plex-Language': idioma }) } });
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
      const txt = await r.text();
      return txt ? JSON.parse(txt) : {};
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('Plex no responde (tiempo de espera agotado)'), { timeout: true });
      throw e;
    } finally { clearTimeout(t); }
  }

  // ---------- sesión ----------
  const connected = () => !!get('token');
  async function waitPin(pin, w) {
    for (let i = 0; i < 150; i++) {       // ~5 min
      await sleep(2000);
      const p = await req(`https://plex.tv/api/v2/pins/${pin.id}`).catch(() => null);
      if (p?.authToken) { set('token', p.authToken); set('pin', null); try { w?.close(); } catch { /* */ } return true; }
      if (w && w.closed && i > 5) break;
    }
    set('pin', null);
    throw new Error('No se completó el inicio de sesión');
  }
  async function login() {
    // La ventana se abre ya (dentro del toque) para que el navegador no la bloquee
    const w = window.open('about:blank', 'plexauth', 'width=520,height=720');
    const pin = await req('https://plex.tv/api/v2/pins?strong=true', { method: 'POST' });
    const params = { clientID: cid, code: pin.code, 'context[device][product]': 'MiVid' };
    if (!w) {
      // sin ventana (p. ej. app de la pantalla de inicio): vamos y volvemos
      set('pin', { id: pin.id, at: Date.now() });
      params.forwardUrl = location.href.split('#')[0];
      location.href = 'https://app.plex.tv/auth#?' + new URLSearchParams(params);
      return new Promise(() => {});
    }
    w.location.href = 'https://app.plex.tv/auth#?' + new URLSearchParams(params);
    return waitPin(pin, w);
  }
  // al volver de app.plex.tv en la misma pestaña
  async function resumeLogin() {
    const p = get('pin');
    if (!p || Date.now() - p.at > 10 * 60e3) { set('pin', null); return false; }
    const r = await req(`https://plex.tv/api/v2/pins/${p.id}`).catch(() => null);
    set('pin', null);
    if (r?.authToken) { set('token', r.authToken); return true; }
    return false;
  }
  function logout() { ['token', 'conns', 'pin', 'servers', 'novid'].forEach((k) => set(k, null)); servers = null; }

  // ---------- servidores ----------
  // { id, name, owned, token, uri }  — se elige la conexión que responde, empezando por la última que funcionó
  let servers = null;
  async function pickConn(s) {
    const saved = (get('conns') || {})[s.clientIdentifier];
    const conns = [...(s.connections || [])].sort((a, b) =>
      (b.uri === saved) - (a.uri === saved) || (b.local - a.local) || (a.relay - b.relay));
    // primero la guardada; luego todas a la vez y gana la primera que conteste
    if (saved && conns[0]?.uri === saved) {
      try { await req(saved + '/identity', { token: s.accessToken, timeout: 4000 }); return saved; } catch { /* sigue */ }
    }
    return new Promise((resolve) => {
      let left = conns.length; if (!left) resolve(null);
      for (const c of conns) {
        req(c.uri + '/identity', { token: s.accessToken, timeout: c.relay ? 12000 : 6000 })
          .then(() => resolve(c.uri)).catch(() => { if (--left === 0) resolve(null); });
      }
    });
  }
  // Arranque rápido: se usan los servidores de la última vez y se comprueban por detrás
  async function loadServers(force = false) {
    if (servers && !force) return servers;
    const cached = get('servers');
    if (!force && cached?.length) { servers = cached; return servers; }
    const token = get('token'); if (!token) throw new Error('Conecta primero con Plex');
    let res;
    try { res = await req('https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', { token }); }
    catch (e) { if (e.status === 401) { logout(); throw new Error('La sesión de Plex ha caducado: vuelve a conectar'); } throw e; }
    // los servidores sin películas ni series (p. ej. el tuyo, que solo tiene las grabaciones del DVR) no se esperan
    const nv = get('novid'); const novid = new Set(nv && Date.now() - nv.at < 864e5 ? nv.ids : []);   // se revisa una vez al día
    const list = res.filter((r) => /server/.test(r.provides || '') && !novid.has(r.clientIdentifier));
    const found = await Promise.all(list.map(async (s) => {
      const uri = await pickConn(s);
      return uri ? { id: s.clientIdentifier, name: s.name, owned: !!s.owned, token: s.accessToken, uri } : { id: s.clientIdentifier, name: s.name, owned: !!s.owned, off: true };
    }));
    const conns = get('conns') || {};
    for (const s of found) if (s.uri) conns[s.id] = s.uri;
    set('conns', conns);
    servers = found;
    set('servers', found.filter((s) => s.uri));
    return servers;
  }
  const byId = (id) => (servers || []).find((s) => s.id === id);

  // petición a un servidor; si cambia la red (wifi ↔ 5G) se busca otra conexión y se reintenta una vez
  // El navegador solo abre 6 conexiones por servidor, y los carteles van por las mismas: los cálculos (parecidas, géneros, gustos)
  // pasan de cuatro en cuatro para que lo que se ve en pantalla no tenga que esperar cola
  const LENTO = /\/similar|sort=random|lastViewedAt|unwatched=0/, COLA = new Map();
  async function turno(sid, path, f) {
    if (!LENTO.test(path)) return f();
    const c = COLA.get(sid) || { n: 0, q: [] }; COLA.set(sid, c);
    if (c.n >= 4) await new Promise((r) => c.q.push(r)); else c.n++;
    try { return await f(); } finally { if (c.q.length) c.q.shift()(); else c.n--; }
  }
  async function api(sid, path, opts = {}) {
    const s = byId(sid); if (!s || !s.uri) throw new Error('Servidor no disponible');
    try { return await turno(sid, path, () => req(s.uri + path, { token: s.token, ...opts })); } catch (e) {
      if (e.status && e.status !== 0) throw e;
      const fresh = (await loadServers(true)).find((x) => x.id === sid);
      if (!fresh || !fresh.uri) throw e;
      return req(fresh.uri + path, { token: fresh.token, ...opts });
    }
  }

  // bibliotecas de películas y series de todos los servidores
  const HIDE = /grabaci|dvr|recording/i;
  async function sections() {
    const out = [];
    const novid = new Set();
    await Promise.all((await loadServers()).filter((s) => s.uri).map(async (s) => {
      const r = await api(s.id, '/library/sections').catch(() => null);
      const dirs = (r?.MediaContainer?.Directory || []).filter((d) => (d.type === 'movie' || d.type === 'show') && !HIDE.test(d.title));
      if (r && !dirs.length) novid.add(s.id);
      await Promise.all(dirs.map(async (d) => {
        const c = await api(s.id, `/library/sections/${d.key}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0`).catch(() => null);
        out.push({ sid: s.id, server: s.name, owned: s.owned, key: d.key, title: d.title, type: d.type, size: c?.MediaContainer?.totalSize ?? 0 });
      }));
    }));
    const antes = get('novid')?.ids || [];
    for (const id of antes) if (!(servers || []).some((s) => s.id === id && s.uri)) novid.add(id);
    set('novid', { ids: [...novid], at: Date.now() });
    return out.sort((a, b) => (a.type > b.type ? 1 : a.type < b.type ? -1 : b.size - a.size));
  }

  // listas de Plex Discover (tendencias, lo más añadido a «para ver»…)
  async function discover(hub, size = 60) {
    const r = await req(`https://discover.provider.plex.tv/hubs/sections/home/${hub}?X-Plex-Container-Size=${size}`, { token: get('token') });
    return (r.MediaContainer?.Metadata || []).map((m) => ({ guid: m.guid, title: m.title, year: m.year, type: m.type }));
  }

  // Favoritos = tu lista «Para ver» de Plex (la misma que en la app de Plex y el Apple TV)
  async function watchlist() {
    const out = [];
    for (let start = 0; start < 2000; start += 100) {
      const r = await req(`https://discover.provider.plex.tv/library/sections/watchlist/all?X-Plex-Container-Start=${start}&X-Plex-Container-Size=100&includeFields=title,type,year,ratingKey,guid,thumb,slug`, { token: get('token') });
      const ms = r.MediaContainer?.Metadata || [];
      out.push(...ms.map((m) => ({ guid: m.guid, id: m.ratingKey, title: m.title, year: m.year, type: m.type, slug: m.slug, thumb: (m.thumb || '').replace('/t/p/original/', '/t/p/w342/') })));
      if (ms.length < 100) break;
    }
    return out;
  }
  const setWatch = (guid, on) => req(`https://discover.provider.plex.tv/actions/${on ? 'addToWatchlist' : 'removeFromWatchlist'}?ratingKey=${encodeURIComponent(String(guid).split('/').pop())}`, { method: 'PUT', token: get('token') });

  // nombre corto de Plex (p. ej. «dune-part-two-2024»): con él, watch.plex.tv abre la ficha en la app de Plex
  async function slug(guid) {
    const map = get('slugs') || {};
    if (guid in map) return map[guid];
    const r = await req(`https://discover.provider.plex.tv/library/metadata/${encodeURIComponent(String(guid).split('/').pop())}`, { token: get('token'), timeout: 12000 });
    const s = r?.MediaContainer?.Metadata?.[0]?.slug;
    const v = /^[a-z0-9][a-z0-9-]*$/.test(s || '') ? s : '';
    const m2 = get('slugs') || {}; m2[guid] = v; set('slugs', m2);
    return v;
  }
  // De un id de IMDb o TMDB al identificador de Plex (se guarda: no cambia nunca)
  async function plexGuid(ext, type) {
    const map = get('gmap') || {};
    const key = ext.imdb || `tmdb:${ext.tmdb}`;
    if (key in map) return map[key];
    const ids = [ext.imdb && `imdb://${ext.imdb}`, ext.tmdb && `tmdb://${ext.tmdb}`].filter(Boolean);
    let g = null;
    for (const id of ids) {
      const r = await req(`https://discover.provider.plex.tv/library/metadata/matches?type=${type === 'show' ? 2 : 1}&guid=${encodeURIComponent(id)}`, { token: get('token'), timeout: 12000 }).catch(() => null);
      g = r?.MediaContainer?.Metadata?.[0]?.guid || null;
      if (g) break;
    }
    const m2 = get('gmap') || {}; m2[key] = g; set('gmap', m2);
    return g;
  }

  // la ficha de Plex de algo que no está en ninguna biblioteca (cartelera, lista «Para ver»), con sus tráileres
  async function ficha(id) {
    const u = `https://discover.provider.plex.tv/library/metadata/${encodeURIComponent(id)}`, o = { token: get('token'), timeout: 12000 };
    // en español Plex solo da los tráileres doblados: se piden primero los originales
    const extras = (idioma) => req(`${u}/extras?X-Plex-Container-Start=0&X-Plex-Container-Size=50`, { ...o, idioma }).then((r) => r.MediaContainer).catch(() => null);
    const [a, b] = await Promise.all([req(`${u}?includeGuids=1`, o), extras('en').then((e) => (e?.Metadata?.some((x) => x.subtype === 'trailer') ? e : extras('es')))]);
    const m = a?.MediaContainer?.Metadata?.[0]; if (!m) throw new Error('Plex no tiene su ficha');
    return { ...m, Extras: b || {} };
  }
  // sus imágenes no pasan por ningún servidor: se piden ya reducidas a TMDB o a Plex
  function deFuera(url, w, h) {
    if (url.includes('image.tmdb.org')) return url.replace('/t/p/original/', `/t/p/${w > 1000 ? 'w1280' : w > 500 ? 'w780' : 'w500'}/`);
    return url.includes('plex.tv') ? `https://images.plex.tv/photo?${new URLSearchParams({ width: w, height: h, minSize: 1, upscale: 1, url })}` : url;
  }

  // imágenes redimensionadas por el propio servidor
  function img(sid, path, w = 300, h = 450) {
    const s = byId(sid);
    if (!s && /^https:/.test(path || '')) return deFuera(path, w, h);
    if (!s || !s.uri || !path) return '';
    return `${s.uri}/photo/:/transcode?${new URLSearchParams({ width: w, height: h, minSize: 1, upscale: 1, url: path, 'X-Plex-Token': s.token })}`;
  }
  // un vídeo del servidor (los tráileres de Plex: /services/iva/… redirige a su MP4)
  function media(sid, path) {
    const s = byId(sid); if (!s || !s.uri || !path) return '';
    return `${s.uri}${path}${path.includes('?') ? '&' : '?'}X-Plex-Token=${encodeURIComponent(s.token)}`;
  }
  // abrir en la app o la web de Plex
  // la app de Plex (iPhone, iPad, Android) abre la ficha con este enlace
  const appUrl = (sid, rk) => `plex://preplay/?metadataKey=${encodeURIComponent('/library/metadata/' + rk)}&server=${sid}`;
  const plexUrl = (sid, rk) => `https://app.plex.tv/desktop/#!/server/${sid}/details?key=${encodeURIComponent('/library/metadata/' + rk)}`;

  // marcar como vista / no vista (solo cambia TU estado en ese servidor)
  const scrobble = (sid, rk, seen) => api(sid, `/:/${seen ? 'scrobble' : 'unscrobble'}?identifier=com.plexapp.plugins.library&key=${rk}`);

  window.MiVidPlex = { connected, login, resumeLogin, logout, loadServers, servers: () => servers || [], api, sections, discover, plexGuid, watchlist, setWatch, ficha, img, media, plexUrl, appUrl, slug, scrobble };
})();
