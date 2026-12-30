// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageLeaving, watchLeaving } from './pageLeaving.ts';
import { openedInApp, openInPage, takePages } from './openInPage.ts';

const navigate = (sameDocument: boolean, downloadRequest: string | null = null) =>
  Object.assign(new Event('navigate'), { destination: { sameDocument }, downloadRequest });

test('14.C24: a page is being left while it loads another document, not for a step within it or a download', () => {
  const page = new EventTarget();
  const navigation = new EventTarget();
  const stop = watchLeaving(page, navigation);
  navigation.dispatchEvent(navigate(true));
  navigation.dispatchEvent(navigate(false, 'file.csv'));
  assert.equal(pageLeaving(), false);
  navigation.dispatchEvent(navigate(false));
  assert.equal(pageLeaving(), true);
  // One that left nothing was none.
  assert.equal(pageLeaving(Date.now() + 10_001), false);
  page.dispatchEvent(new Event('pagehide'));
  assert.equal(pageLeaving(), true);
  page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(pageLeaving(), false);
  stop();
});

test('14.C24: a page is opened in the document by whoever mounts the pages, and marked as opened from the app', () => {
  assert.equal(openInPage('/player/t1'), null);
  const opened: string[] = [];
  const stop = takePages((path) => {
    opened.push(path);
    return () => opened.push('back');
  });
  openInPage('/player/t1')?.();
  assert.deepEqual(opened, ['/player/t1', 'back']);
  stop();
  assert.equal(openInPage('/player/t1'), null);
  assert.equal(openedInApp({ chinoFromApp: true }), true);
  assert.equal(openedInApp(null), false);
  assert.equal(openedInApp({ other: true }), false);
});
