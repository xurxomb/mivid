// Lo más popular en España según JustWatch (movies y series), con sus ids de IMDb y TMDB.
// Se ejecuta en GitHub Actions una vez al día y deja data/popular.json para MiVid.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
mkdirSync('data', { recursive: true });

const Q = 'query GetPopularTitles($country: Country!, $first: Int!, $filter: TitleFilter, $language: Language!) { popularTitles(country: $country, first: $first, filter: $filter) { edges { node { content(country: $country, language: $language) { title originalReleaseYear externalIds { imdbId tmdbId } } } } } }';

async function popular(type, first, plat, country = 'ES') {
  const r = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (MiVid; +https://xurxomb.github.io/mivid/)' },
    body: JSON.stringify({ operationName: 'GetPopularTitles', query: Q, variables: { country, language: country === 'ES' ? 'es' : 'en', first, filter: { objectTypes: [type], ...(plat ? { packages: [plat] } : {}) } } }),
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
// lo más popular en EE. UU.; si falla, se queda la lista anterior
try {
  out.us = { movie: await popular('MOVIE', 80, null, 'US'), show: await popular('SHOW', 60, null, 'US') };
  if (!out.us.movie.length || !out.us.show.length) throw new Error('lista vacía');
} catch (e) {
  console.log(`US: ${e.message}`);
  if (prev?.us) out.us = prev.us; else delete out.us;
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
if (prev && JSON.stringify(prev.movie) === JSON.stringify(out.movie) && JSON.stringify(prev.show) === JSON.stringify(out.show) && JSON.stringify(prev.plat) === JSON.stringify(out.plat) && JSON.stringify(prev.us) === JSON.stringify(out.us)) {
  console.log('Sin cambios');
} else {
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
  console.log(`OK: ${out.movie.length} películas, ${out.show.length} series, ${Object.keys(out.plat).length} plataformas`);
}
