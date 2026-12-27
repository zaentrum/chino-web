// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioOptions, everyLanguage, sameChoice, subtitleOptions } from './settingsLanguages.ts';
import { SUBTITLES_OFF_ROW } from './playerMenus.ts';
import { LIBRARY_LANGUAGES } from './languages.ts';

const labels = (o: { choices: { label: string }[] }) => o.choices.map((c) => c.label);

test("the subtitle setting offers the server's languages, named as the player's menus name them", () => {
  const o = subtitleOptions(['en', 'de', 'zh-Hans'], 'off');
  assert.equal(o.every, false);
  assert.deepEqual(labels(o), ['off', 'English', 'German', 'Chinese (Simplified)']);
  assert.deepEqual(o.choices.map((c) => c.value), ['off', 'en', 'de', 'zh-Hans']);
  // A region in the standard form, as the menu has it.
  assert.deepEqual(labels(subtitleOptions(['pt-BR'], 'off')), ['off', 'Portuguese (Brazil)']);
  // Codes that name no language, or one twice, offer nothing more.
  assert.deepEqual(labels(subtitleOptions(['und', 'en', 'eng'], 'off')), ['off', 'English']);
});

test('the subtitle setting says "off" as the player\'s subtitles menu does, with or without the server\'s languages', () => {
  assert.equal(SUBTITLES_OFF_ROW, 'off');
  for (const server of [['en', 'de'], []]) {
    const off = subtitleOptions(server, 'off').choices[0];
    assert.deepEqual(off, { value: 'off', label: SUBTITLES_OFF_ROW });
    // Never "Off": the menu's word, lowercase.
    assert.ok(!subtitleOptions(server, 'eng').choices.some((c) => c.label === 'Off'));
  }
});

test('what is set stays among the choices, and shows as set', () => {
  // An older setting's code is the server's language.
  const o = subtitleOptions(['en', 'de'], 'eng');
  assert.deepEqual(labels(o), ['off', 'English', 'German']);
  assert.equal(sameChoice('eng', 'en'), true);
  assert.equal(sameChoice('zh-Hans', 'zh-Hant'), false);
  assert.equal(sameChoice('off', 'off'), true);
  // A language the server no longer names: kept, last.
  assert.deepEqual(labels(subtitleOptions(['en', 'de'], 'jpn')), ['off', 'English', 'German', 'Japanese']);
});

const alphabetical = (names: string[]) => assert.deepEqual(names, [...names].sort(new Intl.Collator('en').compare));

test("16.C3: where every language is offered, the one set and the browser's come first, the others alphabetically", () => {
  const audio = labels(audioOptions('jpn', 'de-CH'));
  assert.deepEqual(audio.slice(0, 3), ['Original', 'Japanese', 'German']);
  alphabetical(audio.slice(3));
  const subtitles = labels(subtitleOptions([], 'fr', 'de-CH'));
  assert.deepEqual(subtitles.slice(0, 3), ['off', 'French', 'German']);
  alphabetical(subtitles.slice(3));
  // One language set and spoken by the browser stands once.
  assert.deepEqual(labels(audioOptions('deu', 'de-CH')).filter((n) => n === 'German'), ['German']);
  // Nothing set: the browser's alone.
  assert.equal(labels(audioOptions('orig', 'it'))[1], 'Italian');
  // Chinese in the browser's script.
  assert.equal(labels(subtitleOptions([], 'off', 'zh-TW'))[1], 'Chinese (Traditional)');
});

test("16.C3: the server's subtitle languages stay in its order", () => {
  assert.deepEqual(labels(subtitleOptions(['en', 'de'], 'de', 'de-CH')), ['off', 'English', 'German']);
});

test('a server that names none offers every language by name, the one set first', () => {
  const o = subtitleOptions([], 'eng');
  assert.equal(o.every, true);
  assert.equal(o.choices[0].label, 'off');
  const names = labels(o).slice(1);
  assert.equal(names[0], 'English');
  alphabetical(names.slice(1));
  for (const name of ['English', 'German', 'Japanese', 'Chinese', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Tagalog']) {
    assert.ok(names.includes(name), name);
  }
  // Each language once, and each by a name, never by its code.
  assert.equal(new Set(names).size, names.length);
  for (const c of o.choices.slice(1)) assert.notEqual(c.label.toLowerCase(), c.value.toLowerCase(), c.value);
});

test('every language a library carries is offered by its name, Tibetan too', () => {
  const offered = everyLanguage(false).map((c) => c.value);
  assert.deepEqual([...offered].sort(), [...LIBRARY_LANGUAGES].sort());
  assert.equal(everyLanguage(false).find((c) => c.value === 'bo')?.label, 'Tibetan');
});

test('the audio setting: Original, then every language by name - no list fixed in the app', () => {
  const o = audioOptions('orig');
  assert.equal(o.every, true);
  assert.equal(o.choices[0].label, 'Original');
  assert.equal(o.choices[0].value, 'orig');
  assert.ok(labels(o).includes('Dutch'));
  assert.ok(labels(o).includes('Korean'));
  // Audio has no scripts.
  assert.ok(!labels(o).includes('Chinese (Simplified)'));
  assert.equal(everyLanguage(false).length + 2, everyLanguage(true).length);
  for (const c of o.choices.slice(1)) assert.notEqual(c.label.toLowerCase(), c.value.toLowerCase(), c.value);
  // An older setting's code shows as the language it names.
  assert.equal(audioOptions('deu').choices.find((c) => sameChoice(c.value, 'deu'))?.label, 'German');
});
