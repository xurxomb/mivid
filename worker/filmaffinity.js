/* MiVid · nota de FilmAffinity
   Cloudflare Worker que hace de intermediario con la API no oficial de RapidAPI (plan gratis: 25 consultas al día).
   La clave de RapidAPI va como secreto del Worker (RAPIDAPI_KEY), nunca en la web.
   Cada resultado se guarda en KV (enlace «FA») para no repetir consultas: las notas casi no cambian.

   GET /?t=<título>&o=<título original>&y=<año>&k=<movie|show>
   → { r: 7.9, v: 12345, id: "470268", url: "https://www.filmaffinity.com/es/film470268.html", title, year }
   → { none: true } si no la encuentra · { limit: true } si hoy ya no quedan consultas

   Metacritic (Metascore de la crítica) a través de OMDb, con su clave gratis como secreto OMDB_KEY:
   GET /mc?i=<id de IMDb, p. ej. tt0111161>   (o, si la película no lo tiene: /mc?t=<título original>&y=<año>)
   → { ms: 82, url: "https://www.metacritic.com/search/…" } · { none: true } si no tiene · { limit: true }

   Trakt (nota del público, sobre todo para series), con el Client ID de una app de Trakt como secreto TRAKT_ID:
   GET /tk?i=<id de IMDb>  (o &tmdb=<id> / &tvdb=<id> si no hay de IMDb) &k=<show|movie>
   → { r: 8.9, v: 12345, url: "https://trakt.tv/shows/breaking-bad" } · { none: true } */

const HOST = 'filmaffinity-unofficial.p.rapidapi.com';
const ORIGINS = ['https://xurxomb.github.io'];
const DAY_MAX = 24;                       // una de margen sobre las 25 del plan gratis
const KEEP_OK = 60 * 60 * 24 * 30;        // nota encontrada: 30 días
const KEEP_NONE = 60 * 60 * 24 * 10;      // no encontrada: 10 días antes de volver a intentarlo
// KV gratis: 1.000 escrituras al día y una por segundo en la misma clave; si falla, se sigue sin guardar
const put = (env, k, v, o) => env.FA.put(k, v, o).catch(() => {});

// Metascore por el id de IMDb (exacto: sin adivinar por el título)
async function trakt(env, p, send) {
  if (!env.TRAKT_ID) return send({ error: 'falta el secreto TRAKT_ID en el Worker' });
  const k = p.get('k') === 'movie' ? 'movie' : 'show';
  const ids = [['imdb', p.get('i'), /^tt\d{5,10}$/], ['tmdb', p.get('tmdb'), /^\d{1,9}$/], ['tvdb', p.get('tvdb'), /^\d{1,9}$/]]
    .filter(([, v, re]) => v && re.test(v));
  if (!ids.length) return send({ error: 'falta un id de IMDb, TMDB o TVDB' });
  const key = `tk:${k}:${ids[0][0]}:${ids[0][1]}`;
  const hit = await env.FA.get(key, 'json').catch(() => null);
  if (hit) return send(hit, { 'Cache-Control': 'public, max-age=86400' });
  const H = { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': env.TRAKT_ID, 'User-Agent': 'MiVID/1.0' };
  let out = { none: true };
  for (const [src, id] of ids) {
    const r = await fetch(`https://api.trakt.tv/search/${src}/${encodeURIComponent(id)}?type=${k}&extended=full`, { headers: H });
    if (r.status === 401 || r.status === 403) return send({ error: `Trakt rechaza el Client ID (${r.status})` });
    if (r.status === 429) return send({ limit: true });
    if (!r.ok) throw new Error(`Trakt ${r.status}`);
    const x = ((await r.json()) || []).find((e) => e.type === k)?.[k];
    if (x && x.ids) {
      out = x.votes > 0 && x.rating > 0
        ? { r: Math.round(x.rating * 10) / 10, v: x.votes, url: `https://trakt.tv/${k}s/${x.ids.slug || x.ids.trakt}` }
        : { none: true, url: `https://trakt.tv/${k}s/${x.ids.slug || x.ids.trakt}` };
      break;
    }
  }
  // la nota de una serie en emisión se mueve: se guarda una semana (sin nota, 3 días)
  await put(env, key, JSON.stringify(out), { expirationTtl: out.r ? 60 * 60 * 24 * 7 : 60 * 60 * 24 * 3 });
  return send(out, { 'Cache-Control': 'public, max-age=86400' });
}

async function metacritic(env, p, send) {
  if (!env.OMDB_KEY) return send({ error: 'falta el secreto OMDB_KEY en el Worker' });
  const i = (p.get('i') || '').trim(), t = (p.get('t') || '').trim().slice(0, 200), y = Number(p.get('y')) || 0;
  if (i && !/^tt\d{5,10}$/.test(i)) return send({ error: 'id de IMDb no válido' });
  if (!i && !t) return send({ error: 'falta el id de IMDb o el título' });
  const key = i ? `mc:${i}` : `mc:t:${norm(t)}:${y}`;
  const hit = await env.FA.get(key, 'json').catch(() => null);
  if (hit) return send(hit, { 'Cache-Control': 'public, max-age=86400' });
  const u = new URL('https://www.omdbapi.com/');
  if (i) u.searchParams.set('i', i);
  else { u.searchParams.set('t', t); u.searchParams.set('type', 'movie'); if (y) u.searchParams.set('y', String(y)); }
  u.searchParams.set('apikey', env.OMDB_KEY);
  const r = await fetch(u);
  if (r.status === 401) return send({ error: 'OMDb rechaza la clave (¿sin activar desde el correo?)' });
  if (!r.ok) throw new Error(`OMDb ${r.status}`);
  const j = await r.json();
  if (j.Response === 'False' && /limit/i.test(j.Error || '')) return send({ limit: true });
  const ms = Number(j.Metascore);
  const out = Number.isFinite(ms) && ms > 0
    ? { ms, url: `https://www.metacritic.com/search/${encodeURIComponent(j.Title || '')}/?category=2` }
    : { none: true };
  await put(env, key, JSON.stringify(out), { expirationTtl: out.ms ? KEEP_OK : KEEP_NONE });
  return send(out, { 'Cache-Control': 'public, max-age=86400' });
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\((serie de tv|tv series|miniserie de tv|tv miniseries|c|s|tv)\)/g, '').replace(/&/g, ' y ')
  .replace(/[^a-z0-9ñ]+/g, ' ').replace(/^(el|la|los|las|the|a|an) /, '').trim();
const isShow = (t) => /\((serie de tv|tv series|miniserie de tv|tv miniseries)\)/i.test(t || '');
const isShort = (t) => /\((c|s)\)\s*$/i.test(t || '');

// la mejor coincidencia: mismo título (o casi) y año más cercano; series con series y películas con películas
function pick(list, q) {
  const want = [norm(q.t), norm(q.o)].filter(Boolean);
  let best = null, bestSc = -1;
  for (const m of list || []) {
    if (isShort(m.title)) continue;
    const n = norm(m.title);
    let sc = want.includes(n) ? 100 : want.some((w) => n.startsWith(w + ' ') || w.startsWith(n + ' ')) ? 55 : 0;
    if (!sc) continue;
    const dy = q.y && m.year ? Math.abs(Number(m.year) - q.y) : 0;
    if (dy > 2) continue;
    sc -= dy * 15;
    if ((q.k === 'show') === isShow(m.title)) sc += 20;
    if (m.rating != null) sc += 10;
    sc += Math.min(10, Math.log10((m.votes || 0) + 1) * 2);
    if (sc > bestSc) { best = m; bestSc = sc; }
  }
  return bestSc >= 60 ? best : null;
}

async function search(env, query, y) {
  const u = new URL(`https://${HOST}/movie/search/`);
  u.searchParams.set('query', query);
  u.searchParams.set('lang', 'es');
  if (y) { u.searchParams.set('fromYear', String(y - 2)); u.searchParams.set('toYear', String(y + 2)); }
  const r = await fetch(u, { headers: { 'x-rapidapi-key': env.RAPIDAPI_KEY, 'x-rapidapi-host': HOST } });
  if (r.status === 429) return { limit: true };
  const txt = await r.text();
  if (!r.ok) throw new Error(`RapidAPI ${r.status}: ${txt.replace(/\s+/g, ' ').slice(0, 160)}`);
  let j; try { j = JSON.parse(txt); } catch { throw new Error(`RapidAPI devolvió algo que no es JSON: ${txt.slice(0, 120)}`); }
  return { list: j.movies || [] };
}

export default {
  async fetch(req, env) {
    try { return await handle(req, env); }
    catch (e) { return new Response(JSON.stringify({ error: String(e && e.message || e) }), { status: 200, headers: { 'Access-Control-Allow-Origin': ORIGINS[0], 'Content-Type': 'application/json; charset=utf-8' } }); }
  },
};

async function handle(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGINS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin) ? origin : ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const send = (o, extra = {}) => new Response(JSON.stringify(o), { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', ...extra } });
    if (req.method !== 'GET') return send({ error: 'solo GET' });
    // solo responde a MiVid (y a pruebas en el propio ordenador)
    if (origin && !ORIGINS.includes(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) return send({ error: 'origen no permitido' });

    const p = new URL(req.url).searchParams;
    // comprobación de la configuración, sin enseñar nada secreto
    if (p.has('diag')) return send({ clave: !!env.RAPIDAPI_KEY, omdb: !!env.OMDB_KEY, trakt: !!env.TRAKT_ID, almacen: !!env.FA, hoy: env.FA ? Number(await env.FA.get(`n:${new Date().toISOString().slice(0, 10)}`)) || 0 : null });
    if (!env.FA) return send({ error: 'falta enlazar el almacén KV con el nombre FA' });
    if (new URL(req.url).pathname.replace(/\/+$/, '') === '/mc') return metacritic(env, p, send);
    if (new URL(req.url).pathname.replace(/\/+$/, '') === '/tk') return trakt(env, p, send);
    if (!env.RAPIDAPI_KEY) return send({ error: 'falta el secreto RAPIDAPI_KEY en el Worker' });
    if (!env.FA) return send({ error: 'falta enlazar el almacén KV con el nombre FA' });
    const q = { t: (p.get('t') || '').slice(0, 200), o: (p.get('o') || '').slice(0, 200), y: Number(p.get('y')) || 0, k: p.get('k') === 'show' ? 'show' : 'movie' };
    if (!q.t && !q.o) return send({ error: 'falta el título' });
    const key = `fa:${q.k}:${norm(q.t || q.o)}:${q.y}`;

    const hit = await env.FA.get(key, 'json');
    if (hit) return send(hit, { 'Cache-Control': 'public, max-age=86400' });

    const day = `n:${new Date().toISOString().slice(0, 10)}`;
    let used = Number(await env.FA.get(day)) || 0;
    const tries = [q.t, q.o && norm(q.o) !== norm(q.t) ? q.o : ''].filter(Boolean);
    let found = null;
    for (const t of tries) {
      if (used >= DAY_MAX) return send({ limit: true });
      used += 1;
      await put(env, day, String(used), { expirationTtl: 60 * 60 * 48 });
      const r = await search(env, t, q.y);
      if (r.limit) return send({ limit: true });
      found = pick(r.list, q);
      if (found) break;
    }
    const out = found
      ? { r: found.rating ?? null, v: found.votes ?? 0, id: String(found.id), url: `https://www.filmaffinity.com/es/film${found.id}.html`, title: found.title, year: found.year }
      : { none: true };
    await put(env, key, JSON.stringify(out), { expirationTtl: found ? KEEP_OK : KEEP_NONE });
    return send(out, { 'Cache-Control': 'public, max-age=86400' });
}
