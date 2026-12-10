// Answers the harness's page as chino-api and portal-api answered, from
// recorded/ (record.mjs): /api/config says `features.extensions`, the list
// and each content come as they were recorded, and the pictures as they were
// fetched. Vite runs it as a plugin of harness/vite.config.ts; with PORTAL set,
// /api/portal goes to that portal-api instead, and only /api/config is
// answered here.
//
// Three cookies the page sets choose what is answered:
//   harness-kept=1    the answers recorded after three titles were kept
//   harness-list=     the list recorded as list-<name>: discover-off, the
//                     list after an admin switched the page discover off
//   harness-state=    loading   no answer, ever
//                     unreachable  the connection closed, as a server out of reach
//                     failed    502, the addon didn't answer
//                     gone      404, the contribution is no longer there
//                     empty     the content with nothing in it
//                     long      every text as long as its field takes, cut by portal-api with "…"
//                     nopicture no picture, one of another host's, and one that isn't there
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), 'recorded');
const LIST = '/api/portal/contributions/chino';

function load() {
  const answers = [];
  for (const file of readdirSync(here)) {
    if (!file.endsWith('.json') || file === 'pictures.json') continue;
    const name = file.slice(0, -'.json'.length);
    answers.push({ name, ...JSON.parse(readFileSync(join(here, file), 'utf8')) });
  }
  return { answers, pictures: JSON.parse(readFileSync(join(here, 'pictures.json'), 'utf8')) };
}

/** Whether two addresses are one: the same path and values, in any order. */
function same(a, b) {
  const norm = (u) => {
    const [path, query = ''] = u.split('?');
    return `${path}?${[...new URLSearchParams(query)].map(([k, v]) => `${k}=${v}`).sort().join('&')}`;
  };
  return norm(a) === norm(b);
}

/** Recorded after the keeps: kept, and the -kept answers. */
const afterKeeping = (name) => name === 'kept' || name.endsWith('-kept');

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(v.join('='));
  }
  return out;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

// ─── the states ──────────────────────────────────────────────────────────────

const WORDS = 'An open title, told at the length of the longest text the field takes, and then some more words ';

/** A text as portal-api gives one longer than its field: `limit` characters, the last "…". */
function long(limit) {
  return Array.from(WORDS.repeat(Math.ceil(limit / WORDS.length) + 1)).slice(0, limit - 1).join('') + '…';
}

function longCard(card) {
  return { ...card, title: long(80), line: long(40), ...(card.badge ? { badge: { ...card.badge, text: long(12) } } : {}) };
}

function longActions(actions) {
  return actions?.map((a) => ({ ...a, label: long(24), ...(a.confirm ? { confirm: long(200) } : {}) }));
}

function lengthen(body) {
  switch (body.template) {
    case 'cards':
      return { ...body, items: body.items.map(longCard) };
    case 'facts':
      return { ...body, facts: body.facts.map((f) => ({ label: long(24), ...(f.time ? { time: f.time } : { text: long(80) }) })) };
    case 'rows':
      return { ...body, rows: body.rows.map((r) => ({ title: long(40), items: r.items.map(longCard) })) };
    case 'list':
      return {
        ...body,
        items: body.items.map((i) => ({
          ...i,
          title: long(80),
          line: long(40),
          note: long(80),
          ...(i.status ? { status: { ...i.status, text: long(24) } } : {}),
          ...(i.actions ? { actions: longActions(i.actions) } : {}),
        })),
      };
    case 'detail':
      return {
        ...body,
        title: long(120),
        text: long(600),
        facts: body.facts?.map((f) => ({ ...f, text: long(40) })),
        ...(body.status ? { status: { ...body.status, text: long(24) } } : {}),
        actions: longActions(body.actions),
        sections: body.sections?.map((s) => ({ title: long(40), items: s.items.map(longCard) })),
      };
  }
  return body;
}

/** The first card or row without a picture, the second with another host's, the third with one portal-api doesn't have. */
function withoutPictures(items) {
  return items.map((item, i) => {
    const { picture, ...rest } = item;
    if (i === 0) return rest;
    if (i === 1) return { ...rest, picture: 'https://elsewhere.example/poster.png' };
    if (i === 2) return { ...rest, picture: `${LIST}/sample/pictures/s1.not-there` };
    return item;
  });
}

function unpictured(body) {
  switch (body.template) {
    case 'cards':
    case 'list':
      return { ...body, items: withoutPictures(body.items) };
    case 'rows':
      return { ...body, rows: body.rows.map((r) => ({ ...r, items: withoutPictures(r.items) })) };
    case 'detail': {
      const { picture, ...rest } = body;
      return { ...rest, sections: body.sections?.map((s) => ({ ...s, items: withoutPictures(s.items) })) };
    }
  }
  return body;
}

function emptied(body) {
  switch (body.template) {
    case 'cards':
    case 'list':
      return { ...body, items: [] };
    case 'facts':
      return { ...body, facts: [] };
    case 'rows':
      return { ...body, rows: [] };
  }
  return body;
}

// ─── the plugin ──────────────────────────────────────────────────────────────

export function recordedPortal({ live }) {
  return {
    name: 'harness-recorded-portal',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url || '';
        if (url === '/api/config') {
          return send(res, 200, { apiBase: '', oidcEnabled: false, features: { extensions: true } });
        }
        if (live || !url.startsWith('/api/portal/')) return next();

        const { answers, pictures } = load();
        const jar = cookies(req);
        const state = jar['harness-state'] || '';
        const kept = jar['harness-kept'] === '1';

        // The list, with its tag.
        if (url === `${LIST}?schema=1`) {
          const list = answers.find((a) => a.name === `list-${jar['harness-list']}`) ?? answers.find((a) => a.name === 'list');
          if (req.headers['if-none-match'] === list.headers.etag) return send(res, 304, undefined, { ETag: list.headers.etag });
          return send(res, 200, list.body, { ETag: list.headers.etag });
        }

        // A picture, by the address it was sealed at.
        const picture = pictures[url.split('?')[0]];
        if (url.includes('/pictures/')) {
          if (!picture) return send(res, 404, { code: 'no_such_contribution' });
          res.writeHead(200, { 'Content-Type': picture['content-type'], 'Cache-Control': picture['cache-control'] });
          return res.end(readFileSync(join(here, 'pictures', picture.file)));
        }

        if (req.method !== 'GET') return send(res, 404, { code: 'no_such_contribution' });
        if (state === 'loading') {
          req.on('close', () => res.destroy());
          return;
        }
        if (state === 'unreachable') return req.socket.destroy();
        if (state === 'failed') return send(res, 502, { code: 'addon_failed' });
        if (state === 'gone') return send(res, 404, { code: 'no_such_contribution' });

        const recordedFor = answers.filter((a) => a.request.method === 'GET' && same(a.request.path, url) && a.status === 200);
        let answer = recordedFor.find((a) => afterKeeping(a.name) === kept) ?? recordedFor[0];
        // Words the sample found nothing for, as it answers them.
        if (!answer && url.startsWith(`${LIST}/sample/find?`)) answer = answers.find((a) => a.name === 'find-none');
        if (!answer) {
          const refused = answers.find((a) => same(a.request.path, url));
          return refused ? send(res, refused.status, refused.body) : send(res, 404, { code: 'no_such_contribution' });
        }
        let body = answer.body;
        if (state === 'empty') body = emptied(body);
        if (state === 'long') body = lengthen(body);
        if (state === 'nopicture') body = unpictured(body);
        return send(res, 200, body);
      });
    },
  };
}
