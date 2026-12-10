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
// the body, as it came.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const portal = (process.env.PORTAL || 'http://localhost:8080').replace(/\/+$/, '');
const out = join(dirname(fileURLToPath(import.meta.url)), 'recorded');
mkdirSync(out, { recursive: true });

const auth = process.env.TOKEN ? { Authorization: `Bearer ${process.env.TOKEN}` } : {};

async function call(name, method, path, { body, headers = {} } = {}) {
  const res = await fetch(portal + path, {
    method,
    headers: { Accept: 'application/json', 'Accept-Language': 'en', ...auth, ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  const kept = {};
  for (const h of ['etag', 'content-type', 'cache-control']) if (res.headers.get(h)) kept[h] = res.headers.get(h);
  const record = { request: { method, path, ...(body ? { body } : {}), ...(Object.keys(headers).length ? { headers } : {}) }, status: res.status, headers: kept, body: parsed };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(record, null, 2) + '\n');
  console.log(`${res.status} ${method} ${path} -> recorded/${name}.json`);
  return record;
}

// The list, and the same list asked again with its tag.
const list = await call('list', 'GET', '/api/portal/contributions/chino?schema=1');
await call('list-unchanged', 'GET', '/api/portal/contributions/chino?schema=1', { headers: { 'If-None-Match': list.headers.etag } });
