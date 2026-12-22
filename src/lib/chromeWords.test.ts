// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BROWSE_GRID,
  BROWSE_HEADING,
  BROWSE_HEADINGS,
  DETAILS_BODY,
  DETAILS_BODY_START,
  DETAILS_DISCLOSURE,
  detailsBody,
  HOME_ROWS,
  KIND_BADGE,
  kindWord,
  PAGE_HEADING,
  QUIET_BUTTON,
  CARD,
  CARD_HEAD,
  CARD_TITLE,
  SELECT_LOOK,
  SETTINGS_LABELS,
  BUTTON_LG_MD,
  HIT_48,
  DIALOG_WORDS,
  SEE_ALL,
  SEE_ALL_LOOK,
  SETTINGS_HINTS,
  SETTINGS_WORDS,
  START_PLAYBACK,
  START_PLAYBACK_BUTTON,
  UNMUTE,
  UNMUTE_LOOK,
  WATCHLIST_WORDS,
} from './chromeWords.ts';

const classes = (look: string) => look.split(/\s+/);

test("Settings' chrome in the mono face, lowercase: the heading, the groups' names, reset to defaults, report a bug", () => {
  assert.deepEqual(SETTINGS_WORDS, {
    heading: 'settings',
    language: 'language',
    binge: 'binge watching',
    feedback: 'feedback',
    reportBug: 'report a bug',
    addons: 'addons',
    about: 'about',
    reset: 'reset to defaults',
  });
  for (const w of Object.values(SETTINGS_WORDS)) assert.equal(w, w.toLowerCase(), w);
  for (const look of [PAGE_HEADING, CARD_TITLE, QUIET_BUTTON]) assert.ok(classes(look).includes('font-mono'), look);
});

test("the auto-skip hint says what it skips in the player's word, the intro, and never series or session", () => {
  const hint = SETTINGS_HINTS.autoSkipIntro;
  assert.equal(hint, 'Skips the intro on every episode after the first one you watch in a row.');
  assert.doesNotMatch(hint, /series|session|title sequence|click|\btap\b|automatically/i);
  // The player's button skips the intro: one word for it.
  const player = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  assert.match(player, /'Skip Intro'/);
  // Capitals only where the sentence starts.
  assert.deepEqual(hint.match(/[A-Z]/g), ['S']);
  const settings = readFileSync(new URL('../components/sections/SettingsPage.tsx', import.meta.url), 'utf8');
  assert.match(settings, /label="Auto-skip intros"\s+help=\{SETTINGS_HINTS\.autoSkipIntro\}/);
});

test('the auto-play hint names the up next card as it reads, in sentence case, and asks no one to click', () => {
  const hint = SETTINGS_HINTS.autoPlayNext;
  assert.equal(hint, 'Starts the next episode when the credits roll. Off, the up next card waits until you play it.');
  assert.doesNotMatch(hint, /click|\btap\b|automatically/i);
  assert.doesNotMatch(hint, /Next Episode|Up Next/);
  // Capitals only where a sentence starts.
  assert.deepEqual(hint.match(/[A-Z]/g), ['S', 'O']);
  for (const m of hint.matchAll(/[A-Z]/g)) assert.ok(m.index === 0 || hint.slice(m.index - 2, m.index) === '. ', hint.slice(m.index));
  // The card it names: "Up next", its button "Play now".
  const player = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  assert.match(player, />Up next</);
  assert.match(player, /Play now \{autoNextSec/);
  const settings = readFileSync(new URL('../components/sections/SettingsPage.tsx', import.meta.url), 'utf8');
  assert.match(settings, /help=\{SETTINGS_HINTS\.autoPlayNext\}/);
  // No hint or subtitle on the page asks to click.
  for (const m of settings.matchAll(/(?:help|subtitle)="([^"]*)"/g)) assert.doesNotMatch(m[1], /\bclick/i, m[1]);
});

test("the Watchlist page's heading and create list in the mono face, lowercase; the dialog's field named Name", () => {
  assert.deepEqual(WATCHLIST_WORDS, { heading: 'watchlist', createList: 'create list', name: 'Name', cancel: 'cancel' });
  for (const w of [WATCHLIST_WORDS.heading, WATCHLIST_WORDS.createList, WATCHLIST_WORDS.cancel]) assert.equal(w, w.toLowerCase(), w);
  assert.equal(DIALOG_WORDS.close, 'close');
});

test('the start button says "play" in the mono face, solid - never "click", on no see-through wash', () => {
  assert.equal(START_PLAYBACK, 'play');
  assert.doesNotMatch(START_PLAYBACK, /click|tap/i);
  const look = classes(START_PLAYBACK_BUTTON);
  assert.ok(look.includes('font-mono'));
  assert.ok(look.includes('bg-chino-accent'));
  // A solid fill: no opacity on it.
  for (const c of look) assert.doesNotMatch(c, /^bg-.*\/\d+$|^bg-black/, c);
});

test('"unmute" says what fits every device, in the mono face - never "Tap to unmute"', () => {
  assert.equal(UNMUTE, 'unmute');
  assert.doesNotMatch(UNMUTE, /tap|click|press/i);
  assert.ok(classes(UNMUTE_LOOK).includes('font-mono'));
  // The player's and the Zap card's say it the same way, nothing else.
  for (const file of ['../components/PlayerPage.tsx', '../components/zap/ZapCard.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, />\s*Tap to unmute\s*</i, file);
    assert.match(source, /\{UNMUTE\}/, file);
    assert.match(source, /\$\{UNMUTE_LOOK\}/, file);
  }
});

test("a title's kind in the grid's word - a show, a movie - in a badge: mono, lowercase as written, on a solid panel", () => {
  assert.equal(kindWord('series'), 'show');
  assert.equal(kindWord('Series'), 'show');
  assert.equal(kindWord('movie'), 'movie');
  // Another kind as the catalogue names it, lowercase.
  assert.equal(kindWord('music'), 'music');
  const look = classes(KIND_BADGE);
  assert.ok(look.includes('font-mono'));
  assert.ok(look.includes('whitespace-nowrap'));
  // Never capitalised by CSS.
  for (const c of look) assert.doesNotMatch(c, /^(uppercase|capitalize)$/, c);
  // A thin frame on a slightly lighter panel, solid: no see-through fill.
  assert.ok(look.includes('border') && look.includes('bg-chino-surface-2'));
  for (const c of look) assert.doesNotMatch(c, /^bg-.*\/\d+$|^bg-(white|black)/, c);
  const detail = readFileSync(new URL('../components/DetailPage.tsx', import.meta.url), 'utf8');
  assert.match(detail, /className=\{KIND_BADGE\}>\{kindWord\(data\.type\)\}/);
  assert.doesNotMatch(detail, /uppercase/);
});

test('"see all" is one word on every row, lowercase in the mono face - never "See All" beside "See all"', () => {
  assert.equal(SEE_ALL, 'see all');
  assert.ok(classes(SEE_ALL_LOOK).includes('font-mono'));
  for (const file of ['../components/MediaRow.tsx', '../components/sections/WatchlistSection.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, />\s*See [Aa]ll\s*</, file);
    assert.doesNotMatch(source, /`See [Aa]ll/, file);
  }
});

test("4.C15, 8.C3: see all is only the row's last card - nothing beside the row's name, on home and on the watchlist", () => {
  const row = readFileSync(new URL('../components/MediaRow.tsx', import.meta.url), 'utf8');
  // One see all in the row: the card at its end, as tall as a poster.
  assert.equal(row.match(/\{SEE_ALL\}<\/span>/g)?.length, 1);
  assert.equal(row.match(/onClick=\{onSeeAll\}/g)?.length, 1);
  const card = row.slice(row.indexOf('{finite && onSeeAll && items.length > 0 ? ('));
  assert.match(card, /^\{finite && onSeeAll && items\.length > 0 \? \(\s*<button[\s\S]*?aspect-\[2\/3\][\s\S]*?\{SEE_ALL\}<\/span>/);
  // The row's head holds its name alone.
  const head = row.slice(row.indexOf("<div className={part ? 'flex items-center justify-between"), row.indexOf('<div className="relative">'));
  assert.ok(head.length > 0);
  assert.doesNotMatch(head, /onSeeAll|SEE_ALL/);
  // The watchlist's rows draw no see all of their own: their last card is
  // the row's, and an empty row has none.
  const watchlist = readFileSync(new URL('../components/sections/WatchlistSection.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(watchlist, /SEE_ALL/);
});

test("4.C10: home's rows by the names of 4.9, lowercase, in the mono face", () => {
  assert.deepEqual(Object.values(HOME_ROWS), [
    'continue watching',
    'next up',
    'recently added movies',
    'recently added shows',
    'top rated',
  ]);
  const home = readFileSync(new URL('../components/sections/HomeSection.tsx', import.meta.url), 'utf8');
  // Each row takes its name from there, in that order, and no other.
  const names = [...home.matchAll(/<MediaRow\s+title=\{HOME_ROWS\.(\w+)\}/g)].map((m) => m[1]);
  assert.deepEqual(names, Object.keys(HOME_ROWS));
  assert.doesNotMatch(home, /<MediaRow\s+title="/);
  // A row's heading is in the mono face, written as its words are: never
  // capitalised by CSS.
  const media = readFileSync(new URL('../components/MediaRow.tsx', import.meta.url), 'utf8');
  const look = media.match(/export const ROW_HEADING = '([^']*)'/)?.[1] ?? '';
  assert.ok(classes(look).includes('font-mono'), look);
  for (const c of classes(look)) assert.doesNotMatch(c, /^(uppercase|capitalize)$/, c);
  assert.match(media, /<h2 className=\{ROW_HEADING\}>\{title\}<\/h2>/);
});

test("5.C6: movies and shows are headed \"movies\" and \"shows\", lowercase; their heading's size and weight as before (2.C18 open)", () => {
  assert.deepEqual(BROWSE_HEADINGS, { movie: 'movies', series: 'shows' });
  // 36 px and bold in the mono face, as the phone app and the TV app have
  // it, until 2.C18 decides every page heading's size and weight.
  const look = classes(BROWSE_HEADING);
  for (const c of ['font-mono', 'text-4xl', 'font-bold']) assert.ok(look.includes(c), c);
  for (const c of look) assert.doesNotMatch(c, /^(uppercase|capitalize|font-semibold)$|^md:text-/, c);
  for (const [file, kind] of [['MoviesSection.tsx', 'movie'], ['SeriesSection.tsx', 'series']] as const) {
    const source = readFileSync(new URL(`../components/sections/${file}`, import.meta.url), 'utf8');
    assert.match(source, new RegExp(`<h1 className=\\{BROWSE_HEADING\\}>\\{BROWSE_HEADINGS\\.${kind}\\}</h1>`), file);
    assert.doesNotMatch(source, />(Movies|Shows)</, file);
  }
});

test('5.C10: three posters to a line on a phone held upright, as many as fit at 190 px from 640 px', () => {
  const look = classes(BROWSE_GRID);
  assert.ok(look.includes('grid'));
  assert.ok(look.includes('grid-cols-3'), BROWSE_GRID);
  assert.ok(!look.includes('grid-cols-2'), BROWSE_GRID);
  assert.ok(look.includes('sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]'), BROWSE_GRID);
  for (const file of ['MoviesSection.tsx', 'SeriesSection.tsx']) {
    const source = readFileSync(new URL(`../components/sections/${file}`, import.meta.url), 'utf8');
    assert.match(source, /<div className=\{BROWSE_GRID\}>/, file);
    assert.doesNotMatch(source, /grid-cols-/, file);
  }
});

test('square, as every frame in the design system: no rounded corners on the chrome', () => {
  for (const look of [PAGE_HEADING, CARD, CARD_HEAD, CARD_TITLE, QUIET_BUTTON, START_PLAYBACK_BUTTON, BUTTON_LG_MD, ...Object.values(SELECT_LOOK)]) {
    for (const c of classes(look)) assert.doesNotMatch(c, /^rounded/, c);
    // Tokens only: no see-through white washes.
    for (const c of classes(look)) assert.doesNotMatch(c, /white\/\d+/, c);
  }
});

test("the bug dialog's frame, fields and buttons are square: no rounded-xl, rounded-lg, rounded-md", () => {
  const source = readFileSync(new URL('../components/BugReportDialog.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\brounded(-[a-z0-9]+)?\b/);
});

test('opening "details" never moves the centred block: what it opens takes no room of its own', () => {
  const body = DETAILS_BODY.split(/\s+/);
  assert.ok(body.includes('absolute') && body.includes('top-full'));
  // Centred under its summary, never wider than the screen leaves.
  assert.ok(body.includes('left-1/2') && body.includes('-translate-x-1/2'));
  assert.ok(body.some((c) => c.startsWith('max-w-[')));
  // The disclosure is what it is placed against, in the muted grey.
  assert.ok(DETAILS_DISCLOSURE.split(/\s+/).includes('relative'));
  assert.ok(DETAILS_DISCLOSURE.split(/\s+/).includes('text-chino-muted'));
  assert.equal(detailsBody('center'), DETAILS_BODY);
});

test('in a column aligned at the start, "details" opens from its left edge, in the flow - never centred on the summary and cut off', () => {
  assert.equal(detailsBody('start'), DETAILS_BODY_START);
  const body = classes(DETAILS_BODY_START);
  for (const c of ['absolute', 'left-1/2', '-translate-x-1/2', 'w-max', 'text-center']) assert.ok(!body.includes(c), c);
  assert.ok(body.includes('font-mono') && body.includes('mt-1'));
  // The search page's failure is such a column: it asks for the start.
  const search = readFileSync(new URL('../components/SearchPage.tsx', import.meta.url), 'utf8');
  assert.match(search, /flex flex-col items-start/);
  assert.match(search, /<FailureDetails [^>]*align="start"/);
  // The centred screens keep the default, the body centred on its summary.
  for (const file of ['CouldntLoad.tsx', 'StatusPage.tsx']) {
    const source = readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /<FailureDetails [^>]*align="start"/, file);
  }
});

const source = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8');

test("8.C4: create list is the design system's standard button with a plus, at the end of the heading's line - no \"+ new list\" under the rows", () => {
  const hub = source('sections/WatchlistSection.tsx');
  // The heading and the button on one line, the button last.
  assert.match(
    hub,
    /<div className="flex items-start justify-between gap-4">\s*<h1 className=\{PAGE_HEADING\}>\{WATCHLIST_WORDS\.heading\}<\/h1>\s*<button[^>]*?onClick=\{\(e\) => setCreating\(e\.currentTarget\)\}\s*className=\{`shrink-0 [^`]*\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.default\}`\}\s*>\s*<Plus [^>]*\/>\s*\{WATCHLIST_WORDS\.createList\}\s*<\/button>\s*<\/div>/,
  );
  // The dialog it opens, given the lists to check the name against.
  assert.match(hub, /<CreateListDialog lists=\{lists\} create=\{create\} returnTo=\{creating\} onClose=\{\(\) => setCreating\(null\)\} \/>/);
  assert.doesNotMatch(hub, /border-dashed|newList|placeholder="List name"/);
  // Large on a phone (42 px), medium from a computer's width on (34 px),
  // in the mono face.
  const shape = classes(BUTTON_LG_MD);
  for (const c of ['h-[2.625rem]', 'md:h-[2.125rem]', 'font-mono', 'border']) assert.ok(shape.includes(c), c);
});

test("8.7.1: the dialog of create list - Name, cancel the quiet button, create list the emphasized one, never dimmed; checked when pressed", () => {
  const dialog = source('CreateListDialog.tsx');
  assert.match(dialog, /<Dialog\s+title=\{WATCHLIST_WORDS\.createList\}/);
  assert.match(dialog, /className=\{`\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.quiet\}`\}>\s*\{WATCHLIST_WORDS\.cancel\}/);
  assert.match(dialog, /className=\{`\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.primary\}`\}\s*>\s*\{WATCHLIST_WORDS\.createList\}/);
  // create list is never dimmed: no disabled on the dialog's buttons.
  assert.doesNotMatch(dialog, /disabled=/);
  assert.match(dialog, />\s*\{WATCHLIST_WORDS\.name\}\s*</);
  assert.match(dialog, /maxLength=\{LIST_NAME_MAX\}/);
  // Enter in the field creates it too; the focus starts in the field.
  assert.match(dialog, /if \(e\.key === 'Enter'\) \{\s*e\.preventDefault\(\);\s*void submit\(\);/);
  assert.match(dialog, /initialFocus=\{field\}/);
  // The design system's dialog: its close button named "close", the
  // addon's question drawn with the same one.
  const frame = source('Dialog.tsx');
  assert.match(frame, /aria-label=\{DIALOG_WORDS\.close\}/);
  assert.match(frame, /role="dialog"\s+aria-modal="true"/);
  assert.match(source('addons/AddonActions.tsx'), /<Dialog\s+title=\{question\.title\}/);
});

test("16.C1: settings' groups in their order - language, binge watching, watchlist, home, feedback, then the addons, about last - each the design system's card titled with its name", () => {
  const page = source('sections/SettingsPage.tsx');
  const order = [...page.matchAll(/<Group title=\{([\w.]+)\}[^>]*>/g)].map((m) => m[1]);
  assert.deepEqual(order, ['SETTINGS_WORDS.language', 'SETTINGS_WORDS.binge', 'BY_KIND_GROUP', 'HOME_ROWS_GROUP', 'SETTINGS_WORDS.feedback', 'SETTINGS_WORDS.addons', 'SETTINGS_WORDS.about']);
  // A card, its name as the title in its head; no line of a group's own.
  assert.match(page, /<section className=\{CARD\}>\s*<div className=\{CARD_HEAD\}>\s*<h2 className=\{CARD_TITLE\}[^>]*>\s*\{title\}\s*<\/h2>/);
  assert.doesNotMatch(page, /subtitle=|function Section\(/);
  for (const c of ['font-mono', 'font-semibold', 'text-chino-fg']) assert.ok(classes(CARD_TITLE).includes(c), c);
  for (const c of ['bg-chino-surface', 'border', 'border-chino-border']) assert.ok(classes(CARD).includes(c), c);
  // about's version is a name and its value (16.4.6).
  assert.match(page, /<dt [^>]*>\{SETTINGS_LABELS\.version\}<\/dt>\s*<dd [^>]*>\{APP_VERSION\}<\/dd>/);
  // Two columns from a computer's width on, language alone in the first.
  assert.match(page, /<div className="grid gap-6 md:grid-cols-2 md:items-start">\s*<div className="space-y-6">[\s\S]*?<Group title=\{SETTINGS_WORDS\.language\}>[\s\S]*?<\/Group>\s*<\/div>\s*<div className="space-y-6">\s*<Group title=\{SETTINGS_WORDS\.binge\}>/);
  // The language group's fields by their names, their texts as the hints.
  assert.deepEqual(SETTINGS_LABELS, { audio: 'Audio', subtitles: 'Subtitles', countdown: 'Countdown', version: 'Version' });
  assert.match(page, /label=\{SETTINGS_LABELS\.audio\}\s+hint=\{AUDIO_SETTING_TEXT\}/);
  assert.match(page, /label=\{SETTINGS_LABELS\.subtitles\}\s+hint=\{SUBTITLE_SETTING_TEXT\}/);
  assert.doesNotMatch(page, /Preferred language/);
  // feedback: who receives a report, and report a bug.
  assert.equal(SETTINGS_HINTS.feedback, 'Reports go to the people who run this server, with details of the app and the device. Crashes and playback failures are reported on their own.');
  assert.match(page, /\{SETTINGS_HINTS\.feedback\}/);
});

test("16.C4: the countdown is the design system's select, \"Countdown\", 1 s to 15 s, its line as the hint - no slider", () => {
  const page = source('sections/SettingsPage.tsx');
  assert.match(
    page,
    /<SelectField\s+label=\{SETTINGS_LABELS\.countdown\}\s+hint=\{SETTINGS_HINTS\.countdown\}\s+value=\{String\(binge\.countdownSec\)\}\s+options=\{COUNTDOWN_CHOICES\.map\(\(n\) => \(\{ value: String\(n\), label: countdownText\(n\) \}\)\)\}\s+onChange=\{\(v\) => updateBinge\(\{ countdownSec: Number\(v\) \}\)\}/,
  );
  assert.doesNotMatch(page, /type="range"|Countdown before auto-skip|Seconds between the countdown/);
  assert.equal(SETTINGS_HINTS.countdown, 'Seconds the player counts down before it skips the intro or starts the next episode.');
  // The select: 42 px on a phone, 34 px from a computer's width on, its
  // choice in the mono face, the chevron in blue; its hint under it.
  for (const c of ['h-[2.625rem]', 'md:h-[2.125rem]', 'font-mono', 'appearance-none']) assert.ok(classes(SELECT_LOOK.control).includes(c), c);
  assert.ok(classes(SELECT_LOOK.chevron).includes('text-chino-accent'));
  assert.match(page, /<select\s+id=\{id\}[\s\S]*?className=\{SELECT_LOOK\.control\}/);
  assert.match(page, /<span id=\{hintId\} className="text-xs text-chino-dim leading-relaxed">\s*\{hint\}/);
});

test("2.1: the dialogs' buttons and create list answer on 48 px - drawn 42 on a phone, the rest an ::after centred on them", () => {
  const shape = classes(BUTTON_LG_MD);
  // Drawn: 42 px on a phone, 34 px from a computer's width on.
  for (const c of ['relative', 'h-[2.625rem]', 'md:h-[2.125rem]']) assert.ok(shape.includes(c), c);
  // Touched: 48 x 48 at least (Tailwind's 12 = 3rem = 48 px), never
  // narrower than the button, centred on it.
  for (const c of ["after:content-['']", 'after:absolute', 'after:w-12', 'after:h-12', 'after:min-w-full', 'after:left-1/2', 'after:top-1/2', 'after:-translate-x-1/2', 'after:-translate-y-1/2']) {
    assert.ok(shape.includes(c), c);
  }
  assert.ok(BUTTON_LG_MD.endsWith(HIT_48));
  // The same height of button in every dialog: create list's and the
  // addon's question.
  assert.match(source('CreateListDialog.tsx'), /\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.quiet\}[\s\S]*\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.primary\}/);
  const question = source('addons/AddonActions.tsx');
  assert.match(question, /\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.quiet\}[\s\S]*\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\[question\.look\]\}/);
  assert.doesNotMatch(question, /BUTTON_SHAPE/);
  assert.match(source('sections/WatchlistSection.tsx'), /\$\{BUTTON_LG_MD\} \$\{BUTTON_LOOK\.default\}/);
});

test('8.7.4: renaming, deleting and the picker\'s create say the spec\'s sentences - never the error\'s own message', () => {
  const hub = source('sections/WatchlistSection.tsx');
  assert.match(hub, /setFormErr\(problemText\(listFailure\(e, 'rename', name\)\)\)/);
  assert.match(hub, /setFormErr\(problemText\(listFailure\(e, 'delete'\)\)\)/);
  const picker = source('AddToListPicker.tsx');
  assert.match(picker, /setErr\(problemText\(listFailure\(e, 'create', name\)\)\)/);
  for (const file of [hub, picker]) {
    assert.doesNotMatch(file, /\(e as Error\)\.message|Enter a name|Could not (rename|delete|create) list/);
  }
  // The answer's body is read in one place, and kept as a code alone.
  assert.match(readFileSync(new URL('../hooks/useWatchlists.ts', import.meta.url), 'utf8'), /import \{ listError \} from '\.\.\/lib\/watchlistCreate';/);
});

test("8.10: a list of the person's own with nothing in it shows the design system's empty state - in its row at the small size, opened at the usual size", () => {
  const hub = source('sections/WatchlistSection.tsx');
  assert.equal(hub.match(/<NothingYetWith \{\.\.\.ownListEmpty\(list\.name\)\} small \/>/g)?.length, 2);
  assert.match(hub, /const emptyList = !list\.isDefault \? \(\s*<NothingYetWith \{\.\.\.ownListEmpty\(list\.name\)\} \/>/);
});

test('one name for the back arrow on every screen: "back" (watchlist 8.11, browse 5)', () => {
  for (const file of ['DetailPage.tsx', 'PersonPage.tsx', 'ProfilePage.tsx', 'PlayerPage.tsx', 'sections/WatchlistSection.tsx', 'chino/ScreenBar.tsx']) {
    const text = source(file);
    assert.match(text, /aria-label=\{SCREEN_BAR\.back\}/, file);
    assert.doesNotMatch(text, /(title|aria-label)="Back( to Watchlist)?"/, file);
  }
});
