/* ==========================================================
   MiVid · videoteca de Plex
   ----------------------------------------------------------
   Portada con tendencias, «Para ti» (aprende de lo que ves, tus favoritos y lo que descartas),
   estrenos, joyas y series sin ver; explorador por biblioteca, género, década,
   año y nota; ficha con similares; buscador. Al abrir se ve lo último guardado
   en el dispositivo y Plex se consulta por detrás.
   ========================================================== */
(() => {
  'use strict';

  const P = window.MiVidPlex;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem('mivid.' + k)); return v ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem('mivid.' + k, JSON.stringify(v)); } catch { /* */ } },
  };
  const YEAR = new Date().getFullYear();
  const num = (n) => Number(n || 0).toLocaleString('es-ES');
  const coma = (n) => String(n).replace('.', ',');
  const n1 = (v) => coma(Number(v).toFixed(1));   // notas siempre con un decimal: 7,0 y no 7
  const mins = (ms) => { const m = Math.round((ms || 0) / 60000); const h = Math.floor(m / 60); return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };

  // géneros en inglés que Plex mezcla con los españoles (y los que no interesan)
  const DROP_GENRES = new Set(['Action', 'Adventure', 'Adult', 'Biography', 'Children', 'Film-Noir', 'Food', 'Martial Arts', 'News', 'Reality', 'Short', 'Soap', 'Sport', 'Travel', 'Indie']);
  const HIDE_SECTIONS = /grabaci|dvr|recording/i;

  const SORTS = [
    ['audienceRating:desc', 'Mejor valoradas'],
    ['addedAt:desc', 'Recién añadidas'],
    ['originallyAvailableAt:desc', 'Más nuevas'],
    ['random', 'Al azar'],
    ['titleSort', 'Título'],
  ];

  const S = {
    view: 'inicio', sub: false,           // la app se abre siempre en la portada; «sub»: una lista abierta desde ella
    nope: new Set(store.get('nope', [])), // guids marcados «no me interesa»
  };
  let SECS = [];
  let FAV = new Map((store.get('favs', []) || []).map((x) => [x.guid, x]));   // tu lista «Para ver» de Plex
  let favLoaded = false;
  // Vistas que Plex no ha dejado apuntar (p. ej. servidor sin conexión): se recuerdan en este dispositivo
  const VIS = new Map((store.get('vistas', []) || []).map((x) => [x.guid, x]));
  const saveVis = () => store.set('vistas', [...VIS.values()]);
  const GENRES = new Map();

  // ---------- utilidades de Plex ----------
  const live = () => P.servers().filter((s) => s.uri);
  const secId = (s) => `${s.sid}|${s.key}`;
  const visibleSecs = (type) => SECS.filter((s) => s.type === type && !HIDE_SECTIONS.test(s.title));

  const RTA = /^rottentomatoes:/;
  // calidad de imagen de la mejor versión: 4K, HD (720/1080) o SD
  const QR = { SD: 1, HD: 2, '4K': 3 };
  function calidad(m) {
    if (m.type !== 'movie') return '';
    const rs = (m.Media || []).map((v) => String(v.videoResolution || '').toLowerCase());
    if (rs.includes('4k') || /4k|2160/i.test(m.librarySectionTitle || '')) return '4K';
    if (rs.some((r) => r === '1080' || r === '720')) return 'HD';
    return rs.some(Boolean) ? 'SD' : '';
  }
  // para esas, la nota de IMDb solo viene en la ficha: se pide en segundo plano y se guarda 30 días
  const IMR = store.get('imdbr', {}) || {};
  const imdbOf = (g) => { const v = g && IMR[g]; return v && Date.now() - v[1] < 30 * 864e5 ? v[0] : undefined; };
  function it(m, sid) {
    const show = m.type === 'show';
    const leaf = m.leafCount || 0, vleaf = m.viewedLeafCount || 0;
    const local = m.type === 'movie' && VIS.get(m.guid);
    return {
      sid, rk: m.ratingKey, guid: m.guid || `${sid}:${m.ratingKey}`, type: m.type, title: m.title, year: m.year,
      // algún servidor compartido guarda como nota la del público de Rotten Tomatoes (96 % → 9,6): esa no vale como nota de IMDb
      ar: RTA.test(m.audienceRatingImage || '') ? (imdbOf(m.guid) ?? null) : m.audienceRating, rta: RTA.test(m.audienceRatingImage || ''), dur: m.duration, thumb: m.thumb, art: m.art, sec: m.librarySectionTitle || '',
      added: m.addedAt || 0, lv: m.lastViewedAt || (local ? local.at : 0), oaa: m.originallyAvailableAt || '',
      genres: (m.Genre || []).map((g) => g.tag).filter((g) => g && !DROP_GENRES.has(g)),
      seen: show ? leaf > 0 && vleaf >= leaf : (m.viewCount || 0) > 0 || !!local,
      part: show ? vleaf > 0 && vleaf < leaf : (m.viewOffset || 0) > 0 && !(m.viewCount > 0) && !local,
      dir: (m.Director || []).map((g) => g.tag), cast: (m.Role || []).slice(0, 4).map((g) => g.tag),
      prog: show ? (leaf ? vleaf / leaf : 0) : (m.viewOffset && m.duration ? m.viewOffset / m.duration : 0),
      k4: (m.Media || []).some((x) => x.videoResolution === '4k') || /4k/i.test(m.librarySectionTitle || ''),
      q: calidad(m),
      ts: m.titleSort || m.title || '', off: m.viewOffset || 0, gg: m.grandparentGuid,
      gp: m.grandparentRatingKey, gpTitle: m.grandparentTitle, gpThumb: m.grandparentThumb, epi: m.type === 'episode' ? (m.parentIndex != null && m.index != null ? `T${m.parentIndex} · E${m.index}` : m.title || '') : '',
    };
  }
  // la misma película en varias bibliotecas (p. ej. General y 4K) se junta en una
  function uniq(list) {
    const map = new Map();
    for (const x of list) {
      const k = x.guid;
      const cur = map.get(k);
      if (!cur) { map.set(k, { ...x, vers: [x] }); continue; }
      cur.vers.push(x);
      cur.seen = cur.seen || x.seen;
      const ar = cur.ar ?? x.ar;
      if (cur.k4 && !x.k4) Object.assign(cur, { ...x, vers: cur.vers, seen: cur.seen, k4: true });
      else cur.k4 = cur.k4 || x.k4;
      cur.ar = ar; cur.rta = cur.ar == null && (cur.rta || x.rta);
      cur.q = [cur.q, x.q].sort((a, b) => (QR[b] || 0) - (QR[a] || 0))[0] || '';
      if (cur.k4) cur.q = '4K';
    }
    return [...map.values()];
  }
  async function fetchList(sid, path, size = 40, start = 0) {
    const r = await P.api(sid, `${path}${path.includes('?') ? '&' : '?'}X-Plex-Container-Start=${start}&X-Plex-Container-Size=${size}`);
    const mc = r.MediaContainer || {};
    // si la lista filtra u ordena por nota, la de Rotten Tomatoes la descoloca: esas copias fuera
    const porNota = /audienceRating/.test(path);
    return { items: (mc.Metadata || []).filter((m) => !HIDE_SECTIONS.test(m.librarySectionTitle || '')).map((m) => it(m, sid)).filter((x) => !(porNota && x.rta)), total: mc.totalSize ?? mc.size ?? 0, n: (mc.Metadata || []).length };
  }
  let fallos = 0;   // cuántas consultas han fallado: así no se cambia una lista buena guardada por otra a medias
  // lo que dé un servidor en ese tiempo; si no contesta, se sigue sin él
  const pide = (sid, path, size, ms = 9000) => aTiempo(fetchList(sid, path, size), ms, null).then((r) => { if (r) return r; fallos++; return { items: [] }; });
  async function across(path, size = 40, servers = live()) {
    const rs = await Promise.all(servers.map((s) => pide(s.id, path, size)));
    return uniq(rs.flatMap((r) => r.items));
  }
  // Lo mismo, pero solo en las dos bibliotecas principales de cada servidor: preguntar a todas a la vez (/library/all) le cuesta
  // 15 s a un servidor con muchas; a la suya, menos de 1. Y a un servidor atascado no se le espera más de 7 s.
  const APARTE = /docu|sport|deporte|ppv|cams|bollywood|internat|internac|4k|uhd|remux|concert|concierto|music|música/i;
  async function principales(type, q, size) {
    const secs = live().flatMap((s) => { const l = visibleSecs(type).filter((x) => x.sid === s.id).sort((a, b) => b.size - a.size), b = l.filter((x) => !APARTE.test(x.title)); return (b.length ? b : l).slice(0, 2); });
    const rs = await Promise.all(secs.map((x) => pide(x.sid, `/library/sections/${x.key}/all?type=${type === 'show' ? 2 : 1}${q}`, size, 7000)));
    return uniq(rs.flatMap((r) => r.items));
  }
  const fresh = (list, n) => list.filter((x) => !x.seen && !S.nope.has(x.guid)).slice(0, n);
  // marcar como vista: en todas las copias que haya en tus servidores (General, 4K…)
  async function setSeen(x, on) {
    let vers = [{ sid: x.sid, rk: x.rk }];
    if (String(x.guid).startsWith('plex://')) {
      const rs = await Promise.all(live().map((s) => fetchList(s.id, `/library/all?guid=${encodeURIComponent(x.guid)}`, 20).catch(() => ({ items: [] }))));
      for (const v of rs.flatMap((r) => r.items)) if (!vers.some((o) => o.sid === v.sid && String(o.rk) === String(v.rk))) vers.push({ sid: v.sid, rk: v.rk });
    }
    const done = await Promise.allSettled(vers.map((v) => P.scrobble(v.sid, v.rk, on)));
    const ok = done.filter((d) => d.status === 'fulfilled').length;
    if (on && ok < vers.length) VIS.set(x.guid, { guid: x.guid, title: x.title, at: Math.floor(Date.now() / 1000), sid: x.sid, rk: x.rk });
    if (!on) { if (!ok && !VIS.has(x.guid)) throw new Error('Plex no ha dejado cambiarla'); VIS.delete(x.guid); }
    saveVis(); TASTE = null;
    apuntaVista(x.guid, on); paintSeen(x.guid, on);
    return ok > 0;
  }
  function paintSeen(guid, on) {
    $$('.card, .pick').forEach((c) => {
      if (c.dataset.guid !== guid) return;
      const po = c.querySelector('.poster'); if (!po) return;
      po.querySelectorAll('.flag.seen, .flag.part, .prog').forEach((e) => e.remove());
      const mk = c.querySelector('.qv, .mk');
      if (mk) { mk.classList.toggle('on', on); mk.title = on ? 'Quitar de vistas' : 'Marcar como vista'; mk.setAttribute('aria-label', mk.title); }
      else if (on) po.insertAdjacentHTML('beforeend', `<span class="flag seen">${ico('check')}Vista</span>`);
    });
  }
  const byRating = (a, b) => (b.ar || 0) - (a.ar || 0);
  // «película de verdad»: fuera documentales, conciertos, stand-up, deporte y cosas de menos de una hora
  const NO_CINE_G = /docu|concert|concierto|music|música|stand-up|comedy special|sport|deporte|reality|short|corto/i;
  const NO_CINE_S = /docu|sport|deporte|concert|concierto|music|música|stand.?up|cams|ppv|bollywood|international|internacional|tv show|series/i;
  const cine = (x) => x.type === 'movie' && !x.genres.some((g) => NO_CINE_G.test(g)) && !NO_CINE_S.test(x.sec || '') && !(x.dur && x.dur < 60 * 6e4);

  async function genresOf(sec) {
    const id = secId(sec);
    if (!GENRES.has(id)) {
      const r = await P.api(sec.sid, `/library/sections/${sec.key}/genre`).catch(() => null);
      GENRES.set(id, (r?.MediaContainer?.Directory || []).filter((g) => !DROP_GENRES.has(g.title)).map((g) => ({ id: g.key, name: g.title })));
    }
    return GENRES.get(id);
  }
  // ---------- piezas de interfaz ----------
  const I = {
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    film: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    nope: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1.2" fill="currentColor"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/><circle cx="15" cy="9" r="1.2" fill="currentColor"/><circle cx="9" cy="15" r="1.2" fill="currentColor"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M15 5.5L8.5 12l6.5 6.5"/>',
    sigue: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    plex: '<path d="M8 4h4.5l5 8-5 8H8l5-8z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z"/>',
  };
  const ico = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

  function poster(x, w = 300, h = 450, acts = false) {
    const thumb = x.type === 'episode' ? (x.gpThumb || x.thumb) : x.thumb;
    const src = P.img(x.sid, thumb, w, h);
    return `<span class="poster">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : ''}<span class="ph">${esc(x.type === 'episode' ? x.gpTitle : x.title)}</span>`
      + (acts ? qaBtns(x) : `${x.seen ? `<span class="flag seen">${ico('check')}Vista</span>` : x.part ? '<span class="flag part">A medias</span>' : ''}`
      + `${x.k4 ? '<span class="flag k4">4K</span>' : ''}`
      + `${FAV.has(x.guid) ? `<span class="flag fav">${ico('heart')}</span>` : ''}`)
      + `${x.part && x.prog ? `<span class="prog"><b style="width:${Math.round(x.prog * 100)}%"></b></span>` : ''}</span>`;
  }
  function qaBtns(x) {
    const fav = FAV.has(x.guid), canFav = String(x.guid).startsWith('plex://') && x.type !== 'episode';
    return (canFav ? `<span class="qa fav${fav ? ' on' : ''}" role="button" data-act="fav" data-guid="${esc(x.guid)}" data-ftitle="${esc(x.title)}" data-ftype="${esc(x.type)}" data-fyear="${esc(x.year || '')}" title="${fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}" aria-label="${fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}">${ico('heart')}</span>` : '')
      + (x.type === 'movie' && !x.falta ? `<span class="qa qv${x.seen ? ' on' : ''}" role="button" data-act="mark" title="${x.seen ? 'Quitar de vistas' : 'Marcar como vista'}" aria-label="${x.seen ? 'Quitar de vistas' : 'Marcar como vista'}">${ico('check')}</span>` : '');
  }
  // lo que no está en ninguna biblioteca: su ficha se abre igual, con los datos públicos de Plex
  const FUERA = 'cine', idFuera = (g) => String(g).split('/').pop(), cartelJW = (x) => `https://images.justwatch.com${x.cartel}`;
  const GEN_ES = { Action: 'Acción', Adventure: 'Aventura', Animation: 'Animación', Biography: 'Biografía', Children: 'Infantil', Comedy: 'Comedia', Crime: 'Crimen', Documentary: 'Documental', Drama: 'Drama', Family: 'Familiar', Fantasy: 'Fantasía', History: 'Historia', Horror: 'Terror', Music: 'Música', Musical: 'Musical', Mystery: 'Misterio', Romance: 'Romance', 'Sci-Fi': 'Ciencia ficción', 'Science Fiction': 'Ciencia ficción', Short: 'Corto', Sport: 'Deporte', Suspense: 'Suspense', Thriller: 'Thriller', War: 'Bélica' };
  async function datosFuera(id) {
    const l = [...PUESTA].filter(([k]) => k.startsWith('cine-')).flatMap(([, g]) => g.l).find((x) => x.falta && idFuera(x.guid) === id);
    const m = id.startsWith('jw:') ? (l && { guid: l.guid, type: 'movie', title: l.title, year: l.year, originallyAvailableAt: l.oaa }) : await P.ficha(id);
    if (!m) throw new Error('No encuentro sus datos');
    return { ...m, thumb: m.thumb || (l?.cartel ? cartelJW(l) : ''), Genre: (m.Genre || []).map((g) => ({ ...g, tag: GEN_ES[g.tag] || g.tag })), enCines: !!l };
  }
  function card(x, rank) {
    if (x.falta) return `<button class="card falta" data-sid="${FUERA}" data-rk="${esc(idFuera(x.guid))}" data-guid="${esc(x.guid)}" title="${esc(x.title)}"><span class="poster">${x.cartel ? `<img src="${esc(cartelJW(x))}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : ''}<span class="ph">${esc(x.title)}</span>${qaBtns(x)}</span><span class="ct">${esc(x.title)}</span><span class="cm"><span>${x.year || ''}</span><span class="q">En cines</span></span></button>`;
    const title = x.type === 'episode' ? x.gpTitle : x.title;
    const meta = x.type === 'episode' ? `<span>${esc(x.epi)}</span>` : `${x.year ? `<span>${x.year}</span>` : ''}${x.ar ? `<span class="r">${n1(x.ar)}</span>` : ''}${x.q ? `<span class="q${x.q === '4K' ? ' k' : ''}">${x.q}</span>` : ''}`;
    const open = x.type === 'episode' && x.gp ? x.gp : x.rk;
    return `<button class="card${S.nope.has(x.guid) ? ' nope' : ''}"${x.rta && !x.ar && imdbOf(x.guid) === undefined ? ' data-imdb' : ''} data-guid="${esc(x.guid)}" data-sid="${esc(x.sid)}" data-rk="${esc(open)}" title="${esc(title)}">${rank ? `<span class="rank${rank > 9 ? ' two' : ''}">${rank}</span>` : ''}${poster(x, 300, 450, true)}<span class="ct">${esc(title)}</span><span class="cm">${meta}</span>${x.why ? `<span class="why">${esc(x.why)}</span>` : ''}</button>`;
  }
  const rail = (list, ranked) => list.length ? `<div class="rail${ranked ? ' ranked' : ''}">${list.map((x, i) => card(x, ranked ? (x.rank || i + 1) : 0)).join('')}</div>` : '<p class="empty">Nada por aquí todavía.</p>';
  const skRail = () => `<div class="skrail">${'<i></i>'.repeat(9)}</div>`;
  const glue = (t) => String(t).replace(/ · /g, '\u00a0· ');   // el «·» se queda al final de la línea, nunca la empieza
  const tile = (id, cls, title, sub, btn, body) => `<article class="tile ${cls}" id="${id}"><div class="th"><h3>${title}${sub ? `<small>${glue(sub)}</small>` : ''}</h3>${btn || ''}</div>${body}</article>`;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3200); }
  const fill = (id, html, sub) => { const el = document.getElementById(id); if (!el) return; const body = el.querySelector('.body'); if (body) body.innerHTML = html; if (sub != null) { const sm = el.querySelector('h3 small'); if (sm) sm.textContent = glue(sub); } };
  const hideTile = (id) => document.getElementById(id)?.remove();

  // Películas y Series AAA: selección revisada a mano (data/aaa.json, identificadores de Plex); las etiquetas de Plex no sirven para esto
  let aaaList = null;
  async function aaaItems(type) {
    aaaList = aaaList || fetch('data/aaa.json').then((r) => { if (!r.ok) throw new Error(`lista ${r.status}`); return r.json(); }).catch((e) => { aaaList = null; throw e; });
    const ids = (await aaaList)[type] || [], trozos = [];
    for (let i = 0; i < ids.length; i += 50) trozos.push(ids.slice(i, i + 50).map((x) => `plex://${type}/${x}`).join(','));
    const rs = await Promise.all(trozos.map((t) => across(`/library/all?type=${type === 'show' ? 2 : 1}&guid=${encodeURIComponent(t)}`, 300)));
    return uniq(rs.flat()).filter((x) => !S.nope.has(x.guid)).sort((a, b) => (b.year || 0) - (a.year || 0));
  }
  // Lo más popular en España según JustWatch (lo que más se consulta esta semana), cruzado con tus bibliotecas.
  // JustWatch da los ids de IMDb/TMDB; Plex los traduce a su identificador y con él se busca en tus servidores.
  const JW_Q = 'query GetPopularTitles($country: Country!, $first: Int!, $filter: TitleFilter, $language: Language!) { popularTitles(country: $country, first: $first, filter: $filter) { edges { node { content(country: $country, language: $language) { title originalReleaseYear externalIds { imdbId tmdbId } } } } } }';
  async function jwPopular(type, first = 60) {
    const k = `jw.${type}`, c = store.get(k, null);
    if (c && Date.now() - c.at < 6 * 36e5) return c.list;
    // la lista la deja cada mañana GitHub Actions en data/popular.json (JustWatch no deja preguntarle desde otra web)
    try {
      const d = await fetch(`data/popular.json?d=${new Date().toISOString().slice(0, 13)}`).then((x) => (x.ok ? x.json() : null));
      const l = d?.[type];
      if (l?.length) { store.set(k, { at: Date.now(), list: l }); return l; }
    } catch { /* sigue: preguntamos a JustWatch directamente */ }
    const r = await fetch('https://apis.justwatch.com/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operationName: 'GetPopularTitles', query: JW_Q, variables: { country: 'ES', language: 'es', first, filter: { objectTypes: [type === 'show' ? 'SHOW' : 'MOVIE'] } } }),
    }).then((x) => { if (!x.ok) throw new Error(`JustWatch ${x.status}`); return x.json(); });
    const list = (r.data?.popularTitles?.edges || []).map((e, i) => {
      const c2 = e.node?.content || {};
      return { rank: i + 1, title: c2.title, year: c2.originalReleaseYear, imdb: c2.externalIds?.imdbId, tmdb: c2.externalIds?.tmdbId };
    });
    if (list.length) store.set(k, { at: Date.now(), list });
    return list;
  }
  // lo mismo, plataforma a plataforma: también viene en data/popular.json
  const PLATS = [['nfx', 'Netflix'], ['mxx', 'HBO Max'], ['prv', 'Prime Video'], ['dnp', 'Disney+'], ['mp9', 'Movistar Plus+'], ['atp', 'Apple TV'], ['sst', 'SkyShowtime'], ['fil', 'Filmin']];
  // título de una lista: si es de un portal, acaba con su logo
  const titulo = (lista, n) => {
    const p = PLATS.find(([k]) => lista === `plat-${k}`);
    return p && n.endsWith(p[1]) ? `${esc(n.slice(0, -p[1].length))}<span class="plogo p-${p[0]}"><img src="logos/${p[0]}.svg" alt="${esc(p[1])}"></span>` : esc(n);
  };
  let platData = null, platGen = 0;
  async function ranking() {
    if (!platData || Date.now() - platData.at > 6 * 36e5) {
      const r = await fetch(`data/popular.json?d=${new Date().toISOString().slice(0, 13)}`);
      if (!r.ok) throw new Error(`ranking ${r.status}`);
      platData = { at: Date.now(), d: await r.json() };
    }
    return platData.d;
  }
  const jwPlat = async (p, type) => (await ranking()).plat?.[p]?.[type] || [];
  // En cartelera: salen todas, también las que aún no están en tus bibliotecas
  async function cartelera(pais) {
    const list = (await ranking()).cine?.[pais] || [], { guids, byG } = await cruza(list, 'movie');
    return list.map((x, k) => {
      const f = byG.get(guids[k]);
      return f ? { ...f, rank: x.rank } : { falta: 1, guid: guids[k] || `jw:${x.imdb || x.tmdb}`, type: 'movie', title: x.title, ts: x.title, year: x.year, oaa: x.date, added: 0, rank: x.rank, cartel: x.img, genres: [], vers: [], seen: false };
    });
  }
  async function cruza(list, type) {
    const guids = new Array(list.length);
    let i = 0;
    await Promise.all(Array.from({ length: 8 }, async () => { while (i < list.length) { const k = i++; guids[k] = await P.plexGuid(list[k], type).catch(() => null); } }));
    const want = [...new Set(guids.filter(Boolean))];
    const found = want.length ? await across(`/library/all?guid=${encodeURIComponent(want.join(','))}`, 200) : [];
    return { guids, byG: new Map(found.map((x) => [x.guid, x])) };
  }
  async function popular(type, n, from) {
    const list = from || await jwPopular(type, 60), { guids, byG } = await cruza(list, type);
    return list.map((x, k) => { const f = byG.get(guids[k]); return f && f.type === type ? { ...f, rank: x.rank } : null; })
      .filter(Boolean).filter((x) => !S.nope.has(x.guid)).slice(0, n);
  }

  // tendencias de Plex Discover que existen en tus bibliotecas, en su orden
  async function trending(hub, n) {
    const d = await P.discover(hub, 80);
    const guids = d.map((x) => x.guid).filter(Boolean);
    if (!guids.length) return [];
    const found = await across(`/library/all?guid=${encodeURIComponent(guids.join(','))}`, 300);
    const byG = new Map(found.map((x) => [x.guid, x]));
    return d.map((x) => byG.get(x.guid)).filter(Boolean).filter((x) => !S.nope.has(x.guid)).slice(0, n);
  }

  // favoritos: tu lista de Plex, cruzada con tus bibliotecas (en el orden de la lista)
  async function loadFavs(force = false) {
    if (favLoaded && !force) return FAV;
    const list = await P.watchlist();
    FAV = new Map(list.map((x) => [x.guid, x]));
    store.set('favs', list);
    favLoaded = true;
    return FAV;
  }
  async function favorites() {
    await loadFavs();
    const list = [...FAV.values()];
    if (!list.length) return { avail: [], missing: [] };
    const found = [];
    for (let i = 0; i < list.length; i += 60) {
      const guids = list.slice(i, i + 60).map((x) => x.guid);
      found.push(...await across(`/library/all?guid=${encodeURIComponent(guids.join(','))}`, 200));
    }
    const byG = new Map(uniq(found).map((x) => [x.guid, x]));
    return { avail: list.map((x) => byG.get(x.guid)).filter(Boolean), missing: list.filter((x) => !byG.has(x.guid)) };
  }
  let favGen = 0;
  async function renderFav() {
    const gen = ++favGen;
    const app = $('#app');
    const ft = S.favType || 'all';
    app.innerHTML = `<section class="tile filters"><div class="fila"><div class="chips uno" data-barra="favtype">${[['all', 'Todo'], ['movie', 'Películas'], ['show', 'Series']].map(([k, l]) => `<button class="chip${ft === k ? ' on' : ''}" data-favtype="${k}">${l}</button>`).join('')}</div><button class="chip${S.favUnw ? ' on' : ''}" data-favunw="1">Sin ver</button></div></section>
      <section class="tile list-tile"><div class="th"><h3>En tus bibliotecas<small id="favCount">Cargando…</small></h3></div><div class="grid" id="favGrid"></div></section>
      <section class="tile list-tile" id="favMissT" hidden><div class="th"><h3>Aún no están en tus bibliotecas<small>Siguen en tu lista de Plex: te avisarán cuando lleguen</small></h3></div><div class="grid" id="favMiss"></div></section>`;
    app.classList.remove('anim');
    try {
      await loadFavs(true);
      const { avail, missing } = await favorites();
      if (gen !== favGen || S.view !== 'fav') return;
      const okT = (x) => ft === 'all' || x.type === ft;
      const a = avail.filter(okT).filter((x) => !S.favUnw || !x.seen);
      const m = missing.filter(okT);
      $('#favGrid').innerHTML = a.length ? a.map((x) => card(x)).join('') : '<p class="empty">Nada por aquí con este filtro.</p>';
      $('#favCount').textContent = `${a.length} ${a.length === 1 ? 'título' : 'títulos'}${S.favUnw ? ' sin ver' : ''}`;
      if (m.length) {
        $('#favMissT').hidden = false;
        $('#favMiss').innerHTML = m.map((x) => `<button class="card" data-sid="${FUERA}" data-rk="${esc(idFuera(x.guid))}" data-guid="${esc(x.guid)}"><span class="poster">${x.thumb ? `<img src="${esc(x.thumb)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()">` : ''}<span class="ph">${esc(x.title)}</span><span class="flag fav">${ico('heart')}</span></span><span class="ct">${esc(x.title)}</span><span class="cm">${x.year ? `<span>${x.year}</span>` : ''}<span>${x.type === 'show' ? 'Serie' : 'Película'}</span></span></button>`).join('');
      }
    } catch (e) { $('#favCount').textContent = `No se pudo cargar: ${e.message}`; }
  }

  // «Para ti»: juntamos las similares de lo último que has visto y puntuamos por coincidencias
  async function recentWatched() {
    const [m, s] = await Promise.all([
      across('/library/all?type=1&lastViewedAt>>=1&sort=lastViewedAt:desc', 15),
      across('/library/all?type=2&lastViewedAt>>=1&sort=lastViewedAt:desc', 10),
    ]);
    return [...m, ...s].sort((a, b) => b.lv - a.lv);
  }
  // Todas tus películas vistas (Plex + las apuntadas aquí), de la más reciente a la más antigua
  async function seenMovies(max = 3000) {
    const out = [];
    await Promise.all(live().map(async (s) => {
      for (let st = 0; st < max; st += 300) {
        const r = await aTiempo(fetchList(s.id, '/library/all?type=1&unwatched=0&sort=lastViewedAt:desc', 300, st), 9000, null); if (!r) { fallos++; break; }
        out.push(...r.items);
        if (!r.items.length || st + 300 >= r.total) break;
      }
    }));
    const got = new Set(out.map((x) => x.guid));
    const extra = [...VIS.keys()].filter((g) => !got.has(g));
    for (let i = 0; i < extra.length; i += 60) out.push(...await across(`/library/all?guid=${encodeURIComponent(extra.slice(i, i + 60).join(','))}`, 200));
    return uniq(out.filter((x) => x.seen)).sort((a, b) => b.lv - a.lv);
  }

  // Tus gustos: géneros, directores, reparto y épocas. Suma lo visto (más lo reciente) y tus favoritos; resta lo descartado.
  let TASTE = null;
  function taste() {
    if (!TASTE || Date.now() - TASTE.at > 15 * 60e3) {
      const p = buildTaste(); TASTE = { at: Date.now(), p };
      p.catch(() => { if (TASTE?.p === p) TASTE = null; });
    }
    return TASTE.p;
  }
  const aTiempo = (p, ms, si) => Promise.race([p.catch(() => si), new Promise((r) => setTimeout(r, ms, si))]);
  // Muestra de la videoteca: qué géneros y épocas son «lo normal» en ella. Casi no cambia:
  // se guarda una semana y, si aún no está, no se la espera más de 3 s
  function muestra() {
    const g = store.get('muestra', null);
    const pide = () => principales('movie', '&sort=random', 100).then((l) => {
      const m = l.map((x) => ({ genres: x.genres, year: x.year }));
      if (m.length > 40) store.set('muestra', { at: Date.now(), l: m });
      return m;
    });
    if (!g?.l?.length) return aTiempo(pide(), 3000, []);
    if (Date.now() - g.at > 7 * 864e5) setTimeout(() => pide().catch(() => {}), 8000);
    return Promise.resolve(g.l);
  }
  async function buildTaste() {
    const byGuids = async (l) => { const o = []; for (let i = 0; i < l.length; i += 60) o.push(...await across(`/library/all?guid=${encodeURIComponent(l.slice(i, i + 60).join(','))}`, 200)); return o; };
    const plexG = (l) => l.filter((g) => String(g).startsWith('plex://'));
    const [seen, shows, favs, bad, base] = await Promise.all([
      seenMovies(600).catch(() => []),
      across('/library/all?type=2&lastViewedAt>>=1&sort=lastViewedAt:desc', 40),
      loadFavs().then((f) => byGuids(plexG([...f.keys()]).slice(0, 180))).catch(() => []),
      byGuids(plexG([...S.nope]).slice(-180)).catch(() => []),
      muestra(),
    ]);
    const T = { g: new Map(), d: new Map(), a: new Map(), dec: new Map(), bg: new Map(), bdec: new Map(), n: 0, bn: 0, seen, shows };
    const add = (m, k, w) => m.set(k, (m.get(k) || 0) + w);
    const learn = (x, w) => {
      x.genres.forEach((g) => add(T.g, g, w)); x.dir.forEach((k) => add(T.d, k, w)); x.cast.forEach((k) => add(T.a, k, w));
      if (x.year) add(T.dec, Math.floor(x.year / 10), w);
      T.n += w;
    };
    const now = Date.now() / 1000;
    for (const x of [...seen, ...shows]) learn(x, 0.4 + 0.6 * Math.exp(-Math.max(0, now - x.lv) / (200 * 86400)));
    const had = new Set([...seen, ...shows].map((x) => x.guid));
    favs.filter((x) => !had.has(x.guid)).forEach((x) => learn(x, 0.7));
    const pos = T.n;
    bad.forEach((x) => learn(x, -0.6));
    T.n = Math.max(1, pos);
    base.forEach((x) => { x.genres.forEach((g) => add(T.bg, g, 1)); if (x.year) add(T.bdec, Math.floor(x.year / 10), 1); T.bn++; });
    return T;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // cuánto más (o menos) ves algo de lo que tocaría por lo que hay en la videoteca: >0 te gusta, <0 lo evitas
  const lift = (T, m, bm, k) => clamp(Math.log2((Math.max(0, m.get(k) || 0) / T.n + 0.04) / ((bm.get(k) || 0) / Math.max(1, T.bn) + 0.04)), -2, 2);
  function affinity(T, x) {
    const trust = clamp(T.n / 15, 0.15, 1);       // con poco visto, mandan la nota y las parecidas
    const gs = x.genres.map((g) => [lift(T, T.g, T.bg, g), g]).sort((a, b) => b[0] - a[0]);
    const gAvg = gs.length ? gs.reduce((n, [v]) => n + v, 0) / gs.length : 0;
    const best = (m, l) => l.map((k) => [m.get(k) || 0, k]).sort((a, b) => b[0] - a[0])[0] || [0, ''];
    const [dv, dk] = best(T.d, x.dir), [av, ak] = best(T.a, x.cast);
    const dec = x.year ? lift(T, T.dec, T.bdec, Math.floor(x.year / 10)) : 0;
    const note = x.ar ? clamp((x.ar - 6.6) / 1.4, -1.5, 1.2) : -0.3;
    const worst = Math.min(0, ...x.dir.map((k) => T.d.get(k) || 0));
    return {
      v: trust * (0.9 * gAvg + 0.25 * dec + 0.9 * clamp(dv / 1.5, 0, 1.2) + 0.5 * clamp((av - 0.6) / 2, 0, 1) + 0.6 * worst) + 0.7 * note,
      why: dv >= 0.8 ? `De ${dk}` : av >= 1.6 ? `Con ${ak}` : gs[0] && gs[0][0] >= 0.6 && T.n >= 5 ? `Ves mucho: ${gs[0][1]}` : '',
    };
  }
  // elige de mejor a peor, pero sin repetir siempre el mismo género, director o motivo
  function variety(list, n) {
    const left = list.slice(), out = [], used = new Map();
    const keys = (x) => [x.genres[0] && `g${x.genres[0]}`, ...x.dir.slice(0, 1).map((d) => `d${d}`), x.seed && `s${x.seed}`].filter(Boolean);
    while (left.length && out.length < n) {
      let bi = 0, bv = -Infinity;
      for (let i = 0; i < Math.min(left.length, 90); i++) {
        const v = left[i].sc - keys(left[i]).reduce((t, k) => t + (used.get(k) || 0) * (k[0] === 'd' ? 0.6 : 0.14), 0);
        if (v > bv) { bv = v; bi = i; }
      }
      const [x] = left.splice(bi, 1);
      keys(x).forEach((k) => used.set(k, (used.get(k) || 0) + 1));
      out.push(x);
    }
    return out;
  }
  const PAREC = new Map();
  function parecidas(b) {
    const k = `${b.sid}|${b.rk}`;
    if (!PAREC.has(k)) { const p = fetchList(b.sid, `/library/metadata/${b.rk}/similar`, 30); PAREC.set(k, p); p.catch(() => PAREC.delete(k)); }
    return aTiempo(PAREC.get(k), 8000, { items: [] });
  }
  // los géneros que más ves para lo que hay en la videoteca
  const gustos = (T) => [...T.g.keys()].map((g) => [lift(T, T.g, T.bg, g) * Math.sqrt(Math.max(0, T.g.get(g))), g]).sort((a, b) => b[0] - a[0]).filter((r) => r[0] > 0).slice(0, 4).map((r) => r[1]);
  async function forYou(cuantas = 30, t = 'all') {
    const ty = t === 'show' ? 'show' : 'movie', num = t === 'show' ? 2 : 1;   // con «Series», también se buscan series de tus géneros
    const [T, because] = await Promise.all([taste(), recentWatched()]);
    if (!T.seen.length && !T.shows.length) {
      const list = await principales(ty, '&unwatched=1&audienceRating>>=7.5&audienceRating<<=9.3&sort=random', t === 'all' ? 40 : 90);
      return { items: fresh(list, cuantas).sort(byRating), because: [] };
    }
    // de qué partir: lo último que has visto y, para no encasillarse, algunas más antiguas al azar
    const old = T.seen.slice(10).map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).slice(0, 4).map((r) => r[1]);
    const seeds = uniq([...because.slice(0, 8), ...old]);
    const sims = await Promise.all(seeds.map(parecidas));
    const pool = new Map(), sim = new Map();
    sims.forEach((r, i) => r.items.forEach((x, j) => {
      const w = (1 - Math.min(i, 10) * 0.05) * (1 - j / 45);
      const cur = sim.get(x.guid) || { v: 0, top: 0, seed: '' };
      cur.v += w; if (w > cur.top) { cur.top = w; cur.seed = seeds[i].title; }
      sim.set(x.guid, cur);
      if (!pool.has(x.guid)) pool.set(x.guid, x);
    }));
    // y buenas películas de tus géneros favoritos, aunque no se parezcan a nada concreto
    const liked = gustos(T);
    await Promise.all(live().map(async (s) => {
      const sec = visibleSecs(ty).filter((x) => x.sid === s.id).sort((a, b) => b.size - a.size)[0]; if (!sec) return;
      const gl = await genresOf(sec);
      await Promise.all(liked.map(async (name) => {
        const g = gl.find((x) => x.name === name); if (!g) return;
        const r = await aTiempo(fetchList(s.id, `/library/sections/${sec.key}/all?type=${num}&unwatched=1&audienceRating>>=6.8&audienceRating<<=9.3&genre=${g.id}&sort=random`, 40), 5000, { items: [] });
        r.items.forEach((x) => { if (!pool.has(x.guid)) pool.set(x.guid, x); });
      }));
    }));
    const seen = new Set([...T.seen, ...T.shows].map((x) => x.guid));
    const items = uniq([...pool.values()]).filter((x) => (t === 'all' || x.type === t) && !x.seen && !x.part && !seen.has(x.guid) && !S.nope.has(x.guid) && !FAV.has(x.guid)).map((x) => {
      const a = affinity(T, x), m = sim.get(x.guid);
      return { ...x, sc: a.v + (m ? 1.5 * Math.min(1.6, m.v) : 0), seed: m?.seed || '', why: m && m.top > 0.55 ? `Como «${m.seed}»` : a.why || (m ? `Como «${m.seed}»` : '') };
    }).sort((a, b) => b.sc - a.sc);
    return { items: variety(items, cuantas), because };
  }

  // ---------- vistas ----------
  let seenGen = 0, SEENL = [];
  const SEEN_SORT = [['lv', 'Últimas vistas'], ['title', 'Título'], ['ar', 'Mejor valoradas'], ['year', 'Más nuevas']];
  S.sv = { q: '', g: '', sort: 'lv', n: 120 };
  async function renderSeen() {
    const gen = ++seenGen, app = $('#app');
    S.sv = { ...S.sv, q: '', g: '', n: 120 };
    app.innerHTML = `<section class="tile filters"><div class="sbox vq">${ico('search')}<input id="vq" type="search" placeholder="Buscar entre tus vistas" autocomplete="off" enterkeyhint="search"></div><div class="sels" id="svSel"></div></section>
      <section class="tile list-tile"><div class="th"><h3>Películas vistas<small id="svCount">Cargando…</small></h3></div><div class="grid" id="svGrid"></div><div class="loadmore" id="svMore"></div></section>
      ${tile('t-stats', 'stats', 'Tu videoteca', '', '', '<div class="body"><div class="skel"></div></div>')}`;
    statsHtml().then((h) => { if (gen === seenGen) fill('t-stats', h); }).catch(() => hideTile('t-stats'));
    app.classList.remove('anim');
    try {
      const l = await seenMovies();
      if (gen !== seenGen || S.view !== 'seen') return;
      SEENL = l; paintSeenList();
    } catch (e) { if (gen === seenGen && $('#svCount')) $('#svCount').textContent = `No se pudo cargar: ${e.message}`; }
  }
  const plain = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function paintSeenList() {
    if (!$('#svGrid')) return;
    const v = S.sv, cnt = new Map();
    SEENL.forEach((x) => x.genres.forEach((g) => cnt.set(g, (cnt.get(g) || 0) + 1)));
    const gens = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 14);
    const foco = document.activeElement?.dataset?.sv;
    $('#svSel').innerHTML = [['sort', 'Orden', SEEN_SORT, v.sort, v.sort !== 'lv'], ['g', 'Género', [['', 'Todos'], ...gens.map(([g, n]) => [g, `${g} (${n})`])], v.g, !!v.g]].map(([id, n, l, val, on]) => selec(id, n, l, val, on).replace('data-sel', 'data-sv')).join('');
    if (foco) $(`[data-sv="${foco}"]`)?.focus({ preventScroll: true });
    const q = plain(v.q.trim());
    const l = SEENL.filter((x) => (!v.g || x.genres.includes(v.g)) && (!q || plain(`${x.title} ${x.year} ${x.dir.join(' ')} ${x.cast.join(' ')}`).includes(q)));
    l.sort(v.sort === 'title' ? (a, b) => a.title.localeCompare(b.title, 'es') : v.sort === 'ar' ? byRating : v.sort === 'year' ? (a, b) => (b.year || 0) - (a.year || 0) : (a, b) => b.lv - a.lv);
    $('#svGrid').innerHTML = l.slice(0, v.n).map((x) => card(x)).join('');
    $('#svCount').textContent = `${num(l.length)} ${l.length === 1 ? 'película' : 'películas'}`;
    $('#svMore').innerHTML = l.length > v.n ? '<button class="more" data-act="svmore">Ver más</button>' : l.length ? '' : SEENL.length ? 'Ninguna con este filtro.' : 'Aún no has marcado ninguna. Toca ✓ en el cartel de una película para añadirla.';
  }

  async function statsHtml() {
    const mv = visibleSecs('movie'), sh = visibleSecs('show');
    const tot = (l) => l.reduce((n, s) => n + s.size, 0);
    const [seenM, startedS] = await Promise.all([
      Promise.all(live().map((s) => P.api(s.id, '/library/all?type=1&unwatched=0&X-Plex-Container-Start=0&X-Plex-Container-Size=0').then((r) => r.MediaContainer?.totalSize || 0).catch(() => 0))),
      Promise.all(live().map((s) => P.api(s.id, '/library/all?type=2&lastViewedAt>>=1&X-Plex-Container-Start=0&X-Plex-Container-Size=0').then((r) => r.MediaContainer?.totalSize || 0).catch(() => 0))),
    ]);
    const max = Math.max(1, ...[...mv, ...sh].map((s) => s.size));
    const multi = new Set([...mv, ...sh].map((s) => s.sid)).size > 1;
    const libs = [...mv, ...sh].map((s) => `<div class="lib"><span>${esc(s.title)}${multi ? ` · ${esc(s.server)}` : ''}</span><b>${num(s.size)}</b><i><em style="width:${Math.max(2, Math.round(s.size / max * 100))}%"></em></i></div>`).join('');
    return `<div class="big">${num(tot(mv))}<span class="u">películas</span></div>
      <div class="minis"><div class="mini"><small>Series</small><b>${num(tot(sh))}</b></div><div class="mini"><small>Películas vistas</small><b>${num(seenM.reduce((a, b) => a + b, 0))}</b></div><div class="mini"><small>Series empezadas</small><b>${num(startedS.reduce((a, b) => a + b, 0))}</b></div></div>
      <div class="libs">${libs}</div>`;
  }

  // ---------- qué ver: una sola pantalla con lo que tienes a medias, los filtros y los carteles ----------
  const TIPOS = [['all', 'Todo'], ['movie', 'Películas'], ['show', 'Series']];
  const TIT = {
    cat: 'Todo tu catálogo', added: 'Recién añadidas', foryou: 'Para ti', new: 'Estrenos sin ver', gems: 'Joyas sin ver', watch: 'Las más guardadas en Plex', 'pop-es': 'Lo más popular en España', 'cine-es': 'En cartelera en España', 'cine-us': 'En cartelera en EE. UU.', aaa: 'AAA',
    ...Object.fromEntries(PLATS.map(([k, n]) => [`plat-${k}`, `Lo más visto en ${n}`])),
  };
  const QUE = {
    cat: '', added: 'Lo último que ha llegado a tus bibliotecas', foryou: 'Según lo que has visto, tus favoritos y lo que descartas', new: `De ${YEAR - 1} y ${YEAR}, con nota de 6,3 o más`,
    gems: 'Películas con 7,8 o más y series con 8 o más, una selección distinta cada vez', watch: 'Lo que más gente ha añadido a su lista de Plex esta semana', pop: 'Lo más buscado en JustWatch estos días, si está en tus bibliotecas',
    plat: 'Ranking de JustWatch en España, si está en tus bibliotecas', aaa: 'Cine y series eróticas desde 1990', cine: 'Estrenos que siguen en cines. Con «En cines», los que aún no están en tus bibliotecas',
  };
  const VER0 = { t: 'all', lista: '', min: '', g: '', nota: '', sec: '', anio: '', sort: '', unw: '1' };
  const INI = () => ({ ...VER0, lista: 'foryou' });
  const VD = { ...VER0 };      // los filtros de Descubrir; en la portada no hay
  S.v = INI();
  const enLista = () => (S.view === 'inicio' ? S.sub : S.view === 'ver' && !!S.v.lista);
  const conFiltros = () => !!(S.v.min || S.v.g || S.v.nota || S.v.anio || S.v.sec);
  const dos = (t = S.v.t) => (t === 'all' ? ['movie', 'show'] : [t]);
  const mezcla = (ls) => { const o = []; for (let i = 0; ls.some((l) => i < l.length); i++) for (const l of ls) if (i < l.length) o.push(l[i]); return o; };
  const ORDEN = {
    'audienceRating:desc': (a, b) => byRating(a, b), 'addedAt:desc': (a, b) => b.added - a.added,
    'originallyAvailableAt:desc': (a, b) => String(b.oaa || b.year || '').localeCompare(String(a.oaa || a.year || '')), titleSort: (a, b) => a.ts.localeCompare(b.ts, 'es'),
  };
  let verGen = 0, VL = null, io = null;
  const LC = new Map();   // listas ya pedidas (10 min): cambiar un filtro no vuelve a preguntar a Plex
  // Las últimas listas se guardan también en el dispositivo: al abrir se ven al momento y Plex se consulta por detrás
  const GUARDA = { listas: 30, titulos: 90, dias: 14 };
  const claveDe = (lista, t, unw) => (/^(pop|plat|cine|watch|aaa|x-)/.test(lista) ? `${lista}|all|` : `${lista}|${t}|${unw}`);
  const claveCat = () => `cat|${JSON.stringify({ ...S.v, lista: 'cat' })}`;
  const clave = () => (S.v.lista === 'cat' ? claveCat() : claveDe(S.v.lista, S.v.t, S.v.unw));
  const deAzar = (k) => /^(foryou|gems|x-porque|x-gen|x-temp)/.test(k);   // cada cálculo da otra selección: la nueva sale la próxima vez
  const VALE = (k) => (deAzar(k) ? 3 * 36e5 : 10 * 60e3);           // y por eso basta con prepararla cada 3 horas
  const alAzar = () => deAzar(S.v.lista) || S.v.sort === 'random';
  let ULT = store.get('listas', {}) || {}, ultT = 0;
  const PUESTA = new Map();    // lo que hay en pantalla en esta sesión: al volver a una fila, sale lo mismo
  const guardada = (k) => { const g = ULT[k]; return g?.l?.length && Date.now() - g.at < GUARDA.dias * 864e5 ? g : null; };
  const escribe = () => { clearTimeout(ultT); ultT = setTimeout(() => { ultT = 0; store.set('listas', ULT); }, 400); };
  addEventListener('pagehide', () => { if (ultT) { clearTimeout(ultT); ultT = 0; store.set('listas', ULT); } });
  function guarda(k, l, tot) {
    if (!l.length) delete ULT[k];
    else ULT[k] = { at: Date.now(), tot: tot ?? l.length, n: l.n, go: l.go, l: l.slice(0, GUARDA.titulos).map((x) => ({ ...x, vers: (x.vers || []).map((o) => ({ sid: o.sid, rk: o.rk, sec: o.sec })) })) };
    ULT = Object.fromEntries(Object.entries(ULT).sort((a, b) => b[1].at - a[1].at).slice(0, GUARDA.listas));
    escribe();
  }
  // lo que marcas como visto cambia también en lo guardado
  function apuntaVista(guid, on) {
    let hay = false;
    for (const g of [...Object.values(ULT), ...PUESTA.values()]) for (const x of g.l) if (x.guid === guid && x.seen !== on) { x.seen = on; hay = true; }
    if (hay) escribe();
    LC.forEach((c) => c.p.then((l) => l.forEach((x) => { if (x.guid === guid) x.seen = on; })).catch(() => {}));
  }
  function olvida() { clearTimeout(ultT); ultT = 0; LC.clear(); PUESTA.clear(); PAREC.clear(); PORQ = null; ULT = {}; store.set('listas', null); store.set('sigue', null); store.set('muestra', null); }
  function listaDe(lista, t, unw) {
    const k = claveDe(lista, t, unw), c = LC.get(k);
    if (c && Date.now() - c.at < 10 * 60e3) return c;
    const f0 = fallos, e = { at: Date.now() };
    e.p = cargaLista(lista, t, unw).then((l) => {
      const r = uniq2(l).filter((x) => !S.nope.has(x.guid)); r.n = l.n; r.go = l.go;
      if (fallos > f0 && r.length < 0.7 * (guardada(k)?.tot || 1)) { e.medias = true; LC.delete(k); } else guarda(k, r);
      return r;
    });
    LC.set(k, e); e.p.catch(() => LC.delete(k));
    return e;
  }
  const uniq2 = (l) => { const ya = new Set(); return l.filter((x) => !ya.has(x.guid) && ya.add(x.guid)); };
  async function cargaLista(id, t, unw) {
    if (EXTRA[id]) return EXTRA[id]();
    const ty = dos(t), u = unw ? '&unwatched=1' : '', deT = (l) => l.filter((x) => t === 'all' || x.type === t);
    if (id === 'foryou') return deT((await forYou(90, t)).items);
    if (id === 'watch') return deT(await trending('top_watchlisted', 80));
    if (id === 'aaa') return (await Promise.all(ty.map(aaaItems))).flat().sort((a, b) => (b.year || 0) - (a.year || 0));
    if (id.startsWith('pop-')) return mezcla(await Promise.all(ty.map(async (k) => popular(k, 60, await jwPopular(k, 60)))));
    if (id.startsWith('cine-')) return cartelera(id.slice(5));
    if (id.startsWith('plat-')) return mezcla(await Promise.all(ty.map(async (k) => popular(k, 60, await jwPlat(id.slice(5), k)))));
    if (id === 'added') return (await Promise.all(ty.map((k) => principales(k, `${u}&sort=addedAt:desc`, 90)))).flat().filter((x) => x.type === 'show' || cine(x)).sort(ORDEN['addedAt:desc']);
    if (id === 'new') return (await Promise.all(ty.map((k) => principales(k, `${u}&year>>=${YEAR - 1}&audienceRating>>=6.3&sort=originallyAvailableAt:desc`, 90)))).flat().sort(ORDEN['originallyAvailableAt:desc']);
    if (id === 'gems') return mezcla(await Promise.all(ty.map(async (k) => (k === 'show'
      ? (await principales('show', `${u}&audienceRating>>=8&audienceRating<<=9.3&year>>=2008&sort=random`, 60)).filter((x) => !unw || !x.part)
      : (await principales('movie', `${u}&audienceRating>>=7.8&audienceRating<<=9.3&year<<=${YEAR - 2}&sort=random`, 100)).filter(cine)).sort(byRating))));
    return [];
  }
  // filas hechas con tus gustos
  let PORQ = null;
  function porque() {
    if (PORQ && Date.now() - PORQ.at < 10 * 60e3) return PORQ.p;
    const p = (async () => {
      const [T, rec] = await Promise.all([taste(), recentWatched()]);
      const ya = new Set([...T.seen, ...T.shows].map((x) => x.guid)), sem = uniq(rec).slice(0, 8), sims = await Promise.all(sem.map(parecidas)), out = [];
      sem.forEach((b, i) => {
        if (out.length > 1) return;
        const l = uniq(sims[i].items).filter((x) => !x.seen && !x.part && !ya.has(x.guid) && !S.nope.has(x.guid) && !FAV.has(x.guid)).slice(0, 30);
        if (l.length < 5) return;
        l.forEach((x) => ya.add(x.guid));                       // lo de una fila no se repite en la otra
        l.n = `Porque ${b.type === 'show' && !b.seen ? 'ves' : 'has visto'} «${b.title}»`; out.push(l);
      });
      return out;
    })();
    PORQ = { at: Date.now(), p }; p.catch(() => { PORQ = null; });
    return p;
  }
  async function deGenero(i) {
    const T = await taste(), g = T.n > 3 && gustos(T)[i]; if (!g) return [];
    const ya = new Set(T.seen.map((x) => x.guid));
    const rs = await Promise.all(live().map(async (s) => {
      const sec = mayor('movie', s.id), f = sec && (await genresOf(sec)).find((x) => x.name === g);
      return f ? pide(s.id, `/library/sections/${sec.key}/all?type=1&unwatched=1&audienceRating>>=6.8&audienceRating<<=9.3&genre=${f.id}&sort=random`, 60, 8000) : { items: [] };
    }));
    const l = uniq(rs.flatMap((r) => r.items)).filter((x) => !x.seen && !x.part && !ya.has(x.guid) && !FAV.has(x.guid)).map((x) => ({ ...x, sc: affinity(T, x).v + Math.random() * 0.8 })).sort((a, b) => b.sc - a.sc).slice(0, 40);
    l.n = `${g} para ti`; l.go = { lista: 'cat', t: 'movie', g };
    return l;
  }
  const EN_ES = { 'santa’s nice list': 'La lista buena de Santa' };
  const EXTRA = {
    'x-porque1': async () => (await porque())[0] || [], 'x-porque2': async () => (await porque())[1] || [],
    'x-gen1': () => deGenero(0), 'x-gen2': () => deGenero(1), 'x-gen3': () => deGenero(2),
    'x-fav': async () => (await favorites()).avail,
    'x-4k': async () => {
      const rs = await Promise.all(live().map((s) => {
        const sec = visibleSecs('movie').filter((x) => x.sid === s.id && /4k|uhd/i.test(x.title)).sort((a, b) => b.size - a.size)[0];
        return sec ? pide(s.id, `/library/sections/${sec.key}/all?type=1&sort=addedAt:desc`, 90, 7000) : { items: [] };
      }));
      return uniq(rs.flatMap((r) => r.items)).sort(ORDEN['addedAt:desc']);
    },
    // la selección de temporada que Plex pone en su portada (Navidad, Halloween…)
    'x-temp': async () => {
      const rs = await Promise.all(live().map(async (s) => {
        const sec = mayor('movie', s.id); if (!sec) return [];
        const r = await P.api(s.id, `/hubs/promoted?count=30&contentDirectoryID=${sec.key}&pinnedContentDirectoryID=${sec.key}`).catch(() => { fallos++; return {}; });
        return (r.MediaContainer?.Hub || []).filter((h) => /\.curated\./.test(h.hubIdentifier || '') && h.Metadata?.length).map((h) => ({ n: h.title, l: h.Metadata.map((m) => it(m, s.id)) }));
      }));
      const hs = rs.flat(), n = hs[0]?.n, l = uniq(hs.filter((h) => h.n === n).flatMap((h) => h.l));
      l.n = n && (EN_ES[n.toLowerCase().replace("'", '’')] || n);
      return l;
    },
  };
  const enAnio = (x, a) => !a || (a[0] === 'd' ? Math.floor((x.year || 0) / 10) * 10 === +a.slice(1) : x.year === +a.slice(1));
  function pasa(x) {
    const v = S.v, sec = v.sec && SECS.find((s) => secId(s) === v.sec);
    if (x.falta) return v.t !== 'show' && !conFiltros();          // de lo que no está en Plex no se sabe género, nota ni duración
    return (v.t === 'all' || x.type === v.t) && (!v.unw || !x.seen) && (!v.min || !x.dur || x.dur <= v.min * 6e4) && (!v.g || x.genres.includes(v.g))
      && (!v.nota || (x.ar || 0) >= +v.nota) && enAnio(x, v.anio) && (!sec || [x, ...(x.vers || [])].some((o) => o.sid === sec.sid && o.sec === sec.title));
  }
  // el catálogo entero llega por páginas de la biblioteca principal de cada servidor (o de la que elijas), ya mezcladas y en orden
  const mayor = (type, sid) => visibleSecs(type).filter((x) => x.sid === sid).sort((a, b) => b.size - a.size)[0];
  async function fuentes(sort, extra = '') {
    const v = S.v, out = [];
    for (const type of dos()) for (const s of live()) {
      const sec = v.sec ? visibleSecs(type).find((x) => secId(x) === v.sec && x.sid === s.id) : mayor(type, s.id);
      if (!sec) continue;
      const q = [`type=${type === 'show' ? 2 : 1}`, `sort=${sort}`];
      if (v.unw) q.push('unwatched=1');
      if (v.g) { const f = (await genresOf(sec)).find((x) => x.name === v.g); if (!f) continue; q.push(`genre=${f.id}`); }
      if (v.anio) q.push(`${v.anio[0] === 'd' ? 'decade' : 'year'}=${v.anio.slice(1)}`);
      if (v.nota) q.push(`audienceRating>>=${v.nota}`);
      if (v.min && type === 'movie') q.push(`duration<<=${v.min * 6e4}`);
      if (sort === 'audienceRating:desc') {
        q.push('audienceRating<<=9.4');                      // fuera notas infladas por cuatro votos
        if (!v.anio) q.push(`year<<=${YEAR - 1}`);           // y los estrenos de este año, que aún no tienen nota fiable
      }
      out.push({ sid: s.id, path: `/library/sections/${sec.key}/all?${q.join('&')}${extra}`, buf: [], start: 0, total: 0, done: false });
    }
    return out;
  }
  async function masCat(L, n = 60) {
    const out = [], cmp = ORDEN[L.sort];
    for (let vueltas = 0; out.length < n; ) {
      const vac = L.src.filter((s) => !s.buf.length && !s.done);
      if (vac.length) {
        if (++vueltas > 12) break;
        await Promise.all(vac.map(async (s) => {
          try {
            const r = await fetchList(s.sid, s.path, 60, s.start);
            s.total = r.total; s.start += r.n; if (!r.n || s.start >= s.total) s.done = true;
            s.buf.push(...r.items.filter((x) => (!S.v.unw || !x.seen) && (!S.v.min || !x.dur || x.dur <= S.v.min * 6e4)));
          } catch (e) { s.done = true; s.err = e; }
        }));
        if (L.gen !== verGen) return [];
        if (L.src.every((s) => s.err)) throw L.src[0].err;
        continue;
      }
      const c = L.src.filter((s) => s.buf.length); if (!c.length) break;
      const s = cmp ? c.reduce((a, b) => (cmp(b.buf[0], a.buf[0]) < 0 ? b : a)) : c[L.ya.size % c.length], x = s.buf.shift();
      if (!L.ya.has(x.guid)) { L.ya.add(x.guid); out.push(x); }
    }
    return out;
  }

  // ---------- filtros: cuatro a la vista y el resto en «Más filtros» ----------
  const opc = (l, v) => l.map(([k, t]) => (Array.isArray(t) ? `<optgroup label="${esc(k)}">${opc(t, v)}</optgroup>` : `<option value="${esc(k)}"${String(k) === String(v) ? ' selected' : ''}>${esc(t)}</option>`)).join('');
  // cada filtro es una pastilla: dice lo elegido y, encima, el desplegable del móvil
  const selec = (id, n, l, v) => {
    const pl = l.flatMap(([k, t]) => (Array.isArray(t) ? t : [[k, t]])), el = v ? pl.find(([k]) => String(k) === String(v))?.[1] : '';
    return `<label class="sel${v ? ' on' : ''}"><span>${esc(el || n)}</span><select data-sel="${id}" aria-label="${n}">${opc(l, v)}</select></label>`;
  };
  const NOTAS = [['', 'Cualquier nota'], ['6', 'Nota 6 o más'], ['7', 'Nota 7 o más'], ['8', 'Nota 8 o más']];
  const TIEMPOS = [['', 'Dure lo que dure'], ['90', 'Hasta 1 h 30'], ['105', 'Hasta 1 h 45'], ['120', 'Hasta 2 h'], ['150', 'Hasta 2 h 30']];
  const ANIOS = [['', 'Todos los años'], ...Array.from({ length: Math.floor(YEAR / 10) - 191 }, (_, i) => {
    const d = Math.floor(YEAR / 10) * 10 - i * 10;
    return [`Años ${d >= 2000 ? d : String(d).slice(2)}`, [[`d${d}`, `Todos los ${d >= 2000 ? d : String(d).slice(2)}`], ...Array.from({ length: 10 }, (_, j) => d + 9 - j).filter((y) => y <= YEAR).map((y) => [`y${y}`, y])]];
  })];
  function filtros() {
    const el = $('#filt'); if (!el) return;
    const v = S.v, foco = document.activeElement?.dataset?.sel, gs = store.get('gens', {})[v.t] || [], libs = dos().flatMap((t) => visibleSecs(t));
    if (v.g && !gs.includes(v.g)) gs.unshift(v.g);
    const rank = /^(pop|plat)-/.test(v.lista);
    el.innerHTML = `${conFiltros() ? '<button class="sel quita" data-act="limpia">Quitar</button>' : ''}${selec('g', 'Género', [['', 'Todos los géneros'], ...gs.map((g) => [g, g])], v.g)}${selec('nota', 'Nota', NOTAS, v.nota)}${selec('min', 'Duración', TIEMPOS, v.min)}${selec('anio', 'Años', ANIOS, v.anio)}
      ${enLista() ? selec('sort', 'Orden', [['', v.lista === 'cat' ? 'Mejor valoradas' : rank ? 'Por puesto' : 'El de la lista'], ...SORTS.filter(([k]) => v.lista !== 'cat' || k !== 'audienceRating:desc')], v.sort) : ''}
      ${selec('sec', 'Biblioteca', [['', 'Todas las bibliotecas'], ...libs.map((s) => [secId(s), `${s.title} (${num(s.size)})`])], v.sec)}<button class="sel${v.unw ? '' : ' on'}" data-act="vistas" aria-pressed="${!v.unw}">Incluir vistas</button>`;
    if (foco) $(`[data-sel="${foco}"]`)?.focus({ preventScroll: true });
  }
  // los géneros de las bibliotecas principales, juntos; se guardan para que el filtro esté listo al abrir
  async function cargaGeneros() {
    const t = S.v.t, ls = await Promise.all(dos().flatMap((k) => live().map((s) => mayor(k, s.id)).filter(Boolean).map(genresOf)));
    const l = [...new Set(ls.flat().map((g) => g.name))].sort((a, b) => a.localeCompare(b, 'es'));
    if (!l.length) return;
    store.set('gens', { ...store.get('gens', {}), [t]: l });
    if (S.v.t === t && !document.activeElement?.dataset?.sel) filtros();
  }

  const tipos = () => `<div class="chips uno tipos" data-barra="vt">${TIPOS.map(([k, l]) => `<button class="chip${S.v.t === k ? ' on' : ''}" data-vt="${k}" aria-pressed="${S.v.t === k}">${l}</button>`).join('')}</div>`;
  // una lista entera, con sus filtros
  function renderVer(nueva = false) {
    const app = $('#app'), v = S.v, x = v.lista.startsWith('x-');
    app.classList.remove('anim');
    app.innerHTML = `<div id="ver"><div class="lcab"><button class="rbtn big" data-act="atras" aria-label="Volver">${ico('back')}</button><div><h2>${titulo(v.lista, (x && (PUESTA.get(clave()) || guardada(clave()))?.n) || S.tit || TIT[v.lista] || '')}</h2><small id="verQ"></small></div></div>
        ${x ? '' : tipos()}
        <div id="filt" class="sels"></div>
        <div class="cuenta"><b id="verN">Cargando…</b><button class="pill lime" data-act="elige">${ico('dice')}Elige por mí</button></div>
        <div class="grid" id="verG"></div><div class="sentinel" id="verS"></div><div class="loadmore" id="verM"></div></div>`;
    filtros(); pintaLista(nueva); cargaGeneros().catch(() => {});
  }

  // ---------- filas: la portada y Descubrir ----------
  const inicio = () => [
    ['foryou', 'Para ti', 'Según lo que ves, tus favoritos y lo que descartas'],
    ['added', 'Películas recién añadidas', '', 'movie'],
    ['x-porque1', 'Porque has visto…'],
    ['added', 'Series recién añadidas', '', 'show'],
    ['x-gen1', 'Tus géneros'],
    ['x-fav', 'De tu lista', 'Lo que guardaste y sigue sin ver', '', { view: 'fav' }],
    ['x-4k', 'Recién llegadas en 4K'],
    ['x-porque2', 'Porque has visto…'],
    ['new', TIT.new, QUE.new],
    ['x-temp', 'De temporada', 'Selección de Plex'],
    ['x-gen2', 'Tus géneros'],
    ['gems', TIT.gems, QUE.gems],
    ['x-gen3', 'Tus géneros'],
  ];
  const descubre = () => [
    ...(conFiltros() ? [['cat', 'En todo tu catálogo']] : []),
    ...['es', 'us'].map((p) => [`cine-${p}`, TIT[`cine-${p}`]]),
    ['pop-es', TIT['pop-es'], 'Lo más buscado estos días en JustWatch'], ['watch', TIT.watch, 'Lo que más gente se apunta esta semana'],
    ...PLATS.filter(([k]) => k !== 'prv').map(([k]) => [`plat-${k}`, TIT[`plat-${k}`]]),   // casi todo lo de Prime sale ya en las demás; su lista está en los portales
    ['aaa', 'AAA', QUE.aaa],
  ];
  let filGen = 0, ioF = null, FD = [];
  const SITIO = {};
  const guardaSitio = () => { if ($('#filas')) SITIO[S.view] = { y: scrollY, r: Object.fromEntries($$('#app .frail').map((e) => [e.parentElement.id, e.scrollLeft])) }; };
  const ponSitio = () => { const p = SITIO[S.view]; if (!p) return; for (const id in p.r) { const e = document.getElementById(id)?.querySelector('.frail'); if (e && p.r[id]) e.scrollLeft = p.r[id]; } scrollTo(0, p.y); };
  const claveF = (d) => (d.lista === 'cat' ? claveCat() : claveDe(d.lista, d.t, S.v.unw));
  function renderFilas(nueva = false) {
    const app = $('#app'), en = app.dataset.en === S.view && !!$('#filas') && !!$('#filas .card');
    if (en) guardaSitio();                                       // repintado de la misma pantalla: que nada se mueva
    app.classList.remove('anim'); app.dataset.en = S.view;
    app.innerHTML = S.view === 'inicio' ? '<section id="sigue" class="tira" hidden></section><div id="filas"></div>'
      : `<div class="bfila"><label class="busca">${ico('search')}<input id="q" type="search" placeholder="Buscar película o serie" autocomplete="off" autocapitalize="off" enterkeyhint="search" aria-label="Buscar película o serie"></label><button class="rbtn big dado" data-act="elige" aria-label="Elige por mí" title="Elige por mí">${ico('dice')}</button></div>
        <div id="sres" class="sres" hidden></div>
        <div id="ver">${tipos()}
          <div class="portales" role="group" aria-label="Listas por portal"><button class="portal todo" data-lista="cat">Todo tu catálogo</button>${PLATS.map(([k, n]) => `<button class="portal p-${k}" data-lista="plat-${k}" aria-label="${n}"><img src="logos/${k}.svg" alt=""></button>`).join('')}</div>
          <div id="filt" class="sels"></div><div id="filas"></div></div>`;
    if (S.view === 'inicio') sigue(); else { filtros(); cargaGeneros().catch(() => {}); }
    pintaFilas(nueva);
    if (en) ponSitio();
    if (S.view === 'inicio' && $('#filas .card')) setTimeout(() => { if (S.view === 'inicio' && !S.sub) alDia(); }, 2500);
  }
  function pintaFilas(nueva = false) {
    const gen = ++filGen; ++verGen;
    FD = (S.view === 'inicio' ? inicio() : descubre()).map(([lista, n, s, t, go]) => ({ id: `f-${lista}${t ? `-${t}` : ''}`, lista, n, s, t: t || 'all', go }));
    if (nueva) { PORQ = null; PAREC.clear(); }
    $('#filas').innerHTML = FD.map((d) => {
      const k = claveF(d); if (!PUESTA.has(k) && guardada(k)) PUESTA.set(k, guardada(k));
      const h = filaHtml(d); return h == null ? '' : `<section class="tira" id="${d.id}">${h}</section>`;
    }).join('');
    ioF?.disconnect();
    ioF = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { ioF.unobserve(e.target); const d = FD.find((x) => x.id === e.target.id); if (d) cargaF(d, gen, nueva); } }), { rootMargin: '500px' });
    // las primeras se piden ya; las demás, al acercarse a ellas
    $$('#filas .tira').forEach((e, i) => { if (i < 3) cargaF(FD.find((x) => x.id === e.id), gen, nueva); else ioF.observe(e); });
    sinFilas();
  }
  // null: ya se sabe que con estos filtros no hay nada
  function filaHtml(d) {
    const g = PUESTA.get(claveF(d)), l = g?.l.filter((x) => entra(x, d.lista));
    if (g && !l.length) return null;
    const puesto = /^(pop|plat)-/.test(d.lista) && S.v.t !== 'all', sub = d.lista === 'cat' && g ? `${num(g.tot)} con estos filtros` : d.s;
    return `<div class="fh"><button data-fila="${d.id}"><h2>${titulo(d.lista, g?.n || d.n)}</h2>${ico('sigue')}</button>${d.lista === 'foryou' ? `<button class="pill" data-act="elige">${ico('dice')}Elige por mí</button>` : ''}${sub ? `<p>${esc(sub)}</p>` : ''}</div>
      <div class="frail">${g ? l.slice(0, 24).map((x) => card(x, puesto ? x.rank : 0)).join('') : '<span class="skel sk-p"></span>'.repeat(8)}</div>`;
  }
  async function cargaF(d, gen, nueva) {
    const k = claveF(d), g = PUESTA.get(k), vivo = () => gen === filGen && !!document.getElementById(d.id);
    if (g && !nueva && Date.now() - g.at < VALE(k)) return;
    if (g && !nueva) { await new Promise((r) => setTimeout(r, 1200)); if (!vivo()) return; }
    let medias = false;
    try {
      if (d.lista === 'cat') {
        const L = { gen: verGen, ya: new Set(), sort: 'audienceRating:desc', src: await fuentes('audienceRating:desc') }, l = await masCat(L, 30);
        if (!vivo()) return; guarda(k, l, totCat(L));
      } else { const e = listaDe(d.lista, d.t, S.v.unw); await e.p; medias = !!e.medias; }
    } catch { medias = true; }
    if (!vivo()) return;
    const el = document.getElementById(d.id), n = guardada(k);
    if (medias || !n) { if (!g || !medias) { if (!medias) PUESTA.delete(k); el.remove(); sinFilas(medias); } return; }
    if (g && !nueva) {
      if (deAzar(k)) return;                                     // la selección nueva, para la próxima vez
      if (firma(n.l) === firma(g.l)) { PUESTA.set(k, n); return; }
      if (el.querySelector('.frail').scrollLeft > 8 || Date.now() - toque < 1200) return;   // no se cambia lo que estás mirando
    }
    PUESTA.set(k, n);
    const h = filaHtml(d); if (h == null) { el.remove(); sinFilas(); } else el.innerHTML = h;
  }
  function sinFilas(falla = false) {
    const el = $('#filas'); if (!el || el.children.length) return;
    el.innerHTML = falla || S.view === 'inicio' ? '<div class="nada"><p>Ahora no llego a Plex.</p><button class="pill lime" data-act="retry">Reintentar</button></div>' : '<div class="nada"><p>Nada con estos filtros. Prueba a quitar alguno.</p></div>';
  }
  function abre(go, tit = '') {
    if (go.view) return setView(go.view);
    guardaSitio(); S.tit = tit;
    if (S.view === 'inicio') { S.sub = true; S.v = { ...VER0, ...go }; } else Object.assign(S.v, { sort: '' }, go);
    render(); scrollTo(0, 0);
  }
  function atras() {
    if (S.view === 'inicio') { S.sub = false; S.v = INI(); } else { S.v.lista = ''; S.v.sort = ''; }
    $('#app').innerHTML = ''; render(); ponSitio();
  }
  const repinta = () => { filtros(); if (enLista()) pintaLista(); else pintaFilas(); };
  function cambia(k, val) {
    if (S.v[k] === val) return;
    S.v[k] = val;
    if (k === 't') { S.v.sec = ''; $$('[data-vt]').forEach((b) => { const on = b.dataset.vt === val; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); cargaGeneros().catch(() => {}); }
    repinta();
  }
  function buscar() { if (S.view !== 'ver') setView('ver'); else if (enLista()) atras(); $('#q')?.focus(); }
  const skGrid = () => '<span class="skel sk-p"></span>'.repeat(9);
  let toque = 0;   // última vez que se tocó o se movió la página: con el dedo encima, la lista no se cambia
  for (const e of ['pointerdown', 'touchmove', 'wheel', 'keydown']) addEventListener(e, () => { toque = Date.now(); }, { passive: true, capture: true });
  const ordena = (l) => { const o = S.v.sort; if (o) { if (ORDEN[o]) l.sort(ORDEN[o]); else l.sort(() => Math.random() - .5); } return l; };
  const firma = (l) => l.map((x) => `${x.guid}${x.seen ? '+' : ''}`).join();
  async function pintaLista(nueva = false) {
    const gen = ++verGen, v = S.v, L = VL = { gen, items: null, src: null, n: 0, busy: false, done: false, ya: new Set(), sort: v.sort || 'audienceRating:desc' };
    const cat = v.lista === 'cat', k = clave(), g = !nueva && ((alAzar() && PUESTA.get(k)) || guardada(k)), corta = g && !cat && g.tot > g.l.length, vivo = () => gen === verGen && !!$('#verG');
    $('#verQ').textContent = v.g && v.lista === 'cat' ? '' : QUE[v.lista.split('-')[0]] || ''; $('#verM').textContent = '';
    io?.disconnect();
    const vigila = () => {
      if (!vivo() || !$('#verS')) return;
      io?.disconnect(); io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) mas(L); }, { rootMargin: '900px' });
      io.observe($('#verS'));
    };
    const antes = g ? (cat ? g.l.filter((x) => entra(x)) : ordena(g.l.filter((x) => entra(x)))) : [];
    const t0 = Date.now(), hay = antes.length > 0;
    if (hay) {
      $('#verG').innerHTML = '';
      if (cat) { L.busy = true; L.n = antes.length; pon(L, antes, g.tot); }        // las páginas siguientes esperan a Plex
      else { L.items = antes; await mas(L); vigila(); }
    } else { $('#verN').textContent = 'Cargando…'; $('#verG').innerHTML = skGrid(); }
    try {
      if (cat) {
        L.src = await fuentes(L.sort); if (!vivo()) return;
        const l = await masCat(L), tot = totCat(L); if (!vivo()) return;
        guarda(k, l, tot); L.busy = false;
        L.done = !l.length || L.src.every((s) => s.done && !s.buf.length);
        if (!hay || (firma(l) !== firma(antes) && libre(t0))) { $('#verG').innerHTML = ''; L.n = l.length; pon(L, l, tot); }
        else { const mas1 = l.filter((x) => !antes.some((y) => y.guid === x.guid)); antes.forEach((x) => L.ya.add(x.guid)); if (firma(l) !== firma(antes)) { L.n += mas1.length; pon(L, mas1, tot); } }
      } else {
        // lo guardado hace poco vale tal cual; si es de antes, se pide otra vez cuando la pantalla ya está puesta
        if (hay && !corta && Date.now() - g.at < VALE(k)) return;
        if (hay && !corta) { await new Promise((r) => setTimeout(r, 1500)); if (!vivo()) return; }
        const ficha = listaDe(v.lista, v.t, v.unw), todo = await ficha.p; if (!vivo()) return;
        if (hay && ficha.medias) { $('#verM').textContent = 'Es lo último guardado: ahora no llego a Plex.'; return; }
        if (hay && alAzar()) { alDia(); return; }
        const l = ordena(todo.filter((x) => entra(x)));
        if (hay && firma(l) === firma(antes)) return;
        if (hay && (corta || !libre(t0))) {                      // lo que falta va detrás, sin tocar lo que ya está puesto
          const ya = new Set(antes.map((x) => x.guid)); L.items = [...antes, ...l.filter((x) => !ya.has(x.guid))]; L.done = L.n >= L.items.length;
          $('#verN').textContent = cuantos(L.items.length); vigila(); return;
        }
        L.items = l; L.n = 0; L.done = L.busy = false; $('#verG').innerHTML = '';
        await mas(L);
      }
      vigila();
    } catch (e) {
      if (!vivo()) return;
      if (hay) { L.busy = false; if (cat) L.done = true; $('#verM').textContent = 'Es lo último guardado: ahora no llego a Plex.'; return; }
      $('#verG').innerHTML = ''; $('#verN').textContent = 'No se pudo cargar'; $('#verM').textContent = e.message;
    }
  }
  // se puede cambiar la lista sin molestar: arriba del todo, sin ficha abierta y sin haber tocado nada desde que salió
  const libre = (desde) => scrollY < 60 && $('#sheet').hidden && toque < desde;
  // lo que hayas visto fuera de aquí (en la tele, por ejemplo) se marca en los carteles que ya están puestos
  function alDia() {
    across('/library/all?type=1&unwatched=0&sort=lastViewedAt:desc', 40).then((l) => { const ya = new Set(l.map((x) => x.guid)); $$('#app .card').forEach((c) => { if (ya.has(c.dataset.guid) && !c.querySelector('.qv.on')) { apuntaVista(c.dataset.guid, true); paintSeen(c.dataset.guid, true); } }); }).catch(() => {});
  }
  const totCat = (L) => (L.src.every((s) => s.done && !s.buf.length) ? L.ya.size : L.src.reduce((n, s) => n + s.total, 0));
  function cuantos(tot) { const uno = tot === 1; return `${num(tot)} ${S.v.t === 'movie' ? (uno ? 'película' : 'películas') : S.v.t === 'show' ? (uno ? 'serie' : 'series') : uno ? 'título' : 'títulos'}${S.v.unw ? ' sin ver' : ''}`; }
  function pon(L, l, tot) {
    const puesto = /^(pop|plat)-/.test(S.v.lista) && S.v.t !== 'all' && !S.v.sort;
    $('#verG').insertAdjacentHTML('beforeend', l.map((x) => card(x, puesto ? x.rank : 0)).join(''));
    $('#verN').textContent = cuantos(tot);
    $('#verM').textContent = tot ? '' : 'Nada con estos filtros. Prueba a quitar alguno o cambia de lista.';
  }
  async function mas(L) {
    if (L.busy || L.done || L.gen !== verGen) return;
    L.busy = true;
    let l = [];
    try {
      if (L.src) { l = await masCat(L); L.done = !l.length || L.src.every((s) => s.done && !s.buf.length); } else { l = L.items.slice(L.n, L.n + 60); L.done = L.n + 60 >= L.items.length; }
    } catch (e) { L.busy = false; L.done = true; if (!L.n) throw e; $('#verM').textContent = `No se pudo cargar: ${e.message}`; return; }
    L.busy = false;
    if (L.gen !== verGen || !$('#verG')) return;
    L.n += l.length;
    const tot = L.src ? (L.done ? L.n : L.src.reduce((n, s) => n + s.total, 0)) : L.items.length;
    pon(L, l, tot);
    if (tot && !L.done && document.documentElement.scrollHeight < innerHeight * 1.6) mas(L);
  }

  // ---------- seguir viendo: el botón va directo a Plex; el resto, a la ficha ----------
  // en el móvil, el botón va a watch.plex.tv/<tipo>/<slug>, que la app de Plex abre directamente
  function ponWatch(a, guid) {
    const pg = /^plex:\/\/(movie|show)\/[0-9a-f]+$/.exec(guid || '');
    if (!a || !MOVIL || !pg) return;
    P.slug(guid).then((sl) => { if (sl) { a.href = `https://watch.plex.tv/${pg[1]}/${sl}`; a.dataset.watch = 1; } }).catch(() => {});
  }
  let sigueF = '';
  async function sigue() {
    const el = $('#sigue'), g = store.get('sigue', null); sigueF = '';
    if (g?.length) pintaSigue(el, g);
    const rs = [], junta = () => rs.flatMap((r) => r.items).sort((a, b) => b.lv - a.lv);
    await Promise.all(live().map((s) => aTiempo(fetchList(s.id, '/library/onDeck', 20), 9000, null).then((r) => { if (!r) return; rs.push(r); if (!g?.length && el.isConnected) pintaSigue(el, junta()); })));
    if (!el.isConnected || !rs.length || (g?.length && rs.length < live().length)) return;   // si falta un servidor, se queda lo guardado
    const l = junta();
    store.set('sigue', l); pintaSigue(el, l);
  }
  function pintaSigue(el, l) {
    const f = l.map((x) => `${x.sid}${x.rk}${x.off}${P.img(x.sid, '/')}`).join(); if (f === sigueF) return;   // sin cambios: no se repinta
    sigueF = f;
    const sigueH = !l.length ? '' : `<div class="fh"><h2>Seguir viendo</h2></div><div class="frail">${l.map((x) => {
      const ep = x.type === 'episode', q = x.dur && x.off ? Math.max(1, Math.round((x.dur - x.off) / 6e4)) : 0, n = esc(ep ? x.gpTitle : x.title), ir = `data-sid="${esc(x.sid)}" data-rk="${esc(ep && x.gp ? x.gp : x.rk)}"`;
      return `<article class="card ccv" data-guid="${esc(x.guid)}"><div><button ${ir} aria-label="Ficha de ${n}">${poster({ ...x, part: x.prog > 0 })}</button><a class="sg-p" href="${esc(P.plexUrl(x.sid, x.rk))}" data-psid="${esc(x.sid)}" data-prk="${esc(x.rk)}" data-wg="${esc(ep ? x.gg : x.guid)}" target="_blank" rel="noopener" aria-label="Ver ${n} en Plex">${ico('play')}</a></div>
        <button ${ir} tabindex="-1"><span class="ct">${n}</span><span class="cm"><span>${esc(ep ? x.epi : q ? `Quedan ${q} min` : x.year || '')}</span></span></button></article>`;
    }).join('')}</div>`;
    el.innerHTML = sigueH; el.hidden = !l.length;
    el.querySelectorAll('[data-wg]').forEach((a) => ponWatch(a, a.dataset.wg));
  }

  // en lo que se te recomienda no sale lo que ya tienes en favoritos: eso está en «De tu lista»
  const PARA_TI = /^(foryou|x-porque|x-gen)/;
  const entra = (x, lista = S.v.lista) => pasa(x) && !S.nope.has(x.guid) && !(PARA_TI.test(lista) && FAV.has(x.guid));
  // ---------- «Elige por mí»: una de las que cumplen los filtros, la que más pega con tus gustos ----------
  let surPick = null, surLast = [], surGen = 0;
  async function elige() {
    const gen = ++surGen;
    if (sheetFor !== 'elige') { openSheet('<div class="hero"><div class="skel sk-p"></div><div><p class="empty">Buscando…</p></div></div>', 'elige'); sheetFor = 'elige'; }
    const vivo = () => gen === surGen && sheetFor === 'elige';
    const cierra = `<button class="rbtn close" data-act="close" aria-label="Cerrar">${ico('x')}</button>`;
    try {
      let c;
      if (S.v.lista === 'cat' || !S.v.lista) {
        const src = await fuentes('random', `${S.v.nota ? '' : '&audienceRating>>=7'}&audienceRating<<=9.3${S.v.anio ? '' : '&year>>=1970'}`);
        c = (await Promise.all(src.map((s) => fetchList(s.sid, s.path, 60).catch(() => ({ items: [] }))))).flatMap((r) => r.items).filter(pasa);
      } else c = ((PUESTA.get(clave()) || guardada(clave()))?.l || await listaDe(S.v.lista, S.v.t, S.v.unw).p).filter((x) => entra(x) && !x.falta);
      c = uniq2(c).filter((x) => !S.nope.has(x.guid));
      const T = await Promise.race([taste().catch(() => null), new Promise((r) => setTimeout(r, 4000, null))]);
      const nuevas = c.filter((x) => !surLast.includes(x.guid)), list = nuevas.length ? nuevas : c;
      if (T) list.sort((a, b) => affinity(T, b).v - affinity(T, a).v);
      const top = T ? list.slice(0, Math.max(6, Math.ceil(list.length / 4))) : list, x = top[Math.floor(Math.random() * top.length)];
      if (!vivo()) return;
      surPick = x || null;
      if (!x) { $('#sheet .panel').innerHTML = `${cierra}<div class="dbody" style="padding-top:70px"><p class="empty">No hay nada con estos filtros. Prueba a quitar alguno.</p></div>`; return; }
      surLast = [x.guid, ...surLast].slice(0, 25);
      const art = P.img(x.sid, x.art, 1280, 720);
      $('#sheet .panel').innerHTML = `${cierra}<div class="hero"><div class="bg" style="${art ? `background-image:url('${esc(art)}')` : ''}"></div><button class="pzoom" data-sid="${esc(x.sid)}" data-rk="${esc(x.rk)}" aria-label="Ver la ficha">${poster(x)}</button><div><h2>${esc(x.title)}</h2>
        <div class="meta">${[x.year, x.dur ? mins(x.dur) : '', x.ar ? `★ ${n1(x.ar)}` : '', x.q].filter(Boolean).map((t) => `<span class="badge">${esc(t)}</span>`).join('')}</div>${x.genres.length ? `<div class="meta gen">${x.genres.slice(0, 3).map((g) => `<span class="badge">${esc(g)}</span>`).join('')}</div>` : ''}</div></div>
        <div class="dbody"><div class="acts"><a class="pill lime" href="${esc(P.plexUrl(x.sid, x.rk))}" data-psid="${esc(x.sid)}" data-prk="${esc(x.rk)}" target="_blank" rel="noopener">${ico('play')}Ver en Plex</a><button class="pill" data-act="otra">${ico('dice')}Otra</button><button class="pill" data-sid="${esc(x.sid)}" data-rk="${esc(x.rk)}">${ico('eye')}Ver ficha</button>${x.type === 'movie' ? `<button class="pill" data-act="sursee">${ico('check')}Ya la he visto</button>` : ''}</div></div>`;
      ponWatch($('#sheet a[data-prk]'), x.guid);
    } catch (e) { if (vivo()) $('#sheet .panel').innerHTML = `${cierra}<div class="dbody" style="padding-top:70px"><p class="empty">No se pudo: ${esc(e.message)}</p></div>`; }
  }

  // ---------- ficha ----------
  let sheetFor = null;
  function openSheet(html, cls = '') {
    const el = $('#sheet');
    el.className = `sheet ${cls}`;
    el.innerHTML = `<div class="scrim" data-act="close"></div><div class="panel" role="dialog" aria-modal="true"><button class="rbtn close" data-act="close" aria-label="Cerrar">${ico('x')}</button>${html}</div>`;
    el.hidden = false; document.documentElement.style.overflow = 'hidden';
  }
  function closeSheet() { const el = $('#sheet'); el.hidden = true; el.innerHTML = ''; sheetFor = null; document.documentElement.style.overflow = ''; }

  // Deslizar la ficha hacia abajo para cerrarla (cuando ya está arriba del todo).
  // Mientras se arrastra no hay rebote nativo: lo que se mueve es la ficha entera.
  function sheetSwipe() {
    let y0 = null, x0 = 0, t0 = 0, dy = 0, active = false, panel = null;
    const reset = () => { if (!panel) return; panel.style.transition = ''; panel.style.transform = ''; const sc = $('#sheet .scrim'); if (sc) sc.style.opacity = ''; };
    document.addEventListener('touchstart', (e) => {
      panel = e.target.closest('#sheet .panel');
      if (!panel || e.touches.length > 1 || panel.scrollTop > 0 || e.target.closest('.rail, input')) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = performance.now(); dy = 0; active = false;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (y0 == null || !panel) return;
      const d = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
      if (!active) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(d)) { y0 = null; return; }
        if (d < -4 || panel.scrollTop > 0) { y0 = null; return; }   // hacia arriba: se lee la ficha normal
        if (d < 8) return;
        active = true; panel.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      dy = Math.max(0, d - 8);
      panel.style.transform = `translateY(${dy}px)`;
      const sc = $('#sheet .scrim'); if (sc) sc.style.opacity = String(Math.max(0.15, 1 - dy / 500));
    }, { passive: false });
    const end = () => {
      if (y0 == null) return;
      y0 = null;
      if (!active || !panel) return;
      active = false;
      const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
      if (dy > 120 || (fast && dy > 40)) {
        panel.style.transition = 'transform .25s ease-in';
        panel.style.transform = 'translateY(110%)';
        const sc = $('#sheet .scrim'); if (sc) { sc.style.transition = 'opacity .25s'; sc.style.opacity = '0'; }
        setTimeout(closeSheet, 230);
      } else {
        panel.style.transition = 'transform .35s cubic-bezier(.2, .9, .25, 1.1)';
        panel.style.transform = '';
        const sc = $('#sheet .scrim'); if (sc) sc.style.opacity = '';
        setTimeout(reset, 360);
      }
    };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  }
  // FilmAffinity no tiene API: abrimos su buscador con el título (en español, como en la biblioteca)
  // y, si está puesto el intermediario (Cloudflare Worker con la API no oficial de RapidAPI), se pide su nota
  // abierta desde la pantalla de inicio del iPhone: un enlace sin pestaña nueva se abre en el navegador de iOS
  // por encima de la app (con «OK» para volver), en vez de saltar a Safari
  const IOS_APP = !!navigator.standalone;
  const MOVIL = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  const FA_API = '';
  // Metacritic (Metascore de la crítica) por el id de IMDb, a través del mismo Worker (que lleva la clave de OMDb)
  const MC_API = 'https://mivid-fa.xurxomoba.workers.dev/mc';
  // Trakt: nota del público para las series, por su id de IMDb (o TMDB/TVDB), a través del mismo Worker
  const TK_API = 'https://mivid-fa.xurxomoba.workers.dev/tk';
  async function tkNote(m, key) {
    if (!TK_API || (m.type !== 'show' && m.type !== 'movie')) return;
    const ids = {};
    for (const g of [...(m.Guid || []).map((x) => x.id), m.guid]) {
      const r = /^(?:com\.plexapp\.agents\.)?(imdb|tmdb|themoviedb|tvdb|thetvdb):\/\/(tt\d+|\d+)/.exec(g || '');
      if (r) ids[{ themoviedb: 'tmdb', thetvdb: 'tvdb' }[r[1]] || r[1]] ??= r[2];
    }
    if (!ids.imdb && !ids.tmdb && !ids.tvdb) return;
    const q = new URLSearchParams({ k: m.type });
    if (ids.imdb) q.set('i', ids.imdb); if (ids.tmdb) q.set('tmdb', ids.tmdb); if (ids.tvdb) q.set('tvdb', ids.tvdb);
    const ck = `tk:${m.type === 'movie' ? 'm:' : ''}${ids.imdb || ids.tmdb || ids.tvdb}`;
    let d = store.get(ck, null);
    if (!d || Date.now() - d.at > (d.none ? 3 : 7) * 864e5) {
      try { d = await (await fetch(`${TK_API}?${q}`)).json(); } catch { return; }
      if (!d || d.limit || d.error) return;
      d.at = Date.now(); store.set(ck, d);
    }
    if (sheetFor !== key || !d.r || !$('#sheet .notas')) return;
    const b = `<a class="badge tk" href="${esc(d.url)}"${IOS_APP ? '' : ' target="_blank"'} rel="noopener" title="Trakt · ${n1(d.r)} de 10 · ${num(d.v)} votos" aria-label="Trakt ${n1(d.r)}"><img class="tki" src="tk.png" alt="" width="18" height="18">${n1(d.r)}</a>`;
    const imdbB = $('#sheet .notas .badge.r');
    if (imdbB) imdbB.insertAdjacentHTML('afterend', b); else $('#sheet .notas').insertAdjacentHTML('afterbegin', b);
    metaFit();
  }
  async function mcNote(m, key) {
    // id de IMDb: en Guid (agente nuevo de Plex) o en el propio guid (agente antiguo, com.plexapp.agents.imdb://tt…)
    const imdb = [...(m.Guid || []).map((g) => g.id), m.guid].map((g) => /imdb:\/\/(tt\d+)/.exec(g || '')).find(Boolean)?.[1];
    const t = m.originalTitle || m.title;
    if (!MC_API || m.type !== 'movie' || (!imdb && !t)) return;
    const q = imdb ? `i=${imdb}` : `t=${encodeURIComponent(t)}&y=${m.year || ''}`;
    const ck = imdb ? `mc:${imdb}` : `mc:t:${t}|${m.year}`;
    let d = store.get(ck, null);
    if (!d || Date.now() - d.at > (d.none ? FA_KEEP_NONE : FA_KEEP)) {
      try { d = await (await fetch(`${MC_API}?${q}`)).json(); } catch { return; }
      if (!d || d.limit || d.error) return;
      d.at = Date.now(); store.set(ck, d);
    }
    if (sheetFor !== key || !d.ms || !$('#sheet .notas')) return;
    const b = `<a class="badge mc" href="${esc(d.url)}"${IOS_APP ? '' : ' target="_blank"'} rel="noopener" title="Metacritic · Metascore ${d.ms} de 100 (crítica)" aria-label="Metacritic ${d.ms}"><img class="mci" src="mc.png" alt="" width="20" height="20"><span><b${d.ms > 70 ? ' class="hi"' : ''}>${d.ms}</b></span></a>`;
    $('#sheet .notas').insertAdjacentHTML('beforeend', b);
    metaFit();
  }
  const FA_KEEP = 30 * 864e5, FA_KEEP_NONE = 10 * 864e5;
  async function faNote(m, key) {
    if (!FA_API || (m.type !== 'movie' && m.type !== 'show')) return;
    const ck = `fa:${m.guid || `${m.title}|${m.year}`}`;
    let d = store.get(ck, null);
    if (!d || Date.now() - d.at > (d.none ? FA_KEEP_NONE : FA_KEEP)) {
      try {
        const r = await fetch(`${FA_API}?${new URLSearchParams({ t: m.title || '', o: m.originalTitle || '', y: m.year || '', k: m.type })}`);
        d = await r.json();
      } catch { return; }
      if (!d || d.limit || d.error) return;   // sin consultas hoy o fallo: se queda el botón de buscar
      d.at = Date.now(); store.set(ck, d);
    }
    if (sheetFor !== key || d.none || d.r == null) return;
    const pill = $('#sheet .pill.fa');
    if (pill) { pill.href = d.url; pill.title = `FilmAffinity: ${coma(d.r)} · ${num(d.v)} votos`; pill.innerHTML = `<b>FA</b>${coma(d.r)}<small class="fav">${num(d.v)} votos</small>`; }
    $('#sheet .notas')?.insertAdjacentHTML('beforeend', `<span class="badge fa">★ ${coma(d.r)} FA</span>`);
    metaFit();
  }
  // filas de la ficha (datos, notas, géneros) en una sola línea: si no caben se desplazan y el borde se difumina
  const metaFade = (e) => e.classList.toggle('more', e.scrollLeft + e.clientWidth < e.scrollWidth - 2);
  const metaFit = () => requestAnimationFrame(() => document.querySelectorAll('#sheet .meta').forEach(metaFade));
  document.addEventListener('scroll', (e) => { if (e.target.classList?.contains('meta')) metaFade(e.target); }, true);
  const faUrl = (m) => `https://www.filmaffinity.com/es/search.php?${new URLSearchParams({ stext: m.title, stype: 'title' })}`;
  document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement && e.target.closest('.per, .phead')) e.target.remove(); }, true);
  // notas de la ficha: Plex da varias en m.Rating. La principal (audienceRating) es de IMDb en las películas,
  // pero en las series suele ser la de TMDB, así que cada nota se etiqueta con su origen real.
  const SHOW_RT = false;   // Rotten Tomatoes (críticos): se enciende si la mayoría de películas la tienen
  function notas(m) {
    const R = m.Rating || [];
    const de = (re, type) => R.find((x) => re.test(x.image || '') && (!type || x.type === type));
    const main = (re) => re.test(m.audienceRatingImage || '') && m.audienceRating ? { value: m.audienceRating } : null;
    const imdb = de(/^imdb:/) || main(/^imdb:/);
    const tmdb = de(/^themoviedb:/) || main(/^themoviedb:/);
    const rt = SHOW_RT && de(/^rottentomatoes:/, 'critic');
    const out = [];
    if (imdb) out.push(`<span class="badge r im" title="IMDb · ${n1(imdb.value)} de 10"><img class="imi" src="imdb.svg" alt="IMDb" width="32" height="16">${n1(imdb.value)}</span>`);
    else if (tmdb) out.push(`<span class="badge r">★ ${n1(tmdb.value)} TMDB</span>`);
    else if (m.audienceRating) out.push(`<span class="badge r">★ ${n1(m.audienceRating)}</span>`);
    if (rt) {
      const pc = Math.round(rt.value * 10), bad = /\.rotten$/.test(rt.image) || pc < 60;
      out.push(`<span class="badge rt${bad ? ' bad' : ''}" title="Rotten Tomatoes · ${pc} % de críticas positivas"><i aria-hidden="true"></i>${pc} % RT</span>`);
    }
    return out;
  }
  async function openItem(sid, rk) {
    sheetFor = `${sid}|${rk}`;
    openSheet('<div class="hero"><div class="skel" style="min-height:240px"></div><div><p class="empty">Cargando…</p></div></div>');
    try {
      const fuera = sid === FUERA;
      const m = fuera ? await datosFuera(rk) : (await P.api(sid, `/library/metadata/${rk}?includeGuids=1&includeExtras=1`)).MediaContainer.Metadata[0]; if (sheetFor !== `${sid}|${rk}`) return;
      const x = it(m, sid);
      const show = m.type === 'show';
      const tr = trailer(m);
      const tags = (k, n = 8) => (m[k] || []).slice(0, n).map((t) => t.tag).join(', ');
      const res = (m.Media || []).map((v) => v.videoResolution).filter(Boolean)[0];
      // tres líneas: datos (año, duración, edad, resolución) · notas · géneros
      const datos = [
        m.year && `<span class="badge">${m.year}</span>`,
        show ? (!fuera || m.childCount) && `<span class="badge">${m.childCount || 0} temp.${m.leafCount || !fuera ? ` · ${m.leafCount || 0} ep.` : ''}</span>` : (m.duration && `<span class="badge">${mins(m.duration)}</span>`),
        m.contentRating && `<span class="badge">${esc(m.contentRating.replace(/^es\//, ''))}</span>`,
        res && `<span class="badge">${res === '4k' ? '4K' : /^\d+$/.test(res) ? res + 'p' : esc(res.toUpperCase())}</span>`,
        fuera && `<span class="badge">${m.enCines ? 'En cines' : 'Aún no está en tu Plex'}</span>`,
      ].filter(Boolean).join('');
      const generos = x.genres.slice(0, 4).map((g) => `<span class="badge">${esc(g)}</span>`).join('');
      const meta = `<div class="meta">${datos}</div><div class="meta notas">${notas(m).join('')}</div>${generos ? `<div class="meta gen">${generos}</div>` : ''}`;
      const art = P.img(sid, m.art, 1600, 900);
      const nope = S.nope.has(x.guid);
      const prog = show && m.leafCount && !fuera ? `<div class="dsec"><h3>Tu progreso</h3><div class="ext"><div class="row"><b>${m.viewedLeafCount || 0} de ${m.leafCount} episodios</b><small>${Math.round((m.viewedLeafCount || 0) / m.leafCount * 100)} %</small></div><div class="meter"><b style="width:${Math.round((m.viewedLeafCount || 0) / m.leafCount * 100)}%"></b></div></div></div>` : '';
      // reparto en círculos con foto: primero quien dirige y luego los actores principales
      const foto = (t) => !t ? '' : /^https?:/.test(t) ? t : P.img(sid, t, 160, 160);
      const people = [
        ...(m.Director || []).slice(0, 2).map((p) => ({ n: p.tag, r: 'Dirección', t: foto(p.thumb), dir: true, id: p.id, tk: p.tagKey || (fuera ? p.id : '') })),
        ...(m.Role || []).slice(0, 10).map((p) => ({ n: p.tag, r: p.role || '', t: foto(p.thumb), id: p.id, tk: p.tagKey || (fuera ? p.id : '') })),
      ].filter((p) => p.n);
      const ini = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
      const cast = people.length ? `<div class="cast" aria-label="Reparto">${people.map((p) => `<button class="per${p.dir ? ' dir' : ''}" data-act="person" data-pid="${esc(p.id ?? '')}" data-kind="${p.dir ? 'director' : 'actor'}" data-name="${esc(p.n)}" data-tk="${esc(p.tk || '')}" data-thumb="${esc(p.t)}" data-from="${esc(rk)}" title="Ver todo de ${esc(p.n)}"><span class="ph" aria-hidden="true">${esc(ini(p.n))}${p.t ? `<img src="${esc(p.t)}" alt="" loading="lazy" decoding="async">` : ''}</span><b>${esc(p.n)}</b>${p.r ? `<small>${esc(p.r)}</small>` : ''}</button>`).join('')}</div>` : '';
      const facts = [
        ...(cast ? [] : [['Dirección', tags('Director', 3)], ['Reparto', tags('Role', 8)]]), ['Guion', tags('Writer', 3)],
        ['País', tags('Country', 3)], ['Estudio', m.studio || ''], ['Estreno', m.originallyAvailableAt ? new Date(m.originallyAvailableAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : ''],
      ].filter(([, v]) => v).map(([k, v]) => `<div><small>${k}</small><span>${esc(v)}</span></div>`).join('');
      $('#sheet .panel').innerHTML = `<button class="rbtn close" data-act="close" aria-label="Cerrar">${ico('x')}</button>
        <div class="hero"><div class="bg" style="${art ? `background-image:url('${esc(art)}')` : ''}"></div><button class="pzoom" data-act="zoom" data-big="${esc(P.img(sid, x.type === 'episode' ? (x.gpThumb || x.thumb) : x.thumb, 1000, 1500))}" aria-label="Ver el póster en grande">${poster(x)}</button><div><h2>${esc(m.title)}</h2>${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}${meta}</div></div>
        <div class="dbody">
          <div class="acts">
            ${fuera ? '' : `<a class="pill lime" href="${esc(P.plexUrl(sid, rk))}" data-psid="${esc(sid)}" data-prk="${esc(rk)}" target="_blank" rel="noopener">${ico('play')}Ver en Plex</a>`}
            ${tr ? `<button class="pill${fuera ? ' lime' : ''}" data-act="trailer" data-src="${esc(tr.url ? tr.key : P.media(sid, tr.key))}" data-ttl="${esc(tr.t)}">${ico('film')}Tráiler</button>` : ''}
            <a class="pill fa" href="${esc(faUrl(m))}"${IOS_APP ? '' : ' target="_blank"'} rel="noopener" title="Buscar en FilmAffinity"><b>FA</b>FilmAffinity</a>
            ${show || fuera ? '' : `<button class="pill${x.seen ? ' on' : ''}" data-act="seen" data-guid="${esc(x.guid)}" data-title="${esc(m.title)}" data-seen="${x.seen ? 1 : 0}">${ico('check')}${x.seen ? 'Vista' : 'Marcar como vista'}</button>`}
            <button class="pill heart${FAV.has(x.guid) ? ' on' : ''}" ${x.guid.startsWith('jw:') ? 'hidden ' : ''}data-act="fav" data-guid="${esc(x.guid)}" data-ftitle="${esc(m.title)}" data-ftype="${esc(m.type)}" data-fyear="${esc(m.year || '')}">${ico('heart')}${FAV.has(x.guid) ? 'En favoritos' : 'Añadir a favoritos'}</button>
            <button class="pill${nope ? ' on' : ''}" data-act="nope" data-guid="${esc(x.guid)}">${ico('nope')}No me interesa</button>
          </div>
          ${m.summary ? `<p class="summary${m.summary.length > 300 ? ' clamp' : ''}">${esc(m.summary)}</p>${m.summary.length > 300 ? '<button class="link more" data-act="more">Leer más</button>' : ''}` : ''}
          ${cast}
          ${prog}
          ${facts ? `<div class="facts">${facts}</div>` : ''}
          <div class="dsec" id="dVers"></div>
          ${fuera ? '' : `<div class="dsec"><h3>${show ? 'Series parecidas' : 'Películas parecidas'}</h3><div id="dSim">${skRail()}</div></div>`}
        </div>`;
      $('#sheet .panel').scrollTop = 0;
      metaFit();
      // «Leer más» solo si de verdad queda texto escondido
      const sm = $('#sheet .summary.clamp');
      if (sm && sm.scrollHeight <= sm.clientHeight + 2) { sm.classList.remove('clamp'); if (sm.nextElementSibling?.classList.contains('more')) sm.nextElementSibling.remove(); }
      // «Leer más» solo si la sinopsis de verdad no cabe en las seis líneas
      requestAnimationFrame(() => { const p = $('#sheet .summary.clamp'); if (p && p.scrollHeight <= p.clientHeight + 2) { p.classList.remove('clamp'); if (p.nextElementSibling?.classList.contains('more')) p.nextElementSibling.remove(); } });
      faNote(m, `${sid}|${rk}`);
      mcNote(m, `${sid}|${rk}`);
      tkNote(m, `${sid}|${rk}`);
      // similares
      if (!fuera) fetchList(sid, `/library/metadata/${rk}/similar`, 30).then((s) => {
        if (sheetFor !== `${sid}|${rk}`) return;
        const list = uniq(s.items);
        $('#dSim').innerHTML = list.length ? rail(list) : '<p class="empty">Plex no tiene parecidas para esta.</p>';
      }).catch(() => { if ($('#dSim')) $('#dSim').innerHTML = '<p class="empty">No se pudieron cargar.</p>'; });
      // otras versiones de la misma película o serie
      // en el móvil, «Ver en Plex» va a watch.plex.tv/<tipo>/<slug>: la app de Plex lo abre en la ficha
      let watch = '';
      const ponWatch = () => { if (watch && sheetFor === `${sid}|${rk}`) $$('#sheet a[data-prk]').forEach((a) => { a.href = watch; a.dataset.watch = 1; }); };
      const pg = /^plex:\/\/(movie|show)\/[0-9a-f]+$/.exec(m.guid || '');
      if (MOVIL && pg) P.slug(m.guid).then((sl) => { if (sl) { watch = `https://watch.plex.tv/${pg[1]}/${sl}`; ponWatch(); } }).catch(() => {});
      if (m.guid) {
        Promise.all(live().map((s) => fetchList(s.id, `/library/all?guid=${encodeURIComponent(m.guid)}`, 10).catch(() => ({ items: [] })))).then((rs) => {
          if (sheetFor !== `${sid}|${rk}`) return;
          const v = rs.flatMap((q) => q.items);
          if (!tr?.en && !fuera) otroTrailer(v.filter((o) => o.sid !== sid), `${sid}|${rk}`);
          if (v.length < (fuera ? 1 : 2)) return;
          $('#dVers').innerHTML = `<h3>Disponible en</h3><div class="vers">${v.map((o) => `<a class="chip${o.sid === sid && String(o.rk) === String(rk) ? ' on' : ''}" href="${esc(P.plexUrl(o.sid, o.rk))}" data-psid="${esc(o.sid)}" data-prk="${esc(o.rk)}" target="_blank" rel="noopener">${esc(o.sec)}${o.k4 ? ' · 4K' : ''}</a>`).join('')}</div>`;
          ponWatch();
        });
      }
    } catch (e) {
      $('#sheet .panel').innerHTML = `<button class="rbtn close" data-act="close" aria-label="Cerrar">${ico('x')}</button><div class="dbody" style="padding-top:70px"><p class="empty">No se pudo abrir: ${esc(e.message)}</p></div>`;
    }
  }

  // ---------- persona: todo lo de un actor o director que hay en tus bibliotecas ----------
  // Plex filtra por su identificador en una sola consulta; en otros servidores se busca por nombre
  async function openPerson(p) {
    const key = `person|${p.sid}|${p.kind}|${p.id || p.name}`;
    sheetFor = key;
    const dir = p.kind === 'director';
    const ini = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const panel = $('#sheet .panel'); if (!panel) return;
    panel.innerHTML = `<button class="rbtn close" data-act="close" aria-label="Cerrar">${ico('x')}</button>
      ${p.from ? `<button class="rbtn back" data-sid="${esc(p.sid)}" data-rk="${esc(p.from)}" aria-label="Volver a la ficha">${ico('back')}</button>` : ''}
      <div class="phead${dir ? ' dir' : ''}"><span class="ph" aria-hidden="true">${esc(ini)}${p.thumb ? `<img src="${esc(p.thumb)}" alt="" decoding="async">` : ''}</span>
        <div><h2>${esc(p.name)}</h2><p id="pCount">${dir ? 'Dirección' : 'Reparto'} · buscando…</p></div></div>
      <div class="sres" id="pRes"><div class="grid">${'<span class="skel" style="aspect-ratio:2/3;border-radius:14px"></span>'.repeat(6)}</div></div>`;
    panel.scrollTop = 0;
    const per = await Promise.all(live().map(async (s) => {
      let id = s.id === p.sid ? p.id : '';
      if (!id) {
        const r = await P.api(s.id, `/hubs/search?query=${encodeURIComponent(p.name)}&limit=10`).catch(() => null);
        const tags = (r?.MediaContainer?.Hub || []).filter((h) => h.type === p.kind).flatMap((h) => [...(h.Directory || []), ...(h.Metadata || [])]);
        id = (tags.find((t) => p.tk && t.tagKey === p.tk) || tags.find((t) => t.tag === p.name) || {}).id || '';
      }
      if (!id) return [];
      const rs = await Promise.all([1, 2].map((tp) => fetchList(s.id, `/library/all?type=${tp}&${p.kind}=${encodeURIComponent(id)}`, 400).catch(() => ({ items: [] }))));
      return rs.flatMap((r) => r.items);
    }));
    if (sheetFor !== key || !$('#pRes')) return;
    const all = uniq(per.flat()).sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.title).localeCompare(b.title, 'es'));
    const mv = all.filter((x) => x.type === 'movie'), sh = all.filter((x) => x.type === 'show');
    const n = (k, a, b) => `${k} ${k === 1 ? a : b}`;
    $('#pCount').textContent = glue(`${dir ? 'Dirección' : 'Reparto'} · ${[mv.length && n(mv.length, 'película', 'películas'), sh.length && n(sh.length, 'serie', 'series')].filter(Boolean).join(' · ') || 'nada en tus bibliotecas'}`);
    $('#pRes').innerHTML = all.length
      ? `${mv.length ? `<div><h3>Películas · ${mv.length}</h3><div class="grid">${mv.map((x) => card(x)).join('')}</div></div>` : ''}${sh.length ? `<div><h3>Series · ${sh.length}</h3><div class="grid">${sh.map((x) => card(x)).join('')}</div></div>` : ''}`
      : '<p class="empty">No encuentro nada suyo en tus bibliotecas.</p>';
  }

  // ---------- buscar ----------
  let sGen = 0, sT = 0;
  async function doSearch(q) {
    const gen = ++sGen; const box = $('#sres'); if (!box) return;
    // mientras se busca, los resultados ocupan el sitio de la lista
    const on = q.trim().length >= 2; box.hidden = !on; $('#ver').hidden = on;
    if (!on) { box.innerHTML = ''; return; }
    box.innerHTML = '<p class="empty"><span class="spinner"></span>Buscando…</p>';
    const rs = await Promise.all(live().map((s) => P.api(s.id, `/hubs/search?query=${encodeURIComponent(q)}&limit=30`).then((r) => ({ s, hubs: r.MediaContainer?.Hub || [] })).catch(() => ({ s, hubs: [] }))));
    if (gen !== sGen || !$('#sres')) return;
    const pick = (type) => uniq(rs.flatMap(({ s, hubs }) => hubs.filter((h) => h.type === type).flatMap((h) => (h.Metadata || []).map((m) => it(m, s.id)))));
    const mv = pick('movie'), sh = pick('show');
    box.innerHTML = (mv.length || sh.length)
      ? `${mv.length ? `<div><h3>Películas · ${mv.length}</h3><div class="grid">${mv.map((x) => card(x)).join('')}</div></div>` : ''}${sh.length ? `<div><h3>Series · ${sh.length}</h3><div class="grid">${sh.map((x) => card(x)).join('')}</div></div>` : ''}`
      : `<p class="empty">No hay nada que se llame «${esc(q)}».</p>`;
  }

  // ---------- montaje ----------
  const marcaMenu = () => $$('#nav button').forEach((b) => { const on = b.dataset.view === S.view; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  function setView(v) {
    if (v === S.view) { if (enLista()) atras(); else scrollTo({ top: 0, behavior: 'smooth' }); return; }
    S.view = v; S.sub = false; VD.lista = VD.sort = ''; S.v = v === 'ver' ? VD : INI();
    marcaMenu();
    render();
    scrollTo({ top: 0 });
  }
  function render(nueva = false) {
    document.body.dataset.view = S.view;
    if (!SECS.length) return;
    if (S.view === 'fav') renderFav(); else if (S.view === 'seen') renderSeen(); else if (enLista()) renderVer(nueva); else renderFilas(nueva);
  }
  function renderLogin(msg = '') {
    document.body.classList.add('out');
    $('#sub').textContent = 'Tu videoteca de Plex';
    $('#app').innerHTML = `<section class="tile pair">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10 9.2v5.6l4.8-2.8z"/></svg>
      <h2>Conecta tu Plex</h2>
      <p>MiVID lee tus bibliotecas de películas y series (las tuyas y las que te comparten) para ayudarte a encontrar qué ver. Inicias sesión en la web oficial de Plex y la clave se queda solo en este dispositivo.</p>
      ${msg ? `<p style="color:var(--bad)">${esc(msg)}</p>` : ''}
      <button class="pill lime" data-act="login">${ico('play')}Conectar con Plex</button>
    </section>`;
  }
  function renderError(e) {
    $('#app').innerHTML = `<section class="tile pair"><h2>No llego a Plex</h2><p>${esc(e.message)}</p><button class="pill lime" data-act="retry">Reintentar</button></section>`;
  }
  function updateHead() {
    const sv = P.servers(), on = sv.filter((s) => s.uri);
    $('#srvName').textContent = on.length ? on.map((s) => s.name).join(' · ') : 'Sin servidor';
    $('#srvDot').className = `dot${!on.length ? ' bad' : on.length < sv.length ? ' warn' : ''}`;
    $('.macpill').title = sv.map((s) => `${s.name}${s.owned ? ' (tuyo)' : ' (compartido)'}${s.uri ? '' : ' · sin conexión'}`).join('\n');
    $('.macpill').dataset.act = 'servers';
    const t = (type) => visibleSecs(type).reduce((n, s) => n + s.size, 0);
    $('#sub').innerHTML = `<span class="ln"><b>${num(t('movie'))}</b> películas</span><span class="sep"> · </span><span class="ln"><b>${num(t('show'))}</b> series</span>`;
  }
  // Con lo guardado de la última vez se pinta al instante; luego se comprueba todo contra Plex
  async function connect(force = false) {
    document.body.classList.remove('out');
    const cached = force ? null : store.get('secs', null);
    if (cached?.length && P.servers().length === 0) await P.loadServers(false).catch(() => {});
    if (cached?.length && P.servers().length) { SECS = cached; updateHead(); render(); }
    else {
      $('#sub').textContent = 'Conectando con Plex…';
      if (!force || !$('#app .card')) $('#app').innerHTML = `<section class="tira"><div class="fh"><h2>Un momento…</h2></div><div class="frail">${'<span class="skel sk-p"></span>'.repeat(8)}</div></section>`;
    }
    $('#refresh').classList.add('spin');
    const donde = () => live().map((s) => `${s.id}|${s.uri}`).sort().join(), era = donde();
    try {
      await P.loadServers(true);
      if (era && donde() !== era) { LC.clear(); if (SECS.length && !force) render(); }   // otra red (wifi o móvil): lo pedido a la dirección vieja no llegará
      if (cached?.length && Date.now() - store.get('secsAt', 0) < 6 * 36e5) { updateHead(); loadFavs(true).catch(() => {}); return; }   // el recuento de bibliotecas, cada 6 horas
      const secs = await P.sections();
      if (!secs.length) throw new Error('No encuentro bibliotecas de películas o series en tus servidores');
      const faltan = SECS.filter((x) => !secs.some((y) => y.sid === x.sid) && P.servers().some((v) => v.id === x.sid)); secs.push(...faltan);   // si un servidor falla un momento, conserva las suyas
      const sig = (l) => l.map((x) => `${x.sid}|${x.key}|${x.title}`).sort().join(',');
      const changed = sig(secs) !== sig(SECS);
      SECS = secs; store.set('secs', secs); if (P.servers().every((v) => secs.some((x) => x.sid === v.id)) && !faltan.length) store.set('secsAt', Date.now());
      loadFavs(true).catch(() => {});
      updateHead();
      if (changed || force) render(force);
    } catch (e) {
      if (!P.connected()) renderLogin(e.message); else if (!SECS.length) renderError(e); else toast(e.message);
    } finally { $('#refresh').classList.remove('spin'); }
  }

  function bind() {
    // «Ver en Plex» en el móvil: abre la ficha en la app de Plex; si no está instalada, lo avisa
    document.addEventListener('click', (e) => {
      const a = MOVIL && e.target.closest('a[data-prk]');
      if (!a || a.dataset.watch) return;   // con watch.plex.tv el enlace normal ya abre la app
      e.preventDefault(); e.stopImmediatePropagation();
      const t0 = Date.now();
      const tm = setTimeout(() => { if (document.visibilityState === 'visible' && Date.now() - t0 < 4000) toast('No se ha abierto la app de Plex: ¿está instalada?'); }, 2500);
      document.addEventListener('visibilitychange', () => clearTimeout(tm), { once: true });
      location.href = P.appUrl(a.dataset.psid, a.dataset.prk);
    }, true);
    document.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-act],[data-view],[data-sid],[data-favtype],[data-favunw],[data-vt],[data-fila],[data-lista]');
      if (!t) return;
      const d = t.dataset;
      if (d.act) return act(t, d);
      if (d.view) return setView(d.view);
      if (d.lista) return abre({ lista: d.lista });
      if (d.fila) {
        const f = FD.find((x) => x.id === d.fila); if (!f) return;
        const g = PUESTA.get(claveF(f));
        return abre(f.go || g?.go || (S.view === 'inicio' ? { lista: f.lista, t: f.t } : { lista: f.lista }), S.view === 'inicio' ? g?.n || f.n : '');
      }
      if (d.sid && d.rk) { e.preventDefault(); return openItem(d.sid, d.rk); }
      if (d.vt) return cambia('t', d.vt);
      if (d.favtype) { S.favType = d.favtype; return renderFav(); }
      if (d.favunw) { S.favUnw = !S.favUnw; return renderFav(); }
    });
    async function act(t, d) {
      switch (d.act) {
        case 'login':
          try { t.classList.add('busy'); await P.login(); toast('Plex conectado'); connect(); }
          catch (err) { renderLogin(err.message); }
          break;
        case 'logout': P.logout(); SECS = []; store.set('secs', null); olvida(); window.caches?.delete('mivid-carteles'); closeSheet(); renderLogin(); toast('Plex desconectado'); break;
        case 'retry': connect(true); break;
        case 'close': closeSheet(); break;
        case 'zoom': openZoom(t); break;
        case 'servers': { const sv = P.servers(); toast(sv.length ? sv.map((s) => `${s.uri ? '●' : '○'} ${s.name}${s.uri ? '' : ': sin conexión'}`).join('   ') : 'Sin servidores'); break; }
        case 'trailer': openTrailer(d.src, d.ttl); break;
    case 'more': t.previousElementSibling?.classList.remove('clamp'); t.remove(); break;
    case 'person': {
          const sid = (sheetFor || '').split('|')[0]; if (!sid) return;
          openPerson({ sid, id: d.pid, kind: d.kind, name: d.name, tk: d.tk, thumb: d.thumb, from: d.from });
          break;
        }
        case 'elige': elige(); break;
        case 'otra': t.classList.add('busy'); elige(); break;
        case 'atras': atras(); break;
        case 'buscar': buscar(); break;
        case 'vistas': cambia('unw', S.v.unw ? '' : '1'); break;
        case 'limpia': Object.assign(S.v, { min: '', g: '', nota: '', anio: '', sec: '' }); repinta(); break;
        case 'sursee': {
          if (!surPick) break;
          t.classList.add('busy');
          try { const inPlex = await setSeen(surPick, true); toast(inPlex ? 'Marcada como vista en Plex. Ahí va otra' : 'Guardada como vista en MiVID. Ahí va otra'); elige(); }
          catch (err) { t.classList.remove('busy'); toast(`No se pudo: ${err.message}`); }
          break;
        }
        case 'svmore': S.sv.n += 120; paintSeenList(); break;
        case 'mark': {
          const c = t.closest('.card'); if (!c || t.classList.contains('busy')) break;
          const on = !t.classList.contains('on');
          t.classList.add('busy');
          try { const inPlex = await setSeen({ guid: c.dataset.guid, sid: c.dataset.sid, rk: c.dataset.rk, title: c.title }, on); toast(!on ? 'Marcada como no vista' : inPlex ? 'Marcada como vista' : 'Vista, guardada solo en MiVID'); }
          catch (err) { toast(`No se pudo: ${err.message}`); }
          finally { t.classList.remove('busy'); }
          break;
        }
        case 'fav': {
          const g = d.guid; if (!g || !g.startsWith('plex://')) { toast('Esta no se puede añadir: Plex no la reconoce'); break; }
          const on = !FAV.has(g);
          t.classList.add('busy');
          try {
            await P.setWatch(g, on);
            if (on) FAV.set(g, { guid: g, title: d.ftitle, type: d.ftype, year: Number(d.fyear) || null });
            else FAV.delete(g);
            store.set('favs', [...FAV.values()]); TASTE = null;
            const lbl = on ? 'Quitar de favoritos' : 'Añadir a favoritos';
            $$('.qa.fav').forEach((b) => { if (b.dataset.guid === g) { b.classList.toggle('on', on); b.title = lbl; b.setAttribute('aria-label', lbl); } });
            $$('#sheet .pill.heart').forEach((b) => { if (b.dataset.guid === g) { b.classList.toggle('on', on); b.innerHTML = `${ico('heart')}${on ? 'En favoritos' : 'Añadir a favoritos'}`; } });
            toast(on ? 'Añadida a favoritos' : 'Quitada de favoritos');
          } catch (err) { toast(`No se pudo: ${err.message}`); }
          finally { t.classList.remove('busy'); }
          break;
        }
        case 'nope': {
          const g = d.guid;
          if (S.nope.has(g)) S.nope.delete(g); else S.nope.add(g);
          store.set('nope', [...S.nope]); TASTE = null;
          const on = S.nope.has(g);
          t.classList.toggle('on', on);
          toast(on ? 'No volverá a salir en las recomendaciones' : 'Vuelve a las recomendaciones');
          $$(`.card`).forEach((c) => { if (c.dataset.guid === g) c.classList.toggle('nope', on); });
          break;
        }
        case 'seen': {
          const [sid, rk] = (sheetFor || '').split('|'); if (!sid) return;
          const now = d.seen !== '1';
          t.classList.add('busy');
          try {
            const inPlex = await setSeen({ guid: d.guid, sid, rk, title: d.title }, now);
            t.dataset.seen = now ? '1' : '0'; t.classList.toggle('on', now);
            t.innerHTML = `${ico('check')}${now ? 'Vista' : 'Marcar como vista'}`;
            toast(!now ? 'Marcada como no vista' : inPlex ? 'Marcada como vista' : 'Vista, guardada solo en MiVID');
          } catch (err) { toast(`No se pudo: ${err.message}`); }
          finally { t.classList.remove('busy'); }
          break;
        }
        default: break;
      }
    }
    $('#refresh').addEventListener('click', () => { if (P.connected()) { GENRES.clear(); LC.clear(); connect(true); } });
    document.addEventListener('input', (e) => { if (e.target.id === 'q') { clearTimeout(sT); sT = setTimeout(() => doSearch(e.target.value), 320); } else if (e.target.id === 'vq') { S.sv.q = e.target.value; S.sv.n = 120; paintSeenList(); } });
    document.addEventListener('change', (e) => {
      const d = e.target.dataset || {};
      if (d.sel) cambia(d.sel, e.target.value);
      else if (d.sv) { S.sv[d.sv] = e.target.value; S.sv.n = 120; paintSeenList(); }
    });
    // «Buscar» en el teclado del móvil: lo esconde y deja ver los resultados
    document.addEventListener('search', (e) => { if (e.target.id === 'q') doSearch(e.target.value); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.id === 'q') e.target.blur();
      if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
      else if (e.key === '/' && $('#sheet').hidden && !/input|textarea/i.test(document.activeElement?.tagName || '') && P.connected()) { e.preventDefault(); buscar(); }
    });
  }

  // ---------- tráiler ----------
  // De los extras de Plex: el original en inglés (los doblados llevan «Spanish/Spain…», «French…» en el título)
  const DOBLADO = /\((?:[a-z]+\/)?(?:spanish|french|german|italian|portuguese|japanese|korean|russian|polish|dutch|turkish|latin america)\b|castellano|español|doblad/i;
  function trailer(m) {
    const HLS = !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl'), url = (e) => (HLS && /^https:/.test(e.Media?.[0]?.url || '') ? e.Media[0].url : '');   // las de fuera llegan con su dirección
    const src = (e) => url(e) || e.Media?.[0]?.Part?.[0]?.key || '';
    const ok = (m.Extras?.Metadata || []).filter((e) => (e.subtype === 'trailer' || +e.extraType === 1) && (url(e) || /^\/services\/iva\//.test(src(e)) || /^(mp4|mov|m4v)$/.test(e.Media?.[0]?.container || '')));
    const en = ok.filter((e) => !DOBLADO.test(e.title || ''));
    const t = en.find((e) => /^\/services\/iva\//.test(src(e))) || en[0] || ok[0];
    return t ? { key: src(t), url: !!url(t), t: t.title || 'Tráiler', en: !DOBLADO.test(t.title || '') } : null;
  }
  async function otroTrailer(copias, key) {
    for (const o of copias) {
      const r = await P.api(o.sid, `/library/metadata/${o.rk}?includeExtras=1`).catch(() => null);
      const t = r && trailer(r.MediaContainer?.Metadata?.[0] || {});
      if (!t?.en || sheetFor !== key) continue;
      const html = `<button class="pill" data-act="trailer" data-src="${esc(P.media(o.sid, t.key))}" data-ttl="${esc(t.t)}">${ico('film')}Tráiler</button>`;
      const b = $('#sheet [data-act="trailer"]');
      if (b) b.outerHTML = html; else $('#sheet .acts a.pill.lime')?.insertAdjacentHTML('afterend', html);
      return;
    }
  }
  function openTrailer(src, ttl) {
    if (!src || $('#trailer')) return;
    const z = document.createElement('div');
    z.id = 'trailer';
    z.innerHTML = `<div class="zbg"></div><div class="tbox"><video src="${esc(src)}" controls autoplay playsinline preload="auto"></video><p>${esc(ttl || '')}</p></div><button class="rbtn close" aria-label="Cerrar el tráiler">${ico('x')}</button>`;
    document.body.append(z);
    const v = z.querySelector('video');
    v.addEventListener('error', () => { toast('No se ha podido cargar el tráiler'); close(); }, { once: true });
    requestAnimationFrame(() => requestAnimationFrame(() => z.classList.add('on')));
    const close = () => {
      if (!z.isConnected || z.classList.contains('off')) return;
      document.removeEventListener('keydown', onKey, true);
      v.pause(); z.classList.remove('on'); z.classList.add('off');
      setTimeout(() => { v.removeAttribute('src'); v.load(); z.remove(); }, 280);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    z.querySelector('.zbg').addEventListener('click', close);
    z.querySelector('.close').addEventListener('click', close);
  }

  // ---------- póster en grande ----------
  // Sale desde el póster de la ficha; se cierra tocando, con Esc o arrastrándolo hacia un lado, arriba o abajo.
  function openZoom(btn) {
    const small = btn.querySelector('img.ok');
    if (!small || $('#zoom')) return;
    const from = small.getBoundingClientRect();
    const z = document.createElement('div');
    z.id = 'zoom';
    z.innerHTML = `<div class="zbg"></div><img alt="" draggable="false" src="${esc(small.currentSrc || small.src)}">`;
    document.body.append(z);
    const im = z.querySelector('img'), bg = z.querySelector('.zbg');
    // tamaño final: lo más grande que quepa con proporción 2:3
    const W = innerWidth, H = innerHeight;
    const w = Math.min(W * 0.92, (H * 0.86) * 2 / 3), h = w * 3 / 2;
    const tx = (W - w) / 2, ty = (H - h) / 2;
    Object.assign(im.style, { width: w + 'px', height: h + 'px', left: tx + 'px', top: ty + 'px' });
    im.style.transition = 'none';
    im.style.transform = `translate(${from.left + from.width / 2 - W / 2}px, ${from.top + from.height / 2 - H / 2}px) scale(${from.width / w})`;
    small.style.visibility = 'hidden';
    requestAnimationFrame(() => requestAnimationFrame(() => { z.classList.add('on'); im.style.transition = ''; im.style.transform = ''; }));
    // la versión grande, cuando llegue
    if (btn.dataset.big) { const hi = new Image(); hi.onload = () => { if (im.isConnected) im.src = hi.src; }; hi.src = btn.dataset.big; }

    let x0 = null, y0 = 0, t0 = 0, dx = 0, dy = 0, moved = false, done = false;
    const close = (fly) => {
      if (done) return; done = true;
      document.removeEventListener('keydown', onKey, true);
      z.classList.remove('on'); z.classList.add('off');
      if (fly) {
        im.style.transition = 'transform .28s ease-in, opacity .28s';
        im.style.transform = `translate(${fly[0]}px, ${fly[1]}px) rotate(${fly[0] / 40}deg)`;
        im.style.opacity = '0';
      } else {
        const r = small.isConnected ? small.getBoundingClientRect() : null;
        im.style.transition = 'transform .3s cubic-bezier(.3, .7, .3, 1), opacity .3s';
        im.style.transform = r ? `translate(${r.left + r.width / 2 - W / 2}px, ${r.top + r.height / 2 - H / 2}px) scale(${r.width / w})` : 'scale(.8)';
        if (!r) im.style.opacity = '0';
      }
      setTimeout(() => { small.style.visibility = ''; z.remove(); }, 300);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    z.addEventListener('click', () => { if (!moved) close(); });
    z.addEventListener('touchstart', (e) => {
      if (e.touches.length > 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = performance.now(); dx = dy = 0; moved = false;
    }, { passive: true });
    z.addEventListener('touchmove', (e) => {
      if (x0 == null) return;
      if (e.cancelable) e.preventDefault();
      dx = e.touches[0].clientX - x0; dy = e.touches[0].clientY - y0;
      const d = Math.hypot(dx, dy);
      if (d > 6) moved = true;
      im.style.transition = 'none'; bg.style.transition = 'none';
      im.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 40}deg) scale(${Math.max(0.85, 1 - d / 1500)})`;
      bg.style.opacity = String(Math.max(0.1, 1 - d / 400));
    }, { passive: false });
    const end = () => {
      if (x0 == null) return;
      x0 = null;
      if (!moved) return;
      const d = Math.hypot(dx, dy), v = d / Math.max(1, performance.now() - t0);
      if (d > 110 || (v > 0.5 && d > 40)) {
        const k = Math.max(W, H) * 1.2 / Math.max(1, d);
        bg.style.transition = 'opacity .28s'; bg.style.opacity = '0';
        close([dx * k, dy * k]);
      } else {
        im.style.transition = 'transform .35s cubic-bezier(.2, .9, .25, 1.1)';
        im.style.transform = '';
        bg.style.transition = 'opacity .3s'; bg.style.opacity = '';
      }
      setTimeout(() => { moved = false; }, 60);
    };
    z.addEventListener('touchend', end, { passive: true });
    z.addEventListener('touchcancel', end, { passive: true });
  }


  // ---------- arrastrar hacia abajo para recargar (como en MiFUT) ----------
  // De la isla (o del borde superior si no hay) sale una gota que se estira; al soltar se separa en un
  // círculo con el indicador de carga y la aplicación se recarga entera, con la última versión.
  function pullToRefresh() {
    const NS = 'http://www.w3.org/2000/svg';
    const ind = document.createElement('div');
    ind.className = 'ptr'; ind.setAttribute('aria-hidden', 'true');
    const ticks = Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="-7.5" x2="0" y2="-4" transform="rotate(${i * 45})" opacity="${(0.25 + 0.75 * (i / 7)).toFixed(2)}"/>`).join('');
    ind.innerHTML = `<svg xmlns="${NS}"><g class="blob"><path/><path/></g><g class="spinner"><g class="ticks">${ticks}</g></g></svg>`;
    document.body.appendChild(ind);
    const svg = $('svg', ind), spin = $('.spinner', ind);
    const root = document.documentElement;
    const R = 17, H = 220;
    let W = innerWidth, AY = 0;
    const measure = () => {
      W = innerWidth; svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const pr = document.createElement('div');
      pr.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px);visibility:hidden';
      document.body.appendChild(pr); const st = pr.getBoundingClientRect().height; pr.remove();
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
      AY = standalone && st >= 50 ? st - 11 : standalone && st > 20 ? st - 14 : 0;
    };
    measure(); addEventListener('resize', measure);
    const [pCircle, pNeck] = [...ind.querySelectorAll('.blob path')];
    const shape = (cy, r, neck) => {
      const cx = W / 2, top = AY - 1.5;
      pCircle.setAttribute('d', `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 Z`);
      if (neck > 0.3 && cy - r * 0.4 > top) {
        const nw = neck, fil = 5 + nw * 0.9;
        const yb = Math.max(top + fil, cy - r * 0.55);
        pNeck.setAttribute('d', `M${cx - nw - fil},${top} Q${cx - nw},${top} ${cx - nw},${Math.min(top + fil, yb)}
          C${cx - nw},${(top + yb) / 2} ${cx - r * 0.8},${yb - 2} ${cx - r * 0.86},${yb + 2}
          L${cx - r * 0.6},${cy} L${cx + r * 0.6},${cy} L${cx + r * 0.86},${yb + 2}
          C${cx + r * 0.8},${yb - 2} ${cx + nw},${(top + yb) / 2} ${cx + nw},${Math.min(top + fil, yb)}
          Q${cx + nw},${top} ${cx + nw + fil},${top} Z`);
      } else pNeck.setAttribute('d', '');
      spin.setAttribute('transform', `translate(${cx},${cy})`);
    };
    const S_MAX = 82, S_TRIG = 64, HOLD_S = 2 * R + 12;
    const geo = (s) => {
      const cy = AY - R + s;
      const gap = cy - R - AY;
      const neck = gap <= 0 ? R * 0.8 : Math.max(2.6, R * 0.8 - gap * 0.4);
      const r = R * (0.72 + 0.28 * Math.min(1, s / (2 * R)));
      return [cy, r, neck];
    };
    let y0 = null, x0 = 0, off = 0, sNow = 0, active = false, busy = false;
    const setContent = (v, anim) => {
      root.classList.toggle('ptr-anim', !!anim);
      if (v > 0) root.classList.add('ptr-on');
      root.style.setProperty('--ptr', v.toFixed(1) + 'px');
    };
    const tween = (from, to, ms, fn, ease = (k) => 1 - Math.pow(1 - k, 3)) => new Promise((res) => {
      const st = performance.now();
      const tick = (now) => { const k = Math.min((now - st) / ms, 1); fn(from + (to - from) * ease(k)); if (k < 1) requestAnimationFrame(tick); else res(); };
      requestAnimationFrame(tick);
    });
    const back = (k) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
    const draw = (s) => { sNow = s; const [cy, r, n] = geo(s); shape(cy, r, n); ind.style.opacity = s > 1 ? '1' : '0'; };
    async function refresh() {
      busy = true;
      if (navigator.vibrate) navigator.vibrate(10);
      const p1 = tween(sNow, HOLD_S, 420, (s) => { const [cy] = geo(s); shape(cy, R, 0); sNow = s; }, back);
      setContent(24, true);
      ind.classList.add('loading');
      await p1;
      // recarga completa: antes se pide al service worker que mire si hay versión nueva de la app
      const upd = navigator.serviceWorker?.getRegistration?.().then((r) => r && r.update()).catch(() => {});
      await Promise.all([new Promise((r) => setTimeout(r, 650)), Promise.race([upd, new Promise((r) => setTimeout(r, 2500))])]);
      location.reload();
    }
    addEventListener('touchstart', (e) => {
      if (busy || e.touches.length > 1 || !$('#sheet').hidden || window.scrollY > 2) { y0 = null; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; off = 0; active = false;
    }, { passive: true });
    addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
      if (!active) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > dy) { y0 = null; return; } // gesto horizontal (carruseles): no es recargar
        if (dy < -4) { y0 = null; return; }
        if (dy < 8) return;
        if (window.scrollY > 2) { y0 = null; return; }
        active = true; root.classList.remove('ptr-anim');
      }
      if (e.cancelable) e.preventDefault();
      const d = Math.max(0, dy - 8);
      off = d < 90 ? d : 90 + (d - 90) * 0.4;
      const s = Math.min(S_MAX, off * 0.78);
      const armed = s >= S_TRIG;
      if (armed && !ind.classList.contains('armed') && navigator.vibrate) navigator.vibrate(6);
      ind.classList.toggle('armed', armed);
      draw(s);
      setContent(Math.min(off * 0.45, 60));
    }, { passive: false });
    const end = () => {
      if (y0 == null) return;
      y0 = null;
      if (!active) return;
      active = false;
      const armed = ind.classList.contains('armed');
      ind.classList.remove('armed');
      if (armed) { refresh(); return; }
      busy = true;
      setContent(0, true);
      tween(sNow, 0, 320, draw).then(() => { ind.style.opacity = '0'; root.classList.remove('ptr-anim', 'ptr-on'); busy = false; });
    };
    addEventListener('touchend', end, { passive: true });
    addEventListener('touchcancel', end, { passive: true });
  }

  // tarjetas sin nota de IMDb (la de su servidor era de Rotten Tomatoes): se piden de 3 en 3 y se pintan al llegar
  const imQ = new Map(); let imRun = 0, imSave = 0;
  function pideImdb() {
    $$('.card[data-imdb]').forEach((c) => { c.removeAttribute('data-imdb'); if (imdbOf(c.dataset.guid) === undefined) imQ.set(c.dataset.guid, [c.dataset.sid, c.dataset.rk]); });
    while (imRun < 3 && imQ.size) {
      const [g, [sid, rk]] = imQ.entries().next().value; imQ.delete(g); imRun++;
      P.api(sid, `/library/metadata/${rk}`).then((r) => {
        const im = (r.MediaContainer?.Metadata?.[0]?.Rating || []).find((x) => /^imdb:/.test(x.image || ''));
        IMR[g] = [im ? +im.value : 0, Date.now()];
        clearTimeout(imSave); imSave = setTimeout(() => {
          const ks = Object.keys(IMR);
          if (ks.length > 4000) { const keep = new Set(ks.sort((a, b) => IMR[b][1] - IMR[a][1]).slice(0, 4000)); ks.forEach((k) => { if (!keep.has(k)) IMR[k] = undefined; }); }
          store.set('imdbr', IMR);
        }, 800);
        if (im) $$(`.card[data-guid="${CSS.escape(g)}"] .cm`).forEach((cm) => { if (!cm.querySelector('.r')) cm.insertAdjacentHTML('beforeend', `<span class="r">${n1(+im.value)}</span>`); });
      }).catch(() => {}).finally(() => { imRun--; pideImdb(); });
    }
  }
  let imT = 0;
  new MutationObserver(() => { clearTimeout(imT); imT = setTimeout(pideImdb, 250); }).observe(document.body, { childList: true, subtree: true });

  async function boot() {
    bind();
    sheetSwipe();
    pullToRefresh();
    marcaMenu();
    if (await P.resumeLogin().catch(() => false)) toast('Plex conectado');
    if (!P.connected()) return renderLogin();
    connect();
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      // la app abre con lo guardado; si llega una versión nueva, entra al volver a ella
      let otra = false; const habia = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { otra = habia; });
      document.addEventListener('visibilitychange', () => { if (otra && document.visibilityState === 'visible') location.reload(); });
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  boot();
})();
