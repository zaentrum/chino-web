import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import postcss, { type Rule } from 'postcss';

// What the design system's stylesheet does to a page of the app that uses one
// of its components (components/designSystem.ts). A release of it is taken in
// only while this holds.

const require = createRequire(import.meta.url);
const sheet = postcss.parse(readFileSync(require.resolve('@nalet/design-system/styles.css'), 'utf8'));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The selectors no nc- class of the design system ties to its components. */
function outside(): { selector: string; rule: Rule }[] {
  const found: { selector: string; rule: Rule }[] = [];
  sheet.walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && 'name' in rule.parent && String(rule.parent.name).endsWith('keyframes')) return;
    for (const selector of rule.selectors) {
      // A class in :not() ties nothing: the rule is for what lacks it.
      if (!/\.nc-/.test(selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))) found.push({ selector, rule });
    }
  });
  return found;
}

const declarations = (rule: Rule) =>
  Object.fromEntries(rule.nodes.flatMap((n) => (n.type === 'decl' ? [[n.prop, n.value]] : [])));

test('the design system styles nothing outside its components but :root, body and .type-*', () => {
  const selectors = outside().map((o) => o.selector);
  assert.deepEqual(
    selectors.filter((s) => !/^\.type-[a-z0-9]+$|^\[dir=(ltr|rtl)\]$/.test(s)),
    [':root', 'body'],
  );
  // A direction sets only a number of the design system's own, which its
  // switch goes by.
  for (const { selector, rule } of outside().filter((o) => o.selector.startsWith('[dir='))) {
    for (const prop of Object.keys(declarations(rule))) assert.match(prop, /^--nc-/, selector);
  }
});

test("its :root sets no custom property of the app's or of Tailwind's", () => {
  for (const { rule } of outside().filter((o) => o.selector === ':root')) {
    for (const [prop, value] of Object.entries(declarations(rule))) {
      if (prop === 'color-scheme') assert.equal(value, 'dark');
      else assert.match(prop, /^--(?!chino-|tw-)/);
    }
  }
});

test("its body rule changes nothing of the app's body", () => {
  const [body] = outside().filter((o) => o.selector === 'body');
  const rule = declarations(body.rule);
  assert.deepEqual(Object.keys(rule).sort(), ['background', 'color', 'font-family']);
  // Ground and ink: the classes on the app's body weigh more than the element.
  const classes = read('../../index.html').match(/<body class="([^"]*)"/)?.[1].split(' ') ?? [];
  assert.ok(classes.includes('bg-[#0B0F19]'), 'the body has its ground from a class');
  assert.ok(classes.includes('text-white'), 'the body has its ink from a class');
  // The face: the rule comes after index.css, so it has to name the same one.
  const face = (stack: string) => stack.replace(/['"]/g, '').replace(/,\s*/g, ',');
  const own = read('../index.css').match(/\n {2}body \{\s*font-family: ([^;]+);/)?.[1] ?? '';
  const named = rule['font-family'].replace(/var\((--[a-z-]+)\)/, (_, name: string) =>
    outside()
      .filter((o) => o.selector === ':root')
      .map((o) => declarations(o.rule)[name])
      .join(''),
  );
  assert.equal(face(named), face(own));
});

test('the app takes its components from components/designSystem.ts alone', () => {
  const src = fileURLToPath(new URL('..', import.meta.url));
  // An import of types alone brings no code, so needs no stylesheet.
  const takes = /^(?:import|export)\b(?! type\b)[^;'"]*['"]@nalet\/design-system|\bimport\(\s*['"]@nalet\/design-system/m;
  const importers = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'))
    .filter((f) => takes.test(readFileSync(src + f, 'utf8')));
  assert.deepEqual(importers, ['components/designSystem.ts']);
});
