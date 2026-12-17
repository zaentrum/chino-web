// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The word list (docs/chino, words) over what the app's screens say: the
// text of their elements and the names they give controls - not comments,
// not code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as chromeWords from './chromeWords.ts';
import { USER_MENU_WORDS } from './userMenu.ts';
import { PHONE_TABS } from './phoneFrame.ts';
import { RAIL_VIEWS } from './rail.ts';

const SRC = join(import.meta.dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

const withoutComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

/** The strings a .tsx file gives as a title, a label, a heading, a hint or
 *  a section's line. */
function shownAttributes(code: string): string[] {
  return [...withoutComments(code).matchAll(/\b(?:title|aria-label|label|placeholder|help|subtitle)=["']([^"']+)["']/g)].map((m) => m[1]);
}

/** What a viewer reads in a .tsx file: its elements' text, and the
 *  strings it gives as a title, a label or a heading. */
function shownTexts(code: string): string[] {
  const texts = [...withoutComments(code).matchAll(/>([^<>{}]+)</g)].map((m) => m[1].trim()).filter(Boolean);
  return [...texts, ...shownAttributes(code)];
}

test('"account", not "profile": nothing a viewer reads says Profile', () => {
  const found: string[] = [];
  for (const file of sources(SRC)) {
    for (const text of shownTexts(readFileSync(file, 'utf8'))) {
      if (/\bprofile\b/i.test(text)) found.push(`${file.slice(SRC.length + 1)}: ${text}`);
    }
  }
  assert.deepEqual(found, []);
});

test("the header's account menu says account, watch history, settings and sign out", () => {
  assert.deepEqual(Object.values(USER_MENU_WORDS), ['account', 'watch history', 'settings', 'sign out']);
});

test('"shows", as the grid says: the nav\'s tab, the search box, its suggestions and a show\'s page never say Series', () => {
  const read = (...path: string[]) => readFileSync(join(SRC, 'components', ...path), 'utf8');
  // The grid: its heading and its end ("12 shows in all.").
  const grid = read('sections', 'SeriesSection.tsx');
  assert.match(grid, />\{BROWSE_HEADINGS\.series\}</);
  assert.equal(chromeWords.BROWSE_HEADINGS.series, 'shows');
  assert.match(grid, /endOfList\(items\.length, 'shows'\)/);
  // The rail's and the phone's tabs (lib/rail.ts, 2.C2; lib/phoneFrame.ts, 2.C3).
  assert.deepEqual(RAIL_VIEWS.find((v) => v.id === 'series'), { id: 'series', name: 'shows' });
  assert.deepEqual(PHONE_TABS.find((t) => t.id === 'series'), { id: 'series', name: 'shows' });
  // The search box and the kind under each suggestion.
  const header = read('Header.tsx');
  assert.match(header, /placeholder="Search movies, shows…"/);
  assert.match(header, /s\.type === 'series' \? 'Show' : s\.type === 'movie' \? 'Movie'/);
  // Nothing a viewer reads says Series: no element's text, no title, label,
  // hint or section's line in any case (Settings' "Auto-skip intros" said
  // "a series session"), none of the chrome's words - and no title's kind as
  // the catalogue names it, which a {data.type} rendered in a badge reads
  // ("series", or "SERIES" capitalised by CSS).
  const found: string[] = [];
  for (const file of sources(SRC)) {
    const code = readFileSync(file, 'utf8');
    const at = file.slice(SRC.length + 1);
    for (const text of shownTexts(code)) {
      if (/\bSeries\b/.test(text)) found.push(`${at}: ${text}`);
    }
    for (const text of shownAttributes(code)) {
      if (/\bseries\b/i.test(text)) found.push(`${at}: ${text}`);
    }
    for (const m of code.matchAll(/(?:label: |\? )'(Series)'/g)) found.push(`${at}: ${m[1]}`);
    for (const m of withoutComments(code).matchAll(/>\s*(\{\s*[\w.?]+\.type\s*\})\s*</g)) found.push(`${at}: ${m[1]}`);
  }
  for (const [name, value] of Object.entries(chromeWords)) {
    for (const text of typeof value === 'string' ? [value] : typeof value === 'object' ? Object.values(value) : []) {
      if (/\bseries\b/i.test(String(text))) found.push(`chromeWords ${name}: ${text}`);
    }
  }
  assert.deepEqual(found, []);
  // The title's page says its kind in the same word, in its badge.
  const detail = read('DetailPage.tsx');
  assert.match(detail, /<span className=\{KIND_BADGE\}>\{kindWord\(data\.type\)\}<\/span>/);
  assert.equal(chromeWords.kindWord('series'), 'show');
  assert.equal(chromeWords.kindWord('movie'), 'movie');
  // The search box's suggestion says it in the same word, in sentence case.
  const word = chromeWords.kindWord('series');
  assert.ok(header.includes(`s.type === 'series' ? '${word[0].toUpperCase()}${word.slice(1)}'`));
});
