#!/usr/bin/env node
// Records what portal-api answers the web about the server's addons (docs/chino,
// addons in the apps), into harness/recorded/, for the tests in src/lib and the
// harness. It asks a running portal-api with the sample addon installed and its
// contributions approved, as harness/README.md says how:
//
//   PORTAL=http://localhost:8080 node harness/record.mjs
//
// TOKEN, where portal-api checks sign-ins, is the bearer it asks with. Each
// answer is one file: the request, the status, the headers the web reads and
// the body, as it came. The pictures the contents name are kept once each in
// recorded/pictures/, and recorded/pictures.json says which address each was
// fetched at. ONLY, a list of names with commas, records those answers alone
// and adds their pictures to the ones kept:
//
//   ONLY=find-hero,slots-search-empty PORTAL=http://localhost:8080 node harness/record.mjs
//
// The sample keeps what a person kept in memory: the script lets go of what an
// earlier run kept first, keeps three titles on the way, and lets go of them
// again at its end, so that a second run records the same. Its last answer is
// a 429 of too many actions in a minute: a run after it waits a minute.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const portal = (process.env.PORTAL || 'http://localhost:8080').replace(/\/+$/, '');
const out = join(dirname(fileURLToPath(import.meta.url)), 'recorded');
mkdirSync(join(out, 'pictures'), { recursive: true });

const auth = process.env.TOKEN ? { Authorization: `Bearer ${process.env.TOKEN}` } : {};
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',').map((n) => n.trim()).filter(Boolean)) : null;
const LIST = '/api/portal/contributions/chino';
const of = (key, query = '') => `${LIST}/sample/${key}${query}`;
const action = (key, name) => `${LIST}/sample/${key}/actions/${name}`;

async function ask(method, path, { body, headers = {} } = {}) {
  const res = await fetch(portal + path, {
    method,
    headers: { Accept: 'application/json', 'Accept-Language': 'en', ...auth, ...headers, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { res, parsed };
}

const pictures = new Set();

function picturesIn(v) {
  if (Array.isArray(v)) v.forEach(picturesIn);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k === 'picture' && typeof x === 'string') pictures.add(x);
      else picturesIn(x);
    }
  }
}

async function call(name, method, path, { body, headers = {} } = {}) {
  if (only && !only.has(name)) return { headers: {} };
  const { res, parsed } = await ask(method, path, { body, headers });
  const kept = {};
  for (const h of ['etag', 'content-type', 'cache-control', 'retry-after']) if (res.headers.get(h)) kept[h] = res.headers.get(h);
  const record = {
    request: { method, path, ...(body !== undefined ? { body } : {}), ...(Object.keys(headers).length ? { headers } : {}) },
    status: res.status,
    headers: kept,
    body: parsed,
  };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(record, null, 2) + '\n');
  console.log(`${res.status} ${method} ${path.length > 90 ? path.slice(0, 87) + '...' : path} -> recorded/${name}.json`);
  picturesIn(parsed);
  return record;
}

/** Lets go of every title the kept list holds, recording nothing. */
async function letGoOfAll() {
  const { parsed } = await ask('GET', of('kept'));
  for (const row of parsed?.items ?? []) {
    const letGo = (row.actions ?? []).find((a) => a.key === 'let-go');
    if (letGo) await ask('POST', action('kept', 'let-go'), { body: letGo.with });
  }
}

await letGoOfAll();

// The list, and the same list asked again with its tag.
const list = await call('list', 'GET', `${LIST}?schema=1`);
await call('list-unchanged', 'GET', `${LIST}?schema=1`, { headers: { 'If-None-Match': list.headers.etag } });

// The contents, with nothing kept.
await call('find-sintel', 'GET', of('find', '?words=sin'));
await call('find-el', 'GET', of('find', '?words=el'));
await call('find-none', 'GET', of('find', '?words=zz'));
await call('find-hero', 'GET', of('find', '?words=hero'));
await call('about-sintel', 'GET', of('about', '?title=demo-sintel'));
await call('about-series', 'GET', of('about', '?title=demo-pioneer-one'));
await call('about-unknown', 'GET', of('about', '?title=demo-unknown'));
await call('about-no-title', 'GET', of('about', '?title=demo-nothing'));
await call('more-sintel', 'GET', of('more', '?title=demo-sintel'));
await call('more-series', 'GET', of('more', '?title=demo-pioneer-one'));
// A title without a TMDB id: the sample's sections take one, and portal-api
// answers them empty without asking the addon (19.3.2).
await call('about-no-tmdb', 'GET', of('about', '?title=demo-coffee-run'));
await call('more-no-tmdb', 'GET', of('more', '?title=demo-coffee-run'));
await call('discover', 'GET', of('discover'));
await call('kept-empty', 'GET', of('kept'));
await call('title-sintel', 'GET', of('title', '?kind=movie&id=3'));
await call('title-series', 'GET', of('title', '?kind=series&id=8'));
await call('title-failed', 'GET', of('title', '?kind=series&id=3'));
await call('title-bad-value', 'GET', of('title', '?kind=film&id=3'));
await call('no-such', 'GET', of('nope'));

// The list after an admin switched every contribution of the sample off: it
// names none, and settings have no group addons (19.12). Each is switched on
// again after.
if (!only || only.has('list-none')) {
  const { parsed: before } = await ask('GET', `${LIST}?schema=1`);
  const keys = (before?.contributions ?? []).filter((c) => c.addon === 'sample').map((c) => c.key);
  for (const key of keys) {
    const off = await ask('PATCH', `/api/portal/addons/sample/contributions/${key}`, { body: { on: false } });
    if (!off.res.ok) throw new Error(`switching ${key} off answered ${off.res.status}`);
  }
  await call('list-none', 'GET', `${LIST}?schema=1`);
  for (const key of keys) {
    const on = await ask('PATCH', `/api/portal/addons/sample/contributions/${key}`, { body: { on: true } });
    if (!on.res.ok) throw new Error(`switching ${key} on again answered ${on.res.status}`);
  }
}

// A page an admin switched off (19.12): the list no longer names it, and its
// read answers that it is gone. It is switched on again after.
if (!only || only.has('list-discover-off') || only.has('discover-off')) {
  const discover = '/api/portal/addons/sample/contributions/discover';
  const off = await ask('PATCH', discover, { body: { on: false } });
  if (!off.res.ok) throw new Error(`switching discover off answered ${off.res.status}`);
  await call('list-discover-off', 'GET', `${LIST}?schema=1`);
  await call('discover-off', 'GET', of('discover'));
  const on = await ask('PATCH', discover, { body: { on: true } });
  if (!on.res.ok) throw new Error(`switching discover on again answered ${on.res.status}`);
}

// The buttons of the slot search.empty, which chino-api passes on to the web.
await call('slots-search-empty', 'GET', '/api/portal/slots/search.empty');

// The person's notices, which chino-api passes on to the web: posted before
// as the sample's service account (README.md), among them some that open its
// page for one thing (19.5.6).
await call('notices', 'GET', '/api/portal/me/notices');

// The page for one thing switched off: the list read then doesn't name it,
// so a notice that opens it only marks it read (19.5.6). It is switched on
// again after.
if (!only || only.has('list-title-off')) {
  const title = '/api/portal/addons/sample/contributions/title';
  const off = await ask('PATCH', title, { body: { on: false } });
  if (!off.res.ok) throw new Error(`switching title off answered ${off.res.status}`);
  await call('list-title-off', 'GET', `${LIST}?schema=1`);
  const on = await ask('PATCH', title, { body: { on: true } });
  if (!on.res.ok) throw new Error(`switching title on again answered ${on.res.status}`);
}

// Three titles kept, and what that changes.
await call('keep-sintel', 'POST', action('title', 'keep'), { body: { id: 3 } });
await call('keep-tears', 'POST', action('title', 'keep'), { body: { id: 4 } });
await call('keep-series', 'POST', action('title', 'keep'), { body: { id: 8 } });
await call('keep-bad-value', 'POST', action('title', 'keep'), { body: { id: '3' } });
await call('keep-refused', 'POST', action('title', 'keep'), { body: { id: 99 } });
await call('kept', 'GET', of('kept'));
await call('title-sintel-kept', 'GET', of('title', '?kind=movie&id=3'));
await call('find-sintel-kept', 'GET', of('find', '?words=sin'));
await call('about-sintel-kept', 'GET', of('about', '?title=demo-sintel'));
await call('let-go-sintel', 'POST', action('kept', 'let-go'), { body: { id: 3 } });
await call('let-go-tears', 'POST', action('kept', 'let-go'), { body: { id: 4 } });
await call('let-go-series', 'POST', action('kept', 'let-go'), { body: { id: 8 } });
// An action the page doesn't declare: 404, as for a contribution gone.
await call('keep-no-such-action', 'POST', action('title', 'nope'), { body: { id: 3 } });

await letGoOfAll();

// Last: more actions in a minute than portal-api takes of one person for one
// addon (ten), with one that changes nothing - letting go of a title not
// kept - until it answers 429.
if (!only || only.has('let-go-too-many')) {
  for (let i = 0; i < 12; i++) {
    const { res } = await ask('POST', action('kept', 'let-go'), { body: { id: 3 } });
    if (res.status === 429) break;
  }
  await call('let-go-too-many', 'POST', action('kept', 'let-go'), { body: { id: 3 } });
}

// The pictures, once each; with ONLY, beside those kept before.
const index = only ? JSON.parse(readFileSync(join(out, 'pictures.json'), 'utf8')) : {};
for (const address of [...pictures].sort()) {
  const res = await fetch(portal + address);
  const type = res.headers.get('content-type') || '';
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    console.log(`${res.status} GET ${address.slice(0, 60)}... (not kept)`);
    continue;
  }
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  const file = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`;
  writeFileSync(join(out, 'pictures', file), bytes);
  index[address] = { file, 'content-type': type, 'cache-control': res.headers.get('cache-control') || '' };
}
writeFileSync(join(out, 'pictures.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`${Object.keys(index).length} picture addresses, ${new Set(Object.values(index).map((p) => p.file)).size} pictures -> recorded/pictures/`);
