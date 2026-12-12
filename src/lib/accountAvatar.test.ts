// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountAvatar, avatarColour, avatarInitials, avatarSeed, AVATAR_COLOURS } from './accountAvatar.ts';

const row = (name: string, email: string, initials: string, colour: string) => ({ name, email, initials, colour });

// The same table, line for line, is in the tests of chino's four apps,
// worked out apart from their code: a name, an email address, the initials,
// the colour. All twelve colours are in it.
const shared = [
  row("Demo User", "", "du", "58A6FF"), // a name alone, as it is written
  row("Demo", "viewer@example.com", "d", "EAB308"), // the email before the name
  row("Someone", "someone@example.org", "s", "4ADE80"),
  row("", "", "?", "58A6FF"), // neither
  row("Alex Urban", "alex.urban@example.com", "au", "9E86FF"),
  row("Alex Urban", "  Alex.Urban@Example.COM ", "au", "9E86FF"), // the same account, its email in another case
  row("Anna", "", "a", "FF6B6B"), // one word
  row("  Anna ", "   ", "a", "FF6B6B"), // the same: blanks around the name, a blank email
  row("Anna", "anna@example.com", "a", "14B8A6"),
  row("Ada Maria Lind", "ada@example.org", "am", "E879F9"), // three words
  row("demo.user", "demo.user@example.com", "du", "FB923C"), // a user name with a dot
  row("first_last-name", "", "fl", "EAB308"), // an underscore, a hyphen
  row("Mia\u00A0Lou", "", "ml", "9E86FF"), // a no-break space is a space
  row("Iris Ivy", "iris@example.com", "ii", "38BDF8"), // i, in a Turkish locale too
  row("\u00C9lodie \u00C5ngstr\u00F6m", "elodie@example.com", "\u00E9\u00E5", "F472B6"), // letters with an accent
  row("\uD83E\uDD8A Fox", "fox@example.org", "\uD83E\uDD8Af", "FB923C"), // a first character of two UTF-16 units
  row("\uD801\uDC14\uD801\uDC2F\uD801\uDC45", "", "\uD801\uDC3C", "FFB454"), // a capital of two UTF-16 units
  row("Long Address", "a.long.address.for.one.account@example.com", "la", "2EA043"), // far past 32 bits
];

test('3.C12: the initials and the colour are the ones every app gives an account', () => {
  for (const { name, email, initials, colour } of shared) {
    assert.equal(avatarInitials(name), initials, `the initials of '${name}'`);
    assert.equal(avatarColour(avatarSeed(name, email)), `#${colour}`, `the colour of '${name}' '${email}'`);
  }
  assert.deepEqual(new Set(shared.map((s) => `#${s.colour}`)), new Set(AVATAR_COLOURS));
});

test("3.C12: the name is the sign-in's name, else its user name, else its email address; the colour its email's", () => {
  const email = 'alex.urban@example.com';
  const colour = '#9E86FF';
  assert.deepEqual(accountAvatar({ name: 'Alex Urban', preferred_username: 'alexu', email }), { name: 'Alex Urban', initials: 'au', colour });
  assert.deepEqual(accountAvatar({ preferred_username: 'alexu', email }), { name: 'alexu', initials: 'a', colour });
  assert.deepEqual(accountAvatar({ email: 'viewer@example.com' }), { name: 'viewer@example.com', initials: 'vc', colour: '#EAB308' });
  assert.deepEqual(accountAvatar({ name: 'Anna' }), { name: 'Anna', initials: 'a', colour: '#FF6B6B' });
  assert.deepEqual(accountAvatar(undefined), { name: '', initials: '?', colour: '#58A6FF' });
});

const avatar = readFileSync(new URL('../components/Avatar.tsx', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test("3.C12: the avatar is drawn in the mono face, dark on the account's colour, and a screen reader hears the name", () => {
  assert.match(avatar, /className=\{`[^`]*\bfont-mono\b/);
  assert.match(avatar, /className=\{`[^`]*\btext-chino-bg\b/);
  assert.match(avatar, /backgroundColor: colour/);
  assert.match(avatar, /width: `\$\{size\}px`, height: `\$\{size\}px`/);
  assert.doesNotMatch(avatar, /rounded|radius|uppercase/i);
  assert.match(avatar, /role="img"\s+aria-label=\{name \|\| 'Account'\}/);
});

test("3.C13: the avatar draws no picture, the sign-in's neither", () => {
  assert.doesNotMatch(avatar, /<img|picture|\bsrc\b|url\(|https?:/i);
});
