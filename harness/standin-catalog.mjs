// A stand-in for the catalog, with the reference demo's open titles, for the
// harness's pages of the app itself (README.md): the search page and a
// title's page, which place what the server's addons add.
//
// As a plugin of harness/vite.config.ts it answers what the pages ask of
// chino-api: the search, a title, and empty answers for the person's own
// lists; with the page's state=catalog-down the search fails, as a catalog
// that can't be reached. The buttons of the slot `search.empty` come from
// recorded/slots-search-empty.json, or with PORTAL set from that portal-api,
// as chino-api passes them on. So do the person's notices, from
// recorded/notices.json or that portal-api's /api/portal/me/notices, with a
// read, read all and a delete: recorded, they are kept until the harness
// stops; with PORTAL, portal-api makes them.
//
// Run by itself it answers portal-api, which reads a title at the catalog
// before it asks an addon for a section on that title's page
// (PORTAL_KATALOG_API_URL):
//
//   PORT=8082 node harness/standin-catalog.mjs
//
// Both answer the same titles. Some have a TMDB id, as the sample addon knows
// its titles by it; some have none, and demo-unknown has one the sample
// doesn't know.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** The library: the reference demo's open titles. */
export const TITLES = [
  { id: 'demo-sintel', type: 'movie', title: 'Sintel', year: 2010, minutes: 15, tmdb: '45745',
    genres: ['Animation', 'Fantasy'], description: 'A young woman searches the land for the baby dragon she once cared for.' },
  { id: 'demo-tears-of-steel', type: 'movie', title: 'Tears of Steel', year: 2012, minutes: 12, tmdb: '133701',
    genres: ['Science Fiction'], description: 'In a future Amsterdam, a group of scientists tries to save the world from an army of robots.' },
  { id: 'demo-big-buck-bunny', type: 'movie', title: 'Big Buck Bunny', year: 2008, minutes: 10, tmdb: '10378',
    genres: ['Animation', 'Comedy'], description: 'A large and gentle rabbit gets even with three rodents who spoil his day in the forest.' },
  { id: 'demo-elephants-dream', type: 'movie', title: 'Elephants Dream', year: 2006, minutes: 11, tmdb: '9761',
    genres: ['Animation'], description: 'Two men find their way through an endless machine, and see it in two different ways.' },
  { id: 'demo-spring', type: 'movie', title: 'Spring', year: 2019, minutes: 8, tmdb: '593048',
    genres: ['Animation', 'Fantasy'], description: 'A shepherd girl and her dog face ancient spirits to bring the spring back.' },
  { id: 'demo-cosmos-laundromat', type: 'movie', title: 'Cosmos Laundromat', year: 2015, minutes: 12,
    genres: ['Animation'], description: 'A sheep on a lonely island meets a salesman who offers him another life.' },
  { id: 'demo-coffee-run', type: 'movie', title: 'Coffee Run', year: 2020, minutes: 3,
    genres: ['Animation'], description: 'A morning, a cup of coffee, and a race against the clock.' },
  { id: 'demo-sprite-fright', type: 'movie', title: 'Sprite Fright', year: 2021, minutes: 10,
    genres: ['Animation', 'Horror'], description: 'Teenagers on a trip into the woods meet the small folk who live there.' },
  { id: 'demo-charge', type: 'movie', title: 'Charge', year: 2022, minutes: 4,
    genres: ['Animation', 'Action'], description: 'In a world short of energy, an old man guards the last of it.' },
  { id: 'demo-pioneer-one', type: 'series', title: 'Pioneer One', year: 2010, tmdb: '33050', episodes: 6,
    genres: ['Drama', 'Science Fiction'], description: 'A capsule falls from the sky, and the young man inside it says he grew up on Mars.' },
  { id: 'demo-unknown', type: 'movie', title: 'An open film the sample does not know', year: 2020, minutes: 5, tmdb: '1',
    genres: ['Animation'], description: 'A title whose TMDB id is none the sample addon knows.' },
];

const byId = (id) => TITLES.find((t) => t.id === id);

/** A title as katalog-api answers portal-api: its id, kind and identities. */
export function catalogTitle(t) {
  return { id: t.id, type: t.type, title: t.title, externalIds: t.tmdb ? { tmdb: t.tmdb } : {} };
}

/** What the stand-in answers portal-api for catalog id `id`; null where it holds no such title. */
function catalogAnswer(id) {
  const t = byId(id);
  return t ? catalogTitle(t) : null;
}

/** A title as chino-api answers the web: no artwork, so the app draws its stand-in. */
function item(t) {
  return {
    id: t.id,
    type: t.type,
    title: t.title,
    year: t.year,
    description: t.description,
    genres: t.genres,
    ...(t.minutes ? { duration_ms: t.minutes * 60_000 } : {}),
    cast: [],
  };
}

/** A name as the search reads one: lower case, without accents. */
const folded = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The titles whose name holds the words, those that begin with them first. */
function search(q) {
  const words = folded(q.trim());
  if (!words) return [];
  const found = TITLES.filter((t) => t.id !== 'demo-unknown' && folded(t.title).includes(words));
  return found.sort((a, b) => Number(!folded(b.title).startsWith(words)) - Number(!folded(a.title).startsWith(words)));
}

/** The episodes of a series: one season. */
function seasons(t) {
  return [
    {
      season: 1,
      episodes: Array.from({ length: t.episodes ?? 0 }, (_, i) => ({
        id: `${t.id}-s01e0${i + 1}`,
        type: 'episode',
        title: `Episode ${i + 1}`,
        parent_id: t.id,
        season_number: 1,
        episode_number: i + 1,
        duration_ms: 40 * 60_000,
      })),
    },
  ];
}

/** The titles like `t`: the other titles of the library of its kind that share a genre with it. */
function similar(t) {
  return TITLES.filter((o) => o.id !== t.id && o.id !== 'demo-unknown' && o.type === t.type && o.genres.some((g) => t.genres.includes(g))).map(item);
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

/** chino-api's answer to the web, for `url`; null for a path it doesn't stand in for.
 *  `down`: the catalog can't be searched (the page's state=catalog-down). */
async function answerWeb(url, portal, down) {
  const u = new URL(url, 'http://harness');
  const p = u.pathname;
  if (p === '/api/v1/search') {
    if (down) return [503, { error: 'the catalog did not answer' }];
    return [200, { items: search(u.searchParams.get('q') ?? '').map(item), people: [] }];
  }
  if (p === '/api/v1/extensions') {
    const slot = u.searchParams.get('slot') ?? '';
    let rows = [];
    if (portal) {
      try {
        const r = await fetch(`${portal}/api/portal/slots/${encodeURIComponent(slot)}`);
        rows = r.ok ? await r.json() : [];
      } catch {
        rows = [];
      }
    } else if (slot === 'search.empty') {
      rows = JSON.parse(readFileSync(join(here, 'recorded', 'slots-search-empty.json'), 'utf8')).body ?? [];
    }
    // On a platform the app and the portal share one origin; the harness's
    // page has its own, so an address on the portal's origin is its path.
    return [200, (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, url: String(row.url ?? '').replace(/^https?:\/\/[^/]+/, '') }))];
  }
  let m = /^\/api\/v1\/items\/([^/]+)\/similar$/.exec(p);
  if (m) {
    const t = byId(decodeURIComponent(m[1]));
    return t ? [200, { items: similar(t) }] : [404, { error: 'not found' }];
  }
  m = /^\/api\/v1\/items\/([^/]+)\/progress$/.exec(p);
  if (m) return [200, { position_sec: 0 }];
  m = /^\/api\/v1\/items\/([^/]+)$/.exec(p);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const t = byId(id);
    if (t) return [200, item(t)];
    // An episode, with its show: its page is the show's.
    const episode = TITLES.flatMap((s) => seasons(s).flatMap((season) => season.episodes)).find((e) => e.id === id);
    return episode ? [200, episode] : [404, { error: 'not found' }];
  }
  m = /^\/api\/v1\/series\/([^/]+)\/episodes$/.exec(p);
  if (m) {
    const t = byId(decodeURIComponent(m[1]));
    return t?.type === 'series' ? [200, { seasons: seasons(t) }] : [404, { error: 'not found' }];
  }
  if (p === '/api/v1/me/continue-watching') return [200, { items: [] }];
  if (p === '/api/v1/me/watchlists') return [200, { lists: [] }];
  if (p.startsWith('/api/v1/me/')) return [200, { items: [] }];
  if (p.startsWith('/api/v1/')) return [404, { error: 'not found' }];
  return null;
}

// ─── the notices ─────────────────────────────────────────────────────────────

/** What the recorded notices' reads and deletes made of them, until the
 *  harness stops. */
const noticesMade = { read: new Set(), deleted: new Set(), readAllAt: '' };

/** The notices as recorded (recorded/notices.json), with the reads and the
 *  deletes made since. */
function recordedNotices() {
  const body = JSON.parse(readFileSync(join(here, 'recorded', 'notices.json'), 'utf8')).body ?? {};
  const notices = (body.notices ?? [])
    .filter((n) => !noticesMade.deleted.has(n.id))
    .map((n) => (n.readAt === null && (noticesMade.readAllAt || noticesMade.read.has(n.id)) ? { ...n, readAt: noticesMade.readAllAt || new Date().toISOString() } : n));
  return { notices, unread: notices.filter((n) => n.readAt === null).length };
}

/** A notices change on the recorded notices: true where there was one to make. */
function makeRecorded(method, p) {
  if (method === 'POST' && p === '/api/v1/notices/read-all') {
    noticesMade.readAllAt = new Date().toISOString();
    return true;
  }
  const m = /^\/api\/v1\/notices\/([^/]+)(\/read)?$/.exec(p);
  if (!m || !recordedNotices().notices.some((n) => n.id === m[1])) return false;
  if (method === 'POST' && m[2]) noticesMade.read.add(m[1]);
  else if (method === 'DELETE' && !m[2]) noticesMade.deleted.add(m[1]);
  else return false;
  return true;
}

/**
 * chino-api's notices routes (GET /api/v1/notices, POST …/{id}/read, POST
 * …/read-all, DELETE …/{id}), as chino-api answers them: the list portal-api
 * answered, with `available`; a change portal-api made, 200 or 204. null for
 * another path.
 */
async function answerNotices(req, portal) {
  const u = new URL(req.url || '', 'http://harness');
  const p = u.pathname;
  if (p !== '/api/v1/notices' && !p.startsWith('/api/v1/notices/')) return null;
  const method = req.method || 'GET';
  if (!portal) {
    if (method === 'GET' && p === '/api/v1/notices') return [200, { ...recordedNotices(), available: true }];
    return makeRecorded(method, p) ? [200, {}] : [404, { error: 'no such notice' }];
  }
  const to = `${portal}/api/portal/me/notices${p.slice('/api/v1/notices'.length)}`;
  const headers = req.headers.authorization ? { Authorization: req.headers.authorization } : {};
  try {
    const r = await fetch(to, { method, headers });
    if (method === 'GET' && p === '/api/v1/notices') {
      if (!r.ok) return [200, { notices: [], unread: 0, available: false }];
      const body = await r.json();
      return [200, { notices: body.notices ?? [], unread: body.unread ?? 0, available: true }];
    }
    return [r.ok ? 200 : r.status === 404 ? 404 : 502, {}];
  } catch {
    return method === 'GET' ? [200, { notices: [], unread: 0, available: false }] : [502, {}];
  }
}

/** The plugin: chino-api's catalog for the harness's pages. */
export function standinCatalog({ portal }) {
  return {
    name: 'harness-standin-catalog',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const down = /(?:^|;\s*)harness-state=catalog-down(?:;|$)/.test(req.headers.cookie || '');
        void answerNotices(req, portal)
          .then((notices) => notices ?? answerWeb(req.url || '', portal, down))
          .then((answer) => (answer ? send(res, ...answer) : next()));
      });
    },
  };
}

// Run by itself: katalog-api's GET /api/v1/items/{id}, for portal-api.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT) || 8082;
  http
    .createServer((req, res) => {
      const m = /^\/api\/v1\/items\/([^/?]+)/.exec(req.url ?? '');
      const answer = m ? catalogAnswer(decodeURIComponent(m[1])) : null;
      if (!answer) return send(res, 404, { error: 'not found' });
      return send(res, 200, answer);
    })
    .listen(port, '127.0.0.1', () => console.log(`catalog stand-in on :${port}`));
}
