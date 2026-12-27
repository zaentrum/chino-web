// The languages Settings offers (docs/chino, subtitles: the setting;
// playback: the audio setting): the server's subtitle languages, read from
// its configuration as the player's menu reads them, never a list fixed in
// the app; a server that names none offers every language by name. Each is
// named as the player's menus name it ("Chinese (Simplified)"). Pure:
// settingsLanguages.test.ts runs it under node --test.

import { LIBRARY_LANGUAGES, languageName, languageTag, normalizeLang } from './languages.ts';
import { SUBTITLES_OFF_ROW } from './playerMenus.ts';

/** The subtitle setting's value for none, and the audio setting's for the
 *  language each title was made in. */
export const SUBTITLES_OFF = 'off';
export const AUDIO_ORIGINAL = 'orig';

/** What the subtitle setting calls none: "off", the word the player's
 *  subtitles menu has for it, lowercase as there. */
export const SUBTITLES_OFF_NAME = SUBTITLES_OFF_ROW;

/** A choice of a language setting: the value kept, the name shown. */
export interface LanguageChoice {
  value: string;
  label: string;
}

/** Whether two values of a setting name one language ("eng" and "en",
 *  "zh-Hans" and "zh-hans"); the setting's own words by themselves. */
export function sameChoice(a: string, b: string): boolean {
  if (a === b) return true;
  const [ta, tb] = [languageTag(a), languageTag(b)];
  return ta !== '' && ta.toLowerCase() === tb.toLowerCase();
}

const COLLATOR = new Intl.Collator('en');

/** Languages by their names, in alphabetical order - those the platform
 *  has a name for: a code is no name to pick by. */
function byName(tags: readonly string[]): LanguageChoice[] {
  return tags
    .map((value) => ({ value, label: languageName(value) }))
    .filter((c) => c.label.toLowerCase() !== c.value.toLowerCase())
    .sort((a, b) => COLLATOR.compare(a.label, b.label));
}

/** Every language by name - the languages a library carries, Chinese in
 *  either script too where the subtitles are meant. */
export function everyLanguage(scripts: boolean): LanguageChoice[] {
  return byName([...LIBRARY_LANGUAGES, ...(scripts ? ['zh-Hans', 'zh-Hant'] : [])]);
}

/** The script a tag is written in, said or implied ("zh-TW" is "Hant"). */
function scriptOf(tag: string): string {
  try {
    return new Intl.Locale(languageTag(tag)).maximize().script ?? '';
  } catch {
    return '';
  }
}

/**
 * The person's own languages first (docs/chino, settings 16.4.1; 16.C3): the
 * one set, then the device's or the browser's, each once; the others follow as
 * they stand, in alphabetical order. A language is found by its tag, else by
 * the language and, of two, the one in the same script.
 */
function ownFirst(choices: LanguageChoice[], own: readonly (string | null)[]): LanguageChoice[] {
  const first: LanguageChoice[] = [];
  for (const want of own) {
    const lang = normalizeLang(want);
    if (!want || !lang) continue;
    const same = choices.filter((c) => normalizeLang(c.value) === lang);
    const found = same.find((c) => sameChoice(c.value, want)) ?? same.find((c) => scriptOf(c.value) === scriptOf(want)) ?? same[0];
    if (found && !first.includes(found)) first.push(found);
  }
  return [...first, ...choices.filter((c) => !first.includes(c))];
}

/** The setting's current value, where the choices don't name it: kept in
 *  the list, so what is set shows as set. */
function withCurrent(choices: LanguageChoice[], current: string): LanguageChoice[] {
  if (!current || choices.some((c) => sameChoice(c.value, current))) return choices;
  const tag = languageTag(current);
  return tag ? [...choices, { value: current, label: languageName(current) }] : choices;
}

/** What a setting offers, and whether as the server names it (a few) or as
 *  every language (a list to pick from). */
export interface LanguageOptions {
  choices: LanguageChoice[];
  every: boolean;
}

/**
 * The subtitle setting's choices: "off", as the player's subtitles menu
 * says it, then the server's subtitle languages in its order (GET
 * /api/v1/subtitles/languages), named as the player's menus name them; a
 * server that names none (an empty list, or an older one without the
 * route) offers every language by name, the person's own first. The current
 * value stays among them. `device` is the browser's language.
 */
export function subtitleOptions(serverLanguages: readonly string[], current: string, device: string | null = null): LanguageOptions {
  const off = { value: SUBTITLES_OFF, label: SUBTITLES_OFF_NAME };
  const named: string[] = [];
  for (const l of serverLanguages) {
    if (languageTag(l) && !named.some((n) => sameChoice(n, l))) named.push(l);
  }
  const set = current === SUBTITLES_OFF ? '' : current;
  if (named.length === 0) return { choices: [off, ...ownFirst(withCurrent(everyLanguage(true), set), [set, device])], every: true };
  const choices = named.map((value) => ({ value, label: languageName(value) }));
  return { choices: [off, ...withCurrent(choices, set)], every: false };
}

/**
 * The audio setting's choices: "Original", then every language by name, the
 * person's own first - no server names its audio languages (chino-api has no
 * such route), so none is fixed in the app either.
 */
export function audioOptions(current: string, device: string | null = null): LanguageOptions {
  const original = { value: AUDIO_ORIGINAL, label: 'Original' };
  const set = current === AUDIO_ORIGINAL ? '' : current;
  return { choices: [original, ...ownFirst(withCurrent(everyLanguage(false), set), [set, device])], every: true };
}
