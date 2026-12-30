// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OPENED_PARAM, episodeAddress, openedFromApp, playerBack, type PlayerOpening } from './playerBack.ts';

const SITE = 'https://media.example';

interface Entry {
  /** The entry's address, as a path of the site with its query. */
  path: string;
  /** The page the browser came from when the entry's document loaded. */
  referrer: string;
}

/**
 * A tab, as a browser keeps one: its history, where it stands in it, and
 * the page shown, with the app's pages as the app navigates - a page opens
 * another by going to its address (a new entry, the entries ahead dropped),
 * the player goes on to an episode by replacing its own. The player reads
 * how it was opened as it loads (openedFromApp), then takes its one-time
 * flags off its address; its back is playerBack, to `parent`.
 */
function tab(base = '', before: readonly string[] = []) {
  const entries: Entry[] = before.map((path) => ({ path, referrer: '' }));
  let at = entries.length - 1;
  let fromApp = false;
  const load = (navigation: string) => {
    const entry = entries[at];
    const here = new URL(entry.path, SITE);
    if (!here.pathname.startsWith(`${base}/player/`)) return;
    fromApp = openedFromApp({
      referrer: entry.referrer,
      here: here.href,
      base,
      loadedAt: here.pathname,
      navigation,
      entries: entries.length,
    });
    entry.path = here.pathname;
  };
  const push = (path: string, referrer: string) => {
    entries.splice(at + 1, entries.length, { path, referrer });
    at = entries.length - 1;
    load('navigate');
  };
  const address = () => SITE + entries[at].path;
  const t = {
    /** The page shown, as a path of the app. */
    get shows() {
      return entries[at].path.slice(base.length) || '/';
    },
    /** The history's entries, as paths of the site. */
    get history() {
      return entries.map((e) => e.path);
    },
    get fromApp() {
      return fromApp;
    },
    /** An address typed or a bookmark: no page it came from. */
    typed(path: string) {
      push(base + path, '');
    },
    /** A link on a page elsewhere, at `from`. */
    linked(path: string, from: string) {
      push(base + path, from);
    },
    /** A page of the app opens another: window.location.assign. */
    opens(path: string) {
      push(base + path, address());
    },
    /** The player goes on to an episode: window.location.replace. */
    goesOn(id: string, binge = true) {
      entries[at] = { path: base + episodeAddress(id, { binge, fromApp }), referrer: address() };
      load('navigate');
    },
    reload() {
      load('reload');
    },
    browserBack() {
      if (at > 0) at -= 1;
      load('back_forward');
    },
    browserForward() {
      if (at < entries.length - 1) at += 1;
      load('back_forward');
    },
    /** The player's own back. */
    playerBack(parent: string) {
      const leave = playerBack(fromApp, parent);
      if (leave.by === 'back') return t.browserBack();
      entries[at] = { path: base + leave.to, referrer: address() };
    },
  };
  return t;
}

/** What the player reads when a page of the app opened it. */
const OPENED: PlayerOpening = {
  referrer: `${SITE}/i/show-1`,
  here: `${SITE}/player/episode-1`,
  base: '',
  loadedAt: '/player/episode-1',
  navigation: 'navigate',
  entries: 3,
};

test('issue 15: home, a title, play, the player\'s back, the browser\'s back ends on home', () => {
  for (const base of ['', '/chino']) {
    const t = tab(base);
    t.typed('/');
    t.opens('/i/film-1');
    t.opens('/player/film-1');
    assert.equal(t.fromApp, true, base);
    t.playerBack('/i/film-1');
    assert.equal(t.shows, '/i/film-1', base);
    t.browserBack();
    assert.equal(t.shows, '/', base);
  }
});

test('issue 15: the player\'s entry replaced, as before, is what showed the title\'s page once more', () => {
  const t = tab();
  t.typed('/');
  t.opens('/i/film-1');
  t.opens('/player/film-1');
  // What back did before, whatever opened the player.
  assert.deepEqual(playerBack(false, '/i/film-1'), { by: 'replace', to: '/i/film-1' });
  t.reload();
  t.playerBack('/i/film-1');
  assert.deepEqual(t.history, ['/', '/i/film-1', '/i/film-1']);
  t.browserBack();
  assert.equal(t.shows, '/i/film-1');
});

test('issue 15: three episodes in a row leave one entry; the player\'s back shows the show\'s page, and the browser\'s back from there opens no episode', () => {
  const t = tab();
  t.typed('/');
  t.opens('/i/show-1');
  t.opens('/player/episode-1');
  t.goesOn('episode-2');
  assert.equal(t.fromApp, true);
  t.goesOn('episode-3');
  assert.equal(t.fromApp, true);
  assert.deepEqual(t.history, ['/', '/i/show-1', '/player/episode-3']);
  t.playerBack('/i/show-1');
  assert.equal(t.shows, '/i/show-1');
  t.browserBack();
  assert.equal(t.shows, '/');
  // The previous episode replaces the entry too.
  const p = tab();
  p.typed('/');
  p.opens('/i/show-1');
  p.opens('/player/episode-2');
  p.goesOn('episode-1', false);
  assert.equal(p.fromApp, true);
  assert.deepEqual(p.history, ['/', '/i/show-1', '/player/episode-1']);
});

test('issue 15: opened directly by its address, the player\'s back leaves to the title\'s page, and the browser\'s back from there does not open the player', () => {
  // In a tab of its own.
  const own = tab();
  own.typed('/player/film-1');
  assert.equal(own.fromApp, false);
  own.playerBack('/i/film-1');
  assert.deepEqual(own.history, ['/i/film-1']);
  // Typed over a page of the app, and over a page elsewhere.
  for (const before of ['/', '/elsewhere']) {
    const t = tab('', [before]);
    t.typed('/player/film-1');
    assert.equal(t.fromApp, false, before);
    t.playerBack('/i/film-1');
    assert.equal(t.shows, '/i/film-1', before);
    t.browserBack();
    assert.equal(t.shows, before, before);
    assert.equal(t.history.some((path) => path.startsWith('/player/')), false, before);
  }
});

test('issue 15: a row of episodes opened directly stays opened directly: its back leaves to the show\'s page', () => {
  const t = tab('', ['/elsewhere']);
  t.typed('/player/episode-1');
  t.goesOn('episode-2');
  assert.equal(t.fromApp, false);
  t.goesOn('episode-3');
  assert.equal(t.fromApp, false);
  t.playerBack('/i/show-1');
  assert.deepEqual(t.history, ['/elsewhere', '/i/show-1']);
  t.browserBack();
  assert.equal(t.shows, '/elsewhere');
});

test('issue 15: a reload counts as opened directly; the browser\'s forward into the player again does not', () => {
  const t = tab();
  t.typed('/');
  t.opens('/i/film-1');
  t.opens('/player/film-1');
  t.reload();
  assert.equal(t.fromApp, false);
  assert.equal(openedFromApp({ ...OPENED, navigation: 'reload' }), false);
  const f = tab();
  f.typed('/');
  f.opens('/i/film-1');
  f.opens('/player/film-1');
  f.playerBack('/i/film-1');
  f.browserForward();
  assert.equal(f.shows, '/player/film-1');
  assert.equal(f.fromApp, true);
  f.playerBack('/i/film-1');
  f.browserBack();
  assert.equal(f.shows, '/');
});

test('issue 15: opened from a page of the app is a page under the app\'s base, on the player\'s own site, with an entry before it', () => {
  assert.equal(openedFromApp(OPENED), true);
  // Where the browser doesn't say how the document was loaded, it was a navigation.
  assert.equal(openedFromApp({ ...OPENED, navigation: null }), true);
  assert.equal(openedFromApp({ ...OPENED, navigation: 'back_forward' }), true);
  // Home, the search, the watchlist: any page of the app.
  for (const page of ['/', '/search?q=robot', '/watchlist', '/person/p-1']) {
    assert.equal(openedFromApp({ ...OPENED, referrer: SITE + page }), true, page);
  }
  // No page it came from, one elsewhere, or no address at all.
  for (const referrer of ['', 'https://elsewhere.example/i/show-1', 'https://elsewhere.example/', 'not an address']) {
    assert.equal(openedFromApp({ ...OPENED, referrer }), false, referrer);
  }
  assert.equal(openedFromApp({ ...OPENED, here: 'not an address' }), false);
  // No entry before the player's: a tab of its own.
  assert.equal(openedFromApp({ ...OPENED, entries: 1 }), false);
  // Under a base: its own pages, and none of the site's others.
  const under = { ...OPENED, base: '/chino', here: `${SITE}/chino/player/episode-1`, loadedAt: '/chino/player/episode-1' };
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/chino/i/show-1` }), true);
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/chino` }), true);
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/chino/` }), true);
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/` }), false);
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/chinook/i/show-1` }), false);
  assert.equal(openedFromApp({ ...under, referrer: `${SITE}/portal/` }), false);
});

test('issue 15: a player the app put at its address itself, in a document loaded for another, counts as opened directly', () => {
  // After a sign-in's return the document is the callback's, whatever page the browser came from.
  for (const referrer of [`${SITE}/i/show-1`, `${SITE}/player/episode-1`, `${SITE}/sign-in/`]) {
    assert.equal(openedFromApp({ ...OPENED, loadedAt: '/auth/callback', referrer }), false, referrer);
    assert.equal(
      openedFromApp({ ...OPENED, loadedAt: '/auth/callback', referrer, here: `${SITE}/player/episode-1?${OPENED_PARAM}=app` }),
      false,
      referrer,
    );
  }
});

test('issue 15: an episode the player went on to is as its address says the row was opened, whatever the page before it reads as', () => {
  const on = (opened: string | null, referrer: string) =>
    openedFromApp({
      ...OPENED,
      referrer,
      here: `${SITE}/player/episode-2${opened === null ? '' : `?binge=1&${OPENED_PARAM}=${opened}`}`,
      loadedAt: '/player/episode-2',
    });
  // The page before is the player, on the episode before.
  assert.equal(on('app', `${SITE}/player/episode-1`), true);
  assert.equal(on('link', `${SITE}/player/episode-1`), false);
  // A site that sends its origin alone as referrer: the page before reads as home.
  assert.equal(on('app', `${SITE}/`), true);
  assert.equal(on('link', `${SITE}/`), false);
  // A word that is neither, and a player's page that says nothing: opened directly.
  assert.equal(on('', `${SITE}/player/episode-1`), false);
  assert.equal(on('yes', `${SITE}/player/episode-1`), false);
  assert.equal(on(null, `${SITE}/player/episode-1`), false);
  // The address copied and opened elsewhere: no page of the app before it.
  assert.equal(on('app', ''), false);
  assert.equal(on('app', 'https://elsewhere.example/'), false);
  // Reloaded before the word came off the address.
  assert.equal(openedFromApp({ ...OPENED, navigation: 'reload', here: `${SITE}/player/episode-2?${OPENED_PARAM}=app`, loadedAt: '/player/episode-2' }), false);
});

test('issue 15: the address of an episode the player goes on to: binge for the next one, and how the row was opened', () => {
  assert.equal(OPENED_PARAM, 'opened');
  assert.equal(episodeAddress('episode-2', { binge: true, fromApp: true }), '/player/episode-2?binge=1&opened=app');
  assert.equal(episodeAddress('episode-2', { binge: true, fromApp: false }), '/player/episode-2?binge=1&opened=link');
  assert.equal(episodeAddress('episode-1', { binge: false, fromApp: true }), '/player/episode-1?opened=app');
  assert.equal(episodeAddress('episode-1', { binge: false, fromApp: false }), '/player/episode-1?opened=link');
  assert.equal(episodeAddress('a b/c?d', { binge: false, fromApp: true }), '/player/a%20b%2Fc%3Fd?opened=app');
});

test('issue 15: the player\'s back is one step back where a page of the app opened it, else its entry replaced with its parent', () => {
  assert.deepEqual(playerBack(true, '/i/show-1'), { by: 'back' });
  assert.deepEqual(playerBack(false, '/i/show-1'), { by: 'replace', to: '/i/show-1' });
  assert.deepEqual(playerBack(false, '/'), { by: 'replace', to: '/' });
});

test('14.C24: a player the app opened in its own document has the page before it behind it, however it was loaded', () => {
  const opening = { referrer: '', here: 'https://host.example/player/t1', base: '', loadedAt: '/', navigation: 'reload', entries: 2 };
  assert.equal(openedFromApp(opening), false);
  assert.equal(openedFromApp({ ...opening, inApp: true }), true);
});

test('issue 15: the player reads how it was opened as it mounts, its back and every episode it goes on to follow it', () => {
  const src = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  // Read once, from the browser, with the path the document was loaded at.
  assert.match(src, /\nconst LOADED_AT = window\.location\.pathname;\n/);
  assert.match(
    src,
    /const \[fromApp\] = useState\(\(\) =>\s*openedFromApp\(\{\s*referrer: document\.referrer,\s*here: window\.location\.href,\s*base: BASE_NOSLASH,\s*loadedAt: LOADED_AT,\s*navigation: [^\n]*\?\.type \?\? null,\s*entries: window\.history\.length,\s*inApp: openedInApp\(window\.history\.state\),\s*\}\),\s*\);/,
  );
  // Back: one step back, or the entry replaced.
  assert.match(
    src,
    /const leave = playerBack\(fromApp, dest\);\s*if \(leave\.by === 'back'\) \{\s*window\.history\.back\(\);\s*return;\s*\}\s*(?:\/\/[^\n]*\s*)*window\.location\.replace\(toApp\(leave\.to\)\);/,
  );
  // Every episode the player goes on to replaces its entry, and is told how the row was opened;
  // the player's play session goes with it.
  assert.match(src, /session\.handOver\(\);\s*(?:\/\/[^\n]*\n\s*)*window\.location\.replace\(toApp\(episodeAddress\(id, \{ binge, fromApp \}\)\)\);/);
  assert.equal(src.match(/episodeAddress\(/g)?.length, 1);
  assert.equal(src.match(/goToEpisode\([^;\n]*, true\)/g)?.length, 4);
  assert.equal(src.match(/goToEpisode\([^;\n]*, false\)/g)?.length, 1);
  // The player opens no player in any other way, and adds no entry for one.
  assert.doesNotMatch(src, /toApp\(`\/player\//);
  assert.doesNotMatch(src, /location\.assign\([^\n]*player/);
  // The word comes off the address with the other one-time flags.
  assert.match(src, /const hadOneShotFlag = [^\n]*\|\| qp\.has\(OPENED_PARAM\);/);
  // An extra's back is as it was.
  assert.match(src, /if \(extra\) \{\s*if \(window\.history\.length > 1\) window\.history\.back\(\);/);
});
