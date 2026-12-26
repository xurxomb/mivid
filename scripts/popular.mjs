// Lo más popular en España según JustWatch (movies y series), con sus ids de IMDb y TMDB.
// Se ejecuta en GitHub Actions una vez al día y deja data/popular.json para MiVid.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
mkdirSync('data', { recursive: true });

const Q = 'query GetPopularTitles($country: Country!, $first: Int!, $filter: TitleFilter, $language: Language!) { popularTitles(country: $country, first: $first, filter: $filter) { edges { node { content(country: $country, language: $language) { title originalReleaseYear externalIds { imdbId tmdbId } } } } } }';

async function popular(type, first, plat) {
  const r = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (MiVid; +https://xurxomb.github.io/mivid/)' },
    body: JSON.stringify({ operationName: 'GetPopularTitles', query: Q, variables: { country: 'ES', language: 'es', first, filter: { objectTypes: [type], ...(plat ? { packages: [plat] } : {}) } } }),
  });
  if (!r.ok) throw new Error(`JustWatch ${type}: HTTP ${r.status}`);
  const j = await r.json();
  return (j.data?.popularTitles?.edges || []).map((e, i) => {
    const c = e.node?.content || {};
    return { rank: i + 1, title: c.title, year: c.originalReleaseYear, imdb: c.externalIds?.imdbId || null, tmdb: c.externalIds?.tmdbId || null };
  }).filter((x) => x.imdb || x.tmdb);
}

const out = { source: 'JustWatch · España', updated: new Date().toISOString(), movie: await popular('MOVIE', 80), show: await popular('SHOW', 60) };
if (!out.movie.length || !out.show.length) throw new Error('JustWatch devolvió una lista vacía');

const file = 'data/popular.json';
const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
// En cartelera: lo que JustWatch da en cines, solo estrenos. Fuera los reestrenos y lo que lleva más de mes y medio y ya se puede ver en casa.
const Q_CINE = 'query Cartelera($country: Country!, $first: Int!, $filter: TitleFilter, $language: Language!) { popularTitles(country: $country, first: $first, filter: $filter) { edges { node { content(country: $country, language: $language) { title originalReleaseYear originalReleaseDate fullPath posterUrl(profile: S332, format: JPG) externalIds { imdbId tmdbId } } offers(country: $country, platform: WEB) { monetizationType } } } } }';
async function cartelera(country) {
  const r = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (MiVid; +https://xurxomb.github.io/mivid/)' },
    body: JSON.stringify({ operationName: 'Cartelera', query: Q_CINE, variables: { country, language: 'es', first: 100, filter: { objectTypes: ['MOVIE'], monetizationTypes: ['CINEMA'] } } }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const l = ((await r.json()).data?.popularTitles?.edges || []).map(({ node }) => ({ c: node.content, casa: node.offers.some((o) => /FLATRATE|RENT|BUY|FREE|ADS/.test(o.monetizationType)) }))
    .filter(({ c, casa }) => { const d = (Date.now() - Date.parse(c.originalReleaseDate)) / 864e5; return d >= 0 && d < (casa ? 46 : 270) && (c.externalIds?.imdbId || c.externalIds?.tmdbId); })
    .slice(0, 40).map(({ c }, i) => ({ rank: i + 1, title: c.title, year: c.originalReleaseYear, date: c.originalReleaseDate, imdb: c.externalIds.imdbId || null, tmdb: c.externalIds.tmdbId || null, img: c.posterUrl || '', url: c.fullPath || '' }));
  if (!l.length) throw new Error('lista vacía');
  return l;
}
out.cine = {};
for (const p of ['ES', 'US']) {
  try { out.cine[p.toLowerCase()] = await cartelera(p); } catch (e) {
    console.log(`Cartelera ${p}: ${e.message}`);
    if (prev?.cine?.[p.toLowerCase()]) out.cine[p.toLowerCase()] = prev.cine[p.toLowerCase()];
  }
}
// y lo mismo en cada plataforma; si una falla, se queda la lista anterior
const PLATS = ['nfx', 'mxx', 'prv', 'dnp', 'mp9', 'atp', 'sst', 'fil'];
out.plat = {};
for (const p of PLATS) {
  try {
    out.plat[p] = { movie: await popular('MOVIE', 60, p), show: await popular('SHOW', 60, p) };
  } catch (e) {
    console.log(`${p}: ${e.message}`);
    if (prev?.plat?.[p]) out.plat[p] = prev.plat[p];
  }
}
const firma = (o) => JSON.stringify({ ...o, updated: '' });
if (prev && firma(prev) === firma(out)) {
  console.log('Sin cambios');
} else {
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
  console.log(`OK: ${out.movie.length} películas, ${out.show.length} series, ${Object.keys(out.plat).length} plataformas, cartelera ${Object.values(out.cine).map((l) => l.length).join(' y ')}`);
}
