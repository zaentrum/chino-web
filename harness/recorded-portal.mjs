// Answers the harness's page as chino-api and portal-api answered, from
// recorded/ (record.mjs): /api/config says `features.extensions`, the list
// and each content come as they were recorded, and the pictures as they were
// fetched. Vite runs it as a plugin of harness/vite.config.ts; with PORTAL set,
// /api/portal goes to that portal-api instead, and only /api/config is
// answered here.
//
// Five cookies the page sets choose what is answered:
//   harness-kept=1    the answers recorded after three titles were kept; a
//                     keep the harness answers sets it, so the page read again
//                     shows the title kept, and a let go clears it
//   harness-list=     the list recorded as list-<name>: discover-off, the
//                     list after an admin switched the page discover off;
//                     none, after every contribution of the sample was
//                     switched off
//   harness-state=    loading   no answer, ever
//                     unreachable  the connection closed, as a server out of reach
//                     failed    502, the addon didn't answer
//                     gone      404, the contribution is no longer there
//                     empty     the content with nothing in it
//                     long      every text as long as its field takes, cut by portal-api with "…"
//                     nopicture no picture, one of another host's, and one that isn't there
//   harness-progress= the answers recorded with all eight titles kept, each
//                     on its way in a state of its own (19.C21): `play`, or
//                     any other word that changes when the page is opened
//                     again, answers the list and a title's page as a page
//                     that reads again saw them, one after the other - at
//                     once, a quarter of a minute on, once Sintel was ready,
//                     once only what waits and what failed was left - and
//                     then the last again; start, moving, sintel-ready or
//                     waiting answers that one alone
//                     facts-admin, facts-person   the list as an admin's and
//                     as a person's answer was, with the failed count, the
//                     last report and "more"; with either, a title's page
//                     (kind=movie&id=11, kind=series&id=12) as recorded
//   harness-action=   how an action is answered, else as recorded for its
//                     route and its values:
//                     slow       as recorded, 3 seconds late
//                     refused    409, the addon refused it
//                     too-many   429, more than ten actions in a minute
//                     gone       404, the contribution is no longer there
//                     failed     502, the addon didn't answer
//                     timeout    504, the addon took too long
//                     unreachable  the connection closed
//                     hang       no answer, ever
//                     signed-out 401 for the token the page started with,
//                                the sign-in expired; a renewed one, as recorded
//                     signed-out-same  401 for every token (the stand-in's
//                                renewal comes back with the token it had)
//                     renewal-unreachable  as signed-out; the stand-in's first
//                                renewal can't reach the sign-in service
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

// ─── a progress, read again (19.C21) ──────────────────────────────────────────

/** The steps of the recorded progresses, in the order they were recorded. */
const PROGRESS_STEPS = ['start', 'moving', 'sintel-ready', 'waiting'];
const stepOf = (name) => PROGRESS_STEPS.find((s) => name.endsWith(`-${s}`)) ?? 'start';
/** How many times a page that plays them read an address. */
const progressReads = new Map();

/** The recorded progress for `url`: pinned to a step, or the next one played. */
function progressAnswer(answers, url, how) {
  const recordedFor = answers
    .filter((a) => /-progress(-|$)/.test(a.name) && a.request.method === 'GET' && same(a.request.path, url) && a.status === 200)
    .sort((a, b) => PROGRESS_STEPS.indexOf(stepOf(a.name)) - PROGRESS_STEPS.indexOf(stepOf(b.name)));
  if (recordedFor.length === 0) return null;
  if (PROGRESS_STEPS.includes(how)) {
    const at = PROGRESS_STEPS.indexOf(how);
    return [...recordedFor].reverse().find((a) => PROGRESS_STEPS.indexOf(stepOf(a.name)) <= at) ?? recordedFor[0];
  }
  const key = `${how} ${url}`;
  const n = progressReads.get(key) ?? 0;
  progressReads.set(key, n + 1);
  return recordedFor[Math.min(n, recordedFor.length - 1)];
}

// ─── the actions ─────────────────────────────────────────────────────────────

/** The values an action was sent with, as the recordings hold them. */
function sameValues(a, b) {
  const norm = (o) => JSON.stringify(Object.keys(o ?? {}).sort().map((k) => [k, o[k]]));
  return norm(a) === norm(b);
}

const ACTION_STATES = {
  refused: [409, { code: 'addon_refused' }],
  'too-many': [429, { code: 'too_many' }, { 'Retry-After': '60' }],
  gone: [404, { code: 'no_such_contribution' }],
  failed: [502, { code: 'addon_failed' }],
  timeout: [504, { code: 'addon_timeout' }],
  'signed-out-same': [401, { code: 'unauthorized' }],
};

/** Whether a request carries the token the stand-in signs in with, before a
 *  renewal (oidc-stub.tsx). */
const firstToken = (req) => /\.unsigned$/.test(String(req.headers.authorization || ''));

/** An action, as recorded for its route and values; or as `harness-action` says. */
function answerAction(req, res, answers, jar) {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }
    const how = jar['harness-action'] || '';
    if (how === 'unreachable') return req.socket.destroy();
    // Never answered: the request ends once the app stops it. (A request's
    // own 'close' comes as soon as its body was read.)
    if (how === 'hang') return;
    if ((how === 'signed-out' || how === 'renewal-unreachable') && firstToken(req)) return send(res, 401, { code: 'unauthorized' });
    if (ACTION_STATES[how]) {
      const [status, b, headers] = ACTION_STATES[how];
      return send(res, status, b, headers);
    }
    const url = req.url || '';
    const recorded = answers.find((a) => a.request.method === 'POST' && a.request.path === url && a.status !== 429 && sameValues(a.request.body, body));
    const answer = () => {
      if (!recorded) return send(res, 404, { code: 'no_such_contribution' });
      // A keep taken: the page read again shows the titles kept; a let go
      // taken, none - the recordings hold no list of two.
      const kept = recorded.status !== 200 ? null : url.endsWith('/actions/keep') ? '1' : url.endsWith('/actions/let-go') ? '0' : null;
      return send(res, recorded.status, recorded.body, kept ? { 'Set-Cookie': `harness-kept=${kept}; Path=/` } : {});
    };
    if (how === 'slow') setTimeout(answer, 3000);
    else answer();
  });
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

        if (req.method === 'POST' && url.includes('/actions/')) return answerAction(req, res, answers, jar);
        if (req.method !== 'GET') return send(res, 404, { code: 'no_such_contribution' });
        if (state === 'loading') {
          req.on('close', () => res.destroy());
          return;
        }
        if (state === 'unreachable') return req.socket.destroy();
        if (state === 'failed') return send(res, 502, { code: 'addon_failed' });
        if (state === 'gone') return send(res, 404, { code: 'no_such_contribution' });

        // A request's failed count, last report and "more", as an admin's
        // list and a person's list were answered; a page for one thing as
        // any caller's.
        const role = /^facts-(admin|person)$/.exec(jar['harness-progress'] || '')?.[1];
        if (role) {
          const found = answers.filter((a) => a.name.startsWith('facts-') && a.request.method === 'GET' && same(a.request.path, url) && a.status === 200);
          const facts = found.find((a) => a.name.startsWith(`facts-${role}-`)) ?? found.find((a) => a.name.startsWith('facts-all-'));
          if (facts) return send(res, 200, facts.body);
        }
        const progress = jar['harness-progress'] && !role ? progressAnswer(answers, url, jar['harness-progress']) : null;
        if (progress) return send(res, 200, progress.body);
        const recordedFor = answers.filter((a) => !a.name.startsWith('facts-') && !/-progress(-|$)/.test(a.name) && a.request.method === 'GET' && same(a.request.path, url) && a.status === 200);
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
