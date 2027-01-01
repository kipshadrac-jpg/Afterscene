// Fills the title lists: popular, new (just out) and soon (coming soon).
// With TMDB_API_KEY set, movies, popular shows and artwork come from TMDB, and TVmaze adds
// returning seasons. Without it, or if TMDB refuses the key, movies come from Apple's top
// movies and Wikidata, and shows from TVmaze. None of those need a key.
const { pool, rows, one } = require('./db');

const UA = 'Afterscene/1.0 (movie and TV community; catalogue import)';
const DAY = 864e5;
const day = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const wait = ms => new Promise(r => setTimeout(r, ms));
const text = html => String(html || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();

async function getJson(url, headers = {}, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', ...headers }, signal: AbortSignal.timeout(45000) });
      if (r.ok) return await r.json();
      const e = new Error(`${new URL(url).host} answered ${r.status}`);
      e.final = r.status < 500 && r.status !== 429;
      throw e;
    } catch (e) {
      if (e.final || i >= tries) throw e;
      await wait(3000 * i);
    }
  }
}

/* ---- TMDB ---- */
const GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science fiction', 53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action', 10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Science fiction', 10766: 'Soap', 10767: 'Talk', 10768: 'War' };
// Forgive a key pasted with quotes, spaces or the word Bearer.
const tmdbKey = () => (process.env.TMDB_API_KEY || '').replace(/["'\s]/g, '').replace(/^bearer/i, '');
function tmdb(path, params = {}) {
  const key = tmdbKey(), u = new URL('https://api.themoviedb.org/3/' + path);
  for (const k in params) u.searchParams.set(k, params[k]);
  if (key.startsWith('ey')) return getJson(u.href, { authorization: 'Bearer ' + key });
  u.searchParams.set('api_key', key);
  return getJson(u.href);
}
const fromTmdb = (t, kind) => ({
  kind, source: 'tmdb', source_url: `https://www.themoviedb.org/${kind}/${t.id}`,
  name: t.title || t.name, overview: t.overview || '',
  genres: [...new Set((t.genre_ids || []).map(g => GENRES[g]).filter(Boolean))].slice(0, 3),
  poster: t.poster_path && 'https://image.tmdb.org/t/p/w342' + t.poster_path,
  backdrop: t.backdrop_path && 'https://image.tmdb.org/t/p/w780' + t.backdrop_path,
  first_date: t.release_date || t.first_air_date || null,
  release_date: t.release_date || t.first_air_date || null, popularity: t.popularity || 0
});
const DULL = [10763, 10767]; // news and talk shows
async function tmdbLists(kind) {
  const out = { popular: [], new: [], soon: [] }, f = kind === 'movie' ? 'primary_release_date' : 'first_air_date';
  const range = (a, b) => ({ [f + '.gte']: day(a), [f + '.lte']: day(b), sort_by: 'popularity.desc', include_adult: 'false' });
  const jobs = [1, 2, 3].flatMap(page => [['popular', `trending/${kind}/week`, { page }], ['new', 'discover/' + kind, { ...range(-45, 0), page }], ['soon', 'discover/' + kind, { ...range(1, 180), page }]]);
  const got = await Promise.all(jobs.map(([, path, q]) => tmdb(path, q)));
  jobs.forEach(([list], i) => out[list].push(...got[i].results.filter(t => t.poster_path && !t.adult && !(t.genre_ids || []).some(g => DULL.includes(g))).map(t => fromTmdb(t, kind))));
  return out;
}
// Finds posters for titles that came without one. Each is looked up at most once a week.
async function fillArt(limit = 250) {
  const bare = await rows("SELECT id,kind,name,first_date FROM titles WHERE poster IS NULL AND (art_checked_at IS NULL OR art_checked_at < now() - interval '7 days') ORDER BY EXISTS (SELECT 1 FROM title_lists l WHERE l.title_id=titles.id) DESC, popularity DESC LIMIT $1", [limit]);
  let found = 0;
  const look = async t => {
    const year = t.first_date ? +t.first_date.slice(0, 4) : 0;
    const { results } = await tmdb('search/' + t.kind, { query: t.name, include_adult: 'false' });
    const near = results.map(r => ({ r, y: +(r.release_date || r.first_air_date || '0').slice(0, 4) })).filter(({ r, y }) => r.poster_path
      && [r.title, r.name, r.original_title, r.original_name].some(n => n && plain(n) === plain(t.name)) && (!year || !y || Math.abs(y - year) <= 1));
    const hit = near[0] && fromTmdb(near[0].r, t.kind);
    if (hit) found++;
    await one(`UPDATE titles SET art_checked_at=now(), poster=COALESCE($2,poster), backdrop=COALESCE(backdrop,$3), overview=CASE WHEN length($4) > length(overview) THEN $4 ELSE overview END,
      genres=CASE WHEN genres='{}' THEN $5 ELSE genres END WHERE id=$1`, [t.id, hit ? hit.poster : null, hit ? hit.backdrop : null, hit ? hit.overview.slice(0, 2000) : '', hit ? hit.genres : []]);
  };
  for (let i = 0; i < bare.length; i += 8) await Promise.all(bare.slice(i, i + 8).map(look));
  return found;
}

/* ---- Sources that need no key ---- */
const SKIP = new Set(['News', 'Sports', 'Talk Show', 'Panel Show', 'Variety', 'Award Show']);
const fromTvmaze = (s, ep) => ({
  kind: 'tv', source: 'tvmaze', source_url: s.url, name: s.name, overview: text(s.summary),
  genres: (s.genres || []).slice(0, 3), poster: s.image && s.image.medium, backdrop: null,
  first_date: s.premiered || null, release_date: (ep && ep.airdate) || s.premiered || null,
  release_note: ep && ep.season > 1 && ep.season < 200 ? 'Season ' + ep.season : null, popularity: s.weight || 0
});
const COUNTRIES = ['US', 'GB', 'CA', 'AU', 'IN', 'KR', 'JP', 'KE', 'NG', 'ZA', 'GH', 'FR', 'DE', 'BR', 'MX', 'AE'];
async function tvmazeLists(problems) {
  const popular = new Map(), fresh = new Map(), soon = new Map(), today = day(0), from = day(-10), to = day(7);
  const take = eps => {
    for (const ep of eps) {
      const s = ep.show || (ep._embedded && ep._embedded.show);
      if (!s || !ep.airdate || SKIP.has(s.type)) continue;
      if (ep.airdate >= from && ep.airdate <= to) popular.set(s.id, fromTvmaze(s));
      if (ep.number !== 1) continue;
      if (ep.airdate <= today) fresh.set(s.id, fromTvmaze(s, ep));
      else if (ep.airdate <= day(60) && !(soon.has(s.id) && soon.get(s.id).release_date <= ep.airdate)) soon.set(s.id, fromTvmaze(s, ep));
    }
  };
  // Every known future episode, in every country, in one call.
  try { take(await getJson('https://api.tvmaze.com/schedule/full', {}, 2)); } catch (e) { problems.push(e.message); }
  for (let n = -30; n <= 0; n++) {
    // Streaming services worldwide, plus broadcast TV. Older days only need the season starts from streaming and the biggest markets.
    const urls = [`https://api.tvmaze.com/schedule/web?date=${day(n)}`, ...COUNTRIES.slice(0, n >= -10 ? COUNTRIES.length : 2).map(c => `https://api.tvmaze.com/schedule?country=${c}&date=${day(n)}`)];
    for (const url of urls) {
      await wait(520); // TVmaze allows 20 calls per 10 seconds
      try { take(await getJson(url, {}, 2)); } catch (e) { problems.push(e.message); }
    }
  }
  const top = m => [...m.values()].sort((a, b) => b.popularity - a.popularity).slice(0, 60);
  return { popular: top(popular), new: top(fresh), soon: top(soon) };
}
const fromApple = (r, i) => ({
  kind: 'movie', source: 'apple', source_url: r.url, name: r.name.replace(/\s*\((19|20)\d\d\)$/, ''), overview: text(r.overview),
  genres: r.genre ? [r.genre] : [], poster: r.art && r.art.replace(/\/\d+x\d+bb\.(png|jpg)$/, '/400x600bb.jpg'), backdrop: null,
  first_date: r.date || null, release_date: r.date || null, popularity: 100 - i
});
// One chart from several countries: a movie climbs by ranking high in more of them.
async function appleTop(problems) {
  const chart = new Map();
  for (const store of ['us', 'gb', 'ca', 'au', 'ke', 'ng', 'za', 'gh', 'in', 'jp', 'kr', 'fr', 'de', 'br', 'mx', 'ae']) {
    let list;
    try { list = (await getJson(`https://itunes.apple.com/${store}/rss/topmovies/limit=100/json`)).feed.entry || []; } catch (e) { problems.push(e.message); continue; }
    list.forEach((e, i) => {
      const t = fromApple({ name: e['im:name'].label, url: e.id.label, overview: e.summary && e.summary.label, genre: e.category && e.category.attributes.label, art: e['im:image'].at(-1).label, date: e['im:releaseDate'] && e['im:releaseDate'].label.slice(0, 10) }, i);
      const k = plain(t.name) + (t.release_date || '').slice(0, 4), known = chart.get(k);
      if (known) known.popularity += t.popularity; else chart.set(k, t);
    });
  }
  return [...chart.values()].sort((a, b) => b.popularity - a.popularity);
}
async function wikidataFilms(from, to) {
  const q = `SELECT ?movie ?movieLabel ?movieDescription ?d ?links WHERE {
    { SELECT ?movie (MIN(?date) AS ?d) (SAMPLE(?l) AS ?links) WHERE {
        ?movie wdt:P577 ?date; wdt:P31 wd:Q11424; wikibase:sitelinks ?l.
        FILTER(?date >= "${from}T00:00:00Z"^^xsd:dateTime && ?date <= "${to}T00:00:00Z"^^xsd:dateTime)
        FILTER NOT EXISTS { ?movie wdt:P577 ?e. FILTER(?e < "${from}T00:00:00Z"^^xsd:dateTime) }
      } GROUP BY ?movie ORDER BY DESC(?links) LIMIT 90 }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,es,fr,de,pt,it,hi,ja,ko,zh,ar". }
  } ORDER BY DESC(?links)`;
  const j = await getJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
  return j.results.bindings
    // Wikidata stores "January 2027" and "2027" as the 1st, so those dates can't be trusted.
    .filter(b => !/^Q\d+$/.test(b.movieLabel.value) && b.d.value.slice(8, 10) !== '01')
    .map(b => ({
      kind: 'movie', source: 'wikidata', source_url: b.movie.value, name: b.movieLabel.value.replace(/\s*\([^)]*(film|movie|película)[^)]*\)$/i, ''),
      overview: b.movieDescription ? b.movieDescription.value[0].toUpperCase() + b.movieDescription.value.slice(1) + '.' : '', genres: [],
      poster: null, backdrop: null, first_date: b.d.value.slice(0, 10), release_date: b.d.value.slice(0, 10), popularity: +b.links.value
    }));
}
async function openMovies(problems) {
  const lists = { popular: [], new: [], soon: [] };
  const attempt = async fn => { try { await fn(); } catch (e) { problems.push(e.message); } };
  await attempt(async () => {
    const top = await appleTop(problems);
    lists.popular.push(...top.slice(0, 60));
    lists.new.push(...top.filter(t => t.release_date >= day(-120) && t.release_date <= day(0)));
  });
  await attempt(async () => { lists.new.push(...(await wikidataFilms(day(-45), day(0))).slice(0, 40)); });
  await attempt(async () => { lists.soon.push(...(await wikidataFilms(day(1), day(180))).slice(0, 60)); });
  return lists;
}

/* ---- Saving ---- */
const plain = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// The same movie from two sources lands on one community. Dates can differ by a year between sources.
async function save(t) {
  if (!t.name) return null;
  const year = t.first_date ? +t.first_date.slice(0, 4) : 0, base = `${t.kind}:${plain(t.name)}:`;
  const near = year ? [year, year - 1, year + 1, 0].map(y => base + y) : [base + 0];
  const hit = await one('SELECT match_key FROM titles WHERE match_key = ANY($1) ORDER BY array_position($1, match_key) LIMIT 1', [near]);
  const row = await one(`INSERT INTO titles (match_key,kind,name,overview,genres,poster,backdrop,first_date,release_date,release_note,source,source_url,popularity)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (match_key) DO UPDATE SET name=EXCLUDED.name,
      overview=CASE WHEN length(EXCLUDED.overview) >= length(titles.overview) OR EXCLUDED.source='tmdb' THEN EXCLUDED.overview ELSE titles.overview END,
      genres=CASE WHEN EXCLUDED.genres='{}' THEN titles.genres ELSE EXCLUDED.genres END,
      poster=CASE WHEN titles.poster LIKE 'https://image.tmdb.org/%' AND EXCLUDED.source<>'tmdb' THEN titles.poster ELSE COALESCE(EXCLUDED.poster,titles.poster) END, backdrop=COALESCE(EXCLUDED.backdrop,titles.backdrop),
      first_date=COALESCE(EXCLUDED.first_date,titles.first_date), release_date=COALESCE(EXCLUDED.release_date,titles.release_date),
      release_note=EXCLUDED.release_note, source=EXCLUDED.source, source_url=EXCLUDED.source_url, popularity=EXCLUDED.popularity, updated_at=now()
    RETURNING id`,
  [hit ? hit.match_key : base + year, t.kind, t.name.slice(0, 200), t.overview.slice(0, 2000), t.genres, t.poster || null, t.backdrop || null, t.first_date || null, t.release_date || null, t.release_note || null, t.source, t.source_url || null, t.popularity]);
  return row.id;
}

// Replaces the lists for one kind. A list that came back empty keeps what it had.
async function store(c, kind, lists) {
  let added = 0;
  for (const list of ['popular', 'new', 'soon']) {
    const ids = [];
    // "popular" first and dated lists last, so the season note and date stay with the title.
    for (const t of lists[list]) { const id = await save(t); if (id && !ids.includes(id)) ids.push(id); }
    if (!ids.length) continue;
    added += ids.length;
    await c.query('BEGIN');
    await c.query('DELETE FROM title_lists l USING titles t WHERE t.id=l.title_id AND l.list=$1 AND t.kind=$2', [list, kind]);
    await c.query('INSERT INTO title_lists (list,title_id,rank) SELECT $1, id, n FROM unnest($2::int[]) WITH ORDINALITY x(id,n)', [list, ids]);
    await c.query('COMMIT');
  }
  return added;
}
async function runImport() {
  const c = await pool.connect();
  try {
    if (!(await c.query('SELECT pg_try_advisory_lock(7201) ok')).rows[0].ok) return { busy: true };
    try {
      const problems = [];
      let added = 0, movies = null, shows = null;
      if (tmdbKey()) {
        try { movies = await tmdbLists('movie'); shows = await tmdbLists('tv'); }
        catch (e) { movies = shows = null; problems.push(/ 401$/.test(e.message) ? "TMDB didn't accept the key, so the open sources were used. Check the key in the Napiur panel" : `TMDB failed (${e.message}), so the open sources were used`); }
      }
      const usedTmdb = !!shows, source = usedTmdb ? 'TMDB and TVmaze' : 'TVmaze, Apple and Wikidata';
      // Movies are quick, so people see them while the TV schedules are still coming in.
      added += await store(c, 'movie', movies || await openMovies(problems));
      if (usedTmdb) added += await store(c, 'tv', shows);
      await c.query('INSERT INTO imports (source,added,problems) VALUES ($1,$2,$3)', [source, added, problems.join('; ')]);
      const { rows: [entry] } = await c.query('SELECT max(id) id FROM imports');
      const tv = await tvmazeLists(problems), merge = k => [...tv[k], ...(usedTmdb ? shows[k] : [])];
      added += await store(c, 'tv', { popular: usedTmdb ? shows.popular : tv.popular, new: mix(tv.new, usedTmdb ? shows.new : []), soon: merge('soon') });
      if (usedTmdb) { try { await fillArt(); } catch (e) { problems.push('Some posters are missing (' + e.message + ')'); } }
      const { rows: [n] } = await c.query('SELECT count(*)::int n FROM title_lists'), said = [...new Set(problems)].slice(0, 5).join('; ');
      await c.query('UPDATE imports SET added=$2, problems=$3, finished_at=now() WHERE id=$1', [entry.id, n.n, said]);
      if (!added) throw new Error('No titles came back. ' + said);
      return { source, added: n.n, problems: said };
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { await c.query('SELECT pg_advisory_unlock(7201)'); }
  } finally { c.release(); }
}
// Takes turns between two lists.
const mix = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);
// True when the lists are empty, or were made before a working TMDB key arrived, or are over a day old.
async function isDue() {
  const last = await one("SELECT source, problems, finished_at < now() - interval '26 hours' AS old FROM imports ORDER BY id DESC LIMIT 1");
  return !last || last.old || !await one('SELECT 1 FROM title_lists LIMIT 1') || (!!tmdbKey() && !last.source.startsWith('TMDB'));
}

async function wikidataSearch(q) {
  const words = q.replace(/["\\\p{Cc}]/gu, ' ').trim();
  if (!words) return [];
  const j = await getJson('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(`SELECT ?movie ?movieLabel ?movieDescription (MIN(?date) AS ?d) ?links WHERE {
    SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch"; mwapi:search "${words}"; mwapi:language "en"; mwapi:limit "40". ?movie wikibase:apiOutputItem mwapi:item. }
    ?movie wdt:P31/wdt:P279* wd:Q11424; wdt:P577 ?date; wikibase:sitelinks ?links.
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,es,fr,de,pt,it,hi,ja,ko,zh,ar". }
  } GROUP BY ?movie ?movieLabel ?movieDescription ?links ORDER BY DESC(?links) LIMIT 12`), {}, 1);
  return j.results.bindings.filter(b => !/^Q\d+$/.test(b.movieLabel.value)).map(b => {
    const d = b.d.value.slice(0, 10), about = b.movieDescription ? b.movieDescription.value : '';
    return { kind: 'movie', source: 'wikidata', source_url: b.movie.value, name: b.movieLabel.value, overview: about && about[0].toUpperCase() + about.slice(1) + '.', genres: [], poster: null, backdrop: null, first_date: d, release_date: d.endsWith('-01') ? null : d, popularity: +b.links.value };
  });
}

// Looks outside the imported lists, so any title can get a community.
const asked = new Map();
async function searchOutside(q) {
  const k = q.toLowerCase();
  if (asked.get(k) > Date.now() - 36e5) return;
  if (asked.size > 2000) asked.clear();
  asked.set(k, Date.now());
  let found = null;
  if (tmdbKey()) {
    try { found = (await tmdb('search/multi', { query: q, include_adult: 'false' })).results.filter(r => r.media_type === 'movie' || r.media_type === 'tv').slice(0, 14).map(r => fromTmdb(r, r.media_type)); }
    catch (e) { console.error('TMDB search failed, using the open sources:', e.message); }
  }
  if (!found) {
    found = [];
    const [tv, movies, more] = await Promise.allSettled([
      getJson('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q), {}, 1),
      getJson('https://itunes.apple.com/search?media=movie&entity=movie&limit=10&term=' + encodeURIComponent(q), {}, 1),
      wikidataSearch(q)]);
    if ([tv, movies, more].some(r => r.status !== 'fulfilled')) asked.delete(k); // ask again next time
    if (tv.status === 'fulfilled') found.push(...tv.value.slice(0, 10).map(r => fromTvmaze(r.show)));
    if (more.status === 'fulfilled') found.push(...more.value); else console.error('Wikidata search:', more.reason.message);
    if (movies.status === 'fulfilled') found.push(...movies.value.results.filter(r => r.trackName).map(r => fromApple({ name: r.trackName, url: r.trackViewUrl, overview: r.longDescription, genre: r.primaryGenreName, art: r.artworkUrl100, date: r.releaseDate && r.releaseDate.slice(0, 10) }, 90)));
  }
  for (const t of found) {
    const known = await one('SELECT 1 FROM titles t JOIN title_lists l ON l.title_id=t.id WHERE lower(t.name)=lower($1) AND t.kind=$2 AND ($3::date IS NULL OR t.first_date IS NULL OR abs(extract(year FROM t.first_date)-extract(year FROM $3::date))<=1)', [t.name, t.kind, t.first_date || null]);
    if (!known) await save(t); // leave listed titles alone: their dates come from the import
  }
}
module.exports = { runImport, searchOutside, isDue };
