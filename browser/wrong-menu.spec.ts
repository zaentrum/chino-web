// Wrong movie, wrong show, wrong episode (change 6.C31), as drawn: the menu by
// keyboard alone, a press that is not sent, an answer after the person has
// left, the server that takes no such word, sizes and axe. The app is built as
// it ships and served with a sign-in and a chino-api of invented data
// (wrongStand.ts).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { stand, type Stand } from './wrongStand';

let s: Stand;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  s = await stand();
});
test.afterAll(() => s?.close());
test.beforeEach(() => s.reset());

test.use({ serviceWorkers: 'block', locale: 'en-GB', actionTimeout: 10_000 });

const MOVIE = 'The Marzipan Barometer';
const SHOW = 'Quibbleton Teapots';

/** Signs in, then opens the page. */
async function open(page: Page, path: string) {
  await page.goto(`${s.origin}/`);
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('oidc.user:')));
  await page.goto(`${s.origin}${path}`);
  await expect(page.getByRole('button', { name: 'like', exact: true })).toBeVisible();
}

const trigger = (page: Page, name: string) => page.getByRole('button', { name: `more for ${name}`, exact: true });
const item = (page: Page) => page.getByRole('menuitem');

test('6.C31: by keyboard alone: open, press twice, Escape back to the button, Tab on', async ({ page }) => {
  await open(page, '/i/m1');
  await page.getByRole('button', { name: 'like', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(trigger(page, MOVIE)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(item(page)).toBeFocused();
  await expect(item(page)).toHaveAccessibleName('wrong movie');

  const answered = page.waitForResponse((r) => r.url().endsWith('/wrong'));
  await page.keyboard.press('Enter');
  await expect(item(page)).toHaveAccessibleName('wrong movie · reported');
  await expect(item(page)).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('wrong movie · reported');
  // A press while one is on its way does nothing: wait for the answer.
  await (await answered).finished();
  expect(s.presses).toEqual(['PUT m1']);

  await page.keyboard.press('Space');
  await expect(item(page)).toHaveAccessibleName('wrong movie');
  await expect(item(page)).toBeFocused();
  await expect.poll(() => s.presses).toEqual(['PUT m1', 'DELETE m1']);
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
    await page.keyboard.press(key);
    await expect(item(page)).toBeFocused();
  }

  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger(page, MOVIE)).toBeFocused();

  await page.keyboard.press('Space');
  await expect(item(page)).toBeFocused();
});

test('6.C31: by keyboard alone: Tab closes the menu and goes on to what follows it', async ({ page }) => {
  await open(page, '/i/s1');
  await trigger(page, SHOW).focus();
  await page.keyboard.press('Enter');
  await expect(item(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Season 1/ })).toBeFocused();
});

test('6.C31: a press beside the menu closes it, the focus back on its button', async ({ page }) => {
  await open(page, '/i/m1');
  await trigger(page, MOVIE).click();
  await expect(item(page)).toBeFocused();
  await page.getByText('A keeper follows').click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger(page, MOVIE)).toBeFocused();
});

test('6.C31: a press on the menu itself keeps the focus, and Escape still closes', async ({ page }) => {
  await open(page, '/i/m1');
  await trigger(page, MOVIE).click();
  await expect(item(page)).toBeFocused();
  // Its own padding, above the item.
  await page.getByRole('menu').click({ position: { x: 20, y: 2 } });
  await expect(item(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger(page, MOVIE)).toBeFocused();
});

test('6.C31: an open menu stays within the window when it is turned or resized', async ({ page }) => {
  await open(page, '/i/m1');
  for (const [from, to] of [
    [{ width: 844, height: 390 }, { width: 390, height: 844 }],
    [{ width: 1280, height: 800 }, { width: 360, height: 800 }],
  ]) {
    await page.setViewportSize(from);
    await trigger(page, MOVIE).click();
    await expect(item(page)).toBeFocused();
    await page.setViewportSize(to);
    await expect
      .poll(async () => {
        const box = (await page.getByRole('menu').boundingBox())!;
        return box.x >= 0 && box.x + box.width <= to.width;
      })
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
});

for (const status of [500, 429]) {
  test(`6.C31: a ${status} goes back and says not sent; the next press sends it`, async ({ page }) => {
    s.answers = [status];
    await open(page, '/i/m1');
    await trigger(page, MOVIE).click();
    await item(page).click();
    await expect(item(page)).toHaveAccessibleName('wrong movie · not sent');
    await expect(page.getByRole('status')).toHaveText('wrong movie · not sent');
    await expect(item(page)).toBeFocused();
    await item(page).click();
    await expect(item(page)).toHaveAccessibleName('wrong movie · reported');
    expect(s.presses).toEqual(['PUT m1', 'PUT m1']);
  });
}

for (const [state, then] of [
  ['reported', 'wrong movie'],
  ['corrected', 'wrong movie · reported'],
  ['checked', 'wrong movie · reported'],
]) {
  test(`6.C31: a title read as ${state} says so, and a press says “${then}”`, async ({ page }) => {
    s.wrong = { m1: state };
    await open(page, '/i/m1');
    await trigger(page, MOVIE).click();
    await expect(item(page)).toHaveAccessibleName(`wrong movie · ${state}`);
    await item(page).click();
    await expect(item(page)).toHaveAccessibleName(then);
  });
}

test('6.C31: an answer after the person has left changes nothing on the next title', async ({ page }) => {
  s.answers = ['held'];
  await open(page, '/i/m1');
  await trigger(page, MOVIE).click();
  await item(page).click();
  await expect.poll(() => s.presses).toEqual(['PUT m1']);
  await page.goto(`${s.origin}/i/m2`);
  await trigger(page, 'Gravel Lantern').click();
  await expect(item(page)).toHaveAccessibleName('wrong movie');
  s.release(200);
  await page.waitForLoadState('networkidle');
  await expect(item(page)).toHaveAccessibleName('wrong movie');
});

test('6.C31: a show and its episodes’ rows, each its own word; a press in a row plays nothing', async ({ page }) => {
  await open(page, '/i/s1');
  await trigger(page, SHOW).click();
  await expect(item(page)).toHaveAccessibleName('wrong show');
  await item(page).click();
  await expect(item(page)).toHaveAccessibleName('wrong show · reported');

  await trigger(page, 'S01E01').click();
  await expect(page.getByRole('menu')).toHaveCount(1);
  await expect(item(page)).toHaveAccessibleName('wrong episode');
  // Nothing of the next row is drawn over it, and a press on it plays nothing.
  expect(await onTop(item(page))).toBe(true);
  await item(page).click();
  await expect(item(page)).toHaveAccessibleName('wrong episode · reported');
  expect(new URL(page.url()).pathname).toBe('/i/s1');
  expect(s.presses).toEqual(['PUT s1', 'PUT e1']);
  await trigger(page, 'S01E02').click();
  await expect(item(page)).toHaveAccessibleName('wrong episode');
});

test('6.C31: no button and no menu where the server takes no such word', async ({ page }) => {
  s.features = {};
  s.wrong = { s1: 'reported', e1: 'reported' };
  await open(page, '/i/s1');
  await expect(page.getByRole('group', { name: /^S01E01 / })).toBeVisible();
  await expect(page.getByRole('button', { name: /^more for / })).toHaveCount(0);
  await expect(page.getByText(/wrong (show|episode)/)).toHaveCount(0);
});

/** Whether the middle of the control is the control itself. */
const onTop = (control: Locator) =>
  control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });

/** The button and its open menu as drawn. */
async function fits(page: Page, name: string, width: number, words: string) {
  const button = trigger(page, name);
  await button.scrollIntoViewIfNeeded();
  const b = (await button.boundingBox())!;
  expect(b.width, 'button width').toBeGreaterThanOrEqual(44);
  expect(b.height, 'button height').toBeGreaterThanOrEqual(44);
  expect(b.x, 'button left').toBeGreaterThanOrEqual(0);
  expect(b.x + b.width, 'button right').toBeLessThanOrEqual(width);
  expect(await onTop(button), 'button on top').toBe(true);
  await button.click();
  await expect(item(page)).toHaveAccessibleName(words);
  await expect(item(page)).toBeFocused();
  const m = (await page.getByRole('menu').boundingBox())!;
  expect(m.x, 'menu left').toBeGreaterThanOrEqual(0);
  expect(m.x + m.width, 'menu right').toBeLessThanOrEqual(width);
  // Nothing of the item's text is cut, and nothing lies over it: not the
  // next row, not a bar at the window's foot.
  expect(await item(page).evaluate((el) => [...el.querySelectorAll('span'), el].every((x) => x.scrollWidth <= x.clientWidth + 1))).toBe(true);
  expect(await onTop(item(page)), 'item on top').toBe(true);
  await page.keyboard.press('Escape');
}

for (const width of [320, 390, 1280]) {
  for (const text of [100, 200]) {
    test.describe(`${width} px, ${text} % text`, () => {
      // At 200 % text a page that overflows is zoomed out by a phone's
      // browser, and the pointer's places with it: the window stays as wide.
      test.use({ viewport: { width, height: 800 }, isMobile: width < 600 && text === 100, hasTouch: width < 600 });

      /** The page's width with what it holds, the text as large as asked. */
      async function shown(page: Page, path: string) {
        await open(page, path);
        if (path === '/i/s1') await expect(page.getByRole('group', { name: /^S01E02 / })).toBeVisible();
        if (text !== 100) await page.addStyleTag({ content: `html { font-size: ${text}% !important; }` });
        return page.evaluate(() => document.documentElement.scrollWidth);
      }

      for (const [what, path, names] of [
        ['a movie', '/i/m1', [[MOVIE, 'wrong movie · reported · not sent', 'm1']]],
        ['a show and its rows', '/i/s1', [[SHOW, 'wrong show · reported · not sent', 's1'], ['S01E01', 'wrong episode · reported · not sent', 'e1'], ['S01E02', 'wrong episode · reported · not sent', 'e2']]],
      ] as const) {
        // The longest the item says: a title read as reported, whose take-back
        // is not sent.
        test(`6.C31: ${what}: the button and the menu stand within the window`, async ({ page }) => {
          s.watched = true;
          s.trailer = true;
          s.features = {};
          const without = await shown(page, path);
          s.features = { wrongTitle: true };
          for (const [, , id] of names) s.wrong[id] = 'reported';
          expect(await shown(page, path), 'the page no wider').toBeLessThanOrEqual(Math.max(without, width));
          for (const [name, words] of names) {
            s.answers = [500];
            await trigger(page, name).click();
            await item(page).click();
            await expect(item(page)).toHaveAccessibleName(words);
            await page.keyboard.press('Escape');
            await fits(page, name, width, words);
          }
        });
      }
    });
  }
}

/** What axe finds in the part of the page `selector` names. */
async function axe(page: Page, selector?: string) {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  return page.evaluate(async (part) => {
    const run = (window as unknown as { axe: { run(context: unknown): Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } }).axe.run;
    const found = await run(part ? { include: [part] } : document);
    return found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }, selector);
}

for (const [screen, width] of [
  ['a computer', 1280],
  ['a phone', 390],
] as const) {
  test.describe(`axe on ${screen}`, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: width < 600, hasTouch: width < 600 });

    for (const [what, path, name] of [
      ['a movie', '/i/m1', MOVIE],
      ['a show', '/i/s1', SHOW],
      ['an episode’s row', '/i/s1', 'S01E01'],
    ]) {
      test(`6.C31: ${what}: nothing with the menu closed or open, nothing the page did not have`, async ({ page }) => {
        const rows = async () => {
          if (path === '/i/s1') await expect(page.getByRole('group', { name: /^S01E02 / })).toBeVisible();
        };
        const rules = (found: string[]) => [...new Set(found.map((f) => f.split(':')[0]))].sort();
        s.features = {};
        await open(page, path);
        await rows();
        const before = rules(await axe(page));
        s.features = { wrongTitle: true };
        await open(page, path);
        await rows();
        expect(rules(await axe(page))).toEqual(before);
        // The button's row: the title's, or the episode's actions line.
        await trigger(page, name).evaluate((el) => el.parentElement!.parentElement!.setAttribute('data-axe', ''));
        expect(await axe(page, '[data-axe]')).toEqual([]);
        await trigger(page, name).click();
        await expect(item(page)).toBeFocused();
        expect(await axe(page, '[data-axe]')).toEqual([]);
        await item(page).click();
        await expect(item(page)).toHaveAccessibleName(/ · reported$/);
        expect(await axe(page, '[data-axe]')).toEqual([]);
      });
    }
  });
}
