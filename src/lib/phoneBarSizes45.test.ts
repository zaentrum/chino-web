// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// Issue #45: figures 2.8 and 2.9 of the frame's chapter (change 2.C3) draw, at
// 360 x 780, the product's name at 18 px, 6 px after the chevron, and each
// tab's icon at 24 px. This renders the real components to markup, builds the
// app's stylesheet for that markup with Tailwind and the app's own config, and
// reads the sizes the stylesheet gives the drawn elements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { createServer } from 'vite';

const ROOT_PX = 16;

// The components are TSX, which node does not load by itself: vite does, as the app's build does.
const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, plugins: [], esbuild: { jsx: 'automatic' }, logLevel: 'silent', root: new URL('../..', import.meta.url).pathname });
const { PhoneProductMark } = await vite.ssrLoadModule('/src/components/chino/PhoneProductMark.tsx');
const { ChinoMobileNav } = await vite.ssrLoadModule('/src/components/chino/ChinoMobileNav.tsx');
await vite.close();

const markup =
  renderToStaticMarkup(createElement(PhoneProductMark, { onHome: () => {} })) +
  renderToStaticMarkup(createElement(ChinoMobileNav, { activeSection: 'home', onSectionChange: () => {} }));

const css = (await postcss([
  tailwindcss({ config: new URL('../../tailwind.config.ts', import.meta.url).pathname, content: [{ raw: markup, extension: 'html' }] }),
]).process(readFileSync(new URL('../index.css', import.meta.url), 'utf8'), { from: undefined })).root;

/** The element's tags as { name, classes, svg } in document order. */
function elements(): { tag: string; classes: string[] }[] {
  return [...markup.matchAll(/<(\w+)([^>]*)>/g)].map((m) => ({
    tag: m[1],
    classes: (/class="([^"]*)"/.exec(m[2])?.[1] ?? '').split(/\s+/).filter(Boolean),
  }));
}

/** A length in px: rem at the root size. */
function px(v: string): number {
  const m = /^(-?[\d.]+)(px|rem)$/.exec(v.trim());
  assert.ok(m, `not a plain length: ${v}`);
  return Number(m[1]) * (m[2] === 'rem' ? ROOT_PX : 1);
}

/** What the stylesheet computes for a property of the element: the last
 *  declaration, in the sheet's order, of a rule that is one plain class
 *  selector of the element's. */
function computed(classes: string[], prop: string): string {
  let value: string | undefined;
  css.walkRules((rule) => {
    const plain = rule.selectors.map((sel) => sel.replace(/\\(.)/g, '$1')).some((sel) => sel.startsWith('.') && classes.includes(sel.slice(1)));
    if (!plain) return;
    rule.walkDecls(prop, (d) => { value = d.value; });
  });
  assert.ok(value, `${prop} is not set on .${classes.join('.')}`);
  return value;
}

test('#45: the product name is drawn at 18 px, 6 px after the chevron', () => {
  const [button, chevron] = elements().filter((e) => e.tag === 'button' || e.tag === 'svg');
  assert.equal(px(computed(button.classes, 'font-size')), 18);
  assert.equal(px(computed(button.classes, 'gap')), 6);
  assert.equal(px(computed(chevron.classes, 'width')), 16);
});

test('#45: each tab icon is drawn at 24 px', () => {
  const icons = elements().filter((e) => e.tag === 'svg').slice(1);
  assert.equal(icons.length, 5);
  for (const icon of icons) {
    assert.equal(px(computed(icon.classes, 'width')), 24);
    assert.equal(px(computed(icon.classes, 'height')), 24);
  }
});
