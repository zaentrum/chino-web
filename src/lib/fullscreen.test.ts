// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fullscreenStep,
  fullscreenWay,
  pressFullscreen,
  type FullscreenDocument,
  type FullscreenPage,
  type FullscreenVideo,
} from './fullscreen.ts';

/** A browser as the press meets it: the player's wrapper, the video and
 *  the document, each with what this browser has, and what was called. */
function browser({ page = true, video = true, exit = true }: { page?: boolean; video?: boolean; exit?: boolean } = {}) {
  const calls: string[] = [];
  const wrap: FullscreenPage = {};
  const doc: FullscreenDocument = { fullscreenElement: null };
  const vid: FullscreenVideo = {};
  if (page) {
    wrap.requestFullscreen = () => {
      calls.push('page: enter');
      doc.fullscreenElement = wrap;
      return Promise.resolve();
    };
  }
  if (exit) {
    doc.exitFullscreen = () => {
      calls.push('page: leave');
      doc.fullscreenElement = null;
      return Promise.resolve();
    };
  }
  if (video) {
    vid.webkitDisplayingFullscreen = false;
    vid.webkitEnterFullscreen = () => {
      calls.push('video: enter');
      vid.webkitDisplayingFullscreen = true;
    };
    vid.webkitExitFullscreen = () => {
      calls.push('video: leave');
      vid.webkitDisplayingFullscreen = false;
    };
  }
  return { wrap, vid, doc, calls };
}

test('11.C55: where the page can go full screen, fullscreen asks the page, as before - also where the video could', () => {
  for (const video of [true, false]) {
    const b = browser({ video });
    assert.equal(fullscreenWay(b.wrap, b.vid), 'page');
    assert.equal(pressFullscreen(b.wrap, b.vid, b.doc), 'enter-page');
    assert.deepEqual(b.calls, ['page: enter']);
  }
});

test('11.C55: with requestFullscreen taken away, a press throws nothing and opens the video\'s own full screen', () => {
  const b = browser({ page: false, exit: false });
  assert.equal('requestFullscreen' in b.wrap, false);
  assert.equal(fullscreenWay(b.wrap, b.vid), 'video');
  let step;
  assert.doesNotThrow(() => { step = pressFullscreen(b.wrap, b.vid, b.doc); });
  assert.equal(step, 'enter-video');
  assert.deepEqual(b.calls, ['video: enter']);
});

test('11.C55: where neither the page nor the video can go full screen, there is none, and a press does nothing', () => {
  const b = browser({ page: false, video: false, exit: false });
  assert.equal(fullscreenWay(b.wrap, b.vid), 'none');
  assert.doesNotThrow(() => assert.equal(pressFullscreen(b.wrap, b.vid, b.doc), 'nothing'));
  assert.deepEqual(b.calls, []);
  // Before the player has its elements.
  assert.equal(fullscreenWay(null, null), 'none');
  assert.equal(fullscreenWay(undefined, undefined), 'none');
  assert.doesNotThrow(() => assert.equal(pressFullscreen(null, null, {}), 'nothing'));
});

test('11.C55: exit fullscreen leaves the page\'s full screen, and nothing where the browser has no way out', () => {
  const b = browser();
  pressFullscreen(b.wrap, b.vid, b.doc);
  assert.equal(fullscreenStep(b.wrap, b.vid, b.doc), 'leave-page');
  assert.equal(pressFullscreen(b.wrap, b.vid, b.doc), 'leave-page');
  assert.deepEqual(b.calls, ['page: enter', 'page: leave']);
  // Full screen with no exitFullscreen: no call on what is not there.
  const none = browser({ exit: false });
  none.doc.fullscreenElement = none.wrap;
  assert.doesNotThrow(() => assert.equal(pressFullscreen(none.wrap, none.vid, none.doc), 'nothing'));
  assert.deepEqual(none.calls, []);
});

test('11.C55: the same press - the F key\'s too - leaves the video\'s own full screen while it is on', () => {
  const b = browser({ page: false, exit: false });
  pressFullscreen(b.wrap, b.vid, b.doc);
  assert.equal(fullscreenStep(b.wrap, b.vid, b.doc), 'leave-video');
  assert.equal(pressFullscreen(b.wrap, b.vid, b.doc), 'leave-video');
  assert.deepEqual(b.calls, ['video: enter', 'video: leave']);
  assert.equal(pressFullscreen(b.wrap, b.vid, b.doc), 'enter-video');
  // On, with no way out of it: nothing.
  const stuck: FullscreenVideo = { webkitEnterFullscreen: () => undefined, webkitDisplayingFullscreen: true };
  assert.doesNotThrow(() => assert.equal(pressFullscreen({}, stuck, {}), 'nothing'));
});

test('11.C55: a full screen the browser refuses raises nothing: thrown, refused in its promise, or answered with no promise', async () => {
  const refused: unknown[] = [];
  const onRefusal = (reason: unknown) => { refused.push(reason); };
  process.on('unhandledRejection', onRefusal);
  try {
    // The video's own, before its metadata is in: the browser throws.
    const early: FullscreenVideo = { webkitEnterFullscreen: () => { throw new Error('InvalidStateError'); } };
    assert.doesNotThrow(() => assert.equal(pressFullscreen({}, early, {}), 'enter-video'));
    // The page's, not allowed here: the promise is refused, in and out.
    const no = () => Promise.reject(new Error('NotAllowedError'));
    assert.doesNotThrow(() => pressFullscreen({ requestFullscreen: no }, null, {}));
    assert.doesNotThrow(() => pressFullscreen({}, null, { fullscreenElement: {}, exitFullscreen: no }));
    // A browser that throws at once, and one whose call answers with no promise.
    assert.doesNotThrow(() => pressFullscreen({ requestFullscreen: () => { throw new TypeError('no'); } }, null, {}));
    assert.doesNotThrow(() => pressFullscreen({ requestFullscreen: () => undefined }, null, {}));
    assert.doesNotThrow(() => pressFullscreen({}, null, { fullscreenElement: {}, exitFullscreen: () => undefined }));
    // Long enough for a refusal left unhandled to be reported.
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(refused, []);
  } finally {
    process.off('unhandledRejection', onRefusal);
  }
});

test('11.C55: the player\'s button and its F key go through the press, and the button shows only where there is a full screen', () => {
  const player = readFileSync(new URL('../components/PlayerPage.tsx', import.meta.url), 'utf8');
  // No call on a method the browser may not have: every one left is asked for with ?.
  assert.doesNotMatch(player, /\.requestFullscreen\(/);
  assert.doesNotMatch(player, /\.exitFullscreen\(/);
  // The press is the one function, for the button and for the F key.
  assert.match(player, /const toggleFullscreen = \(\) => \{\s*pressFullscreen\(wrapRef\.current, videoRef\.current as FullscreenVideo \| null, document\);\s*\};/);
  assert.match(player, /case 'f':\s*toggleFullscreen\(\);/);
  assert.match(player, /onClick=\{toggleFullscreen\}/);
  // What the browser has, asked before there is an element; no button where it has none.
  assert.match(player, /const fullscreenOffered =\s*fullscreenWay\(Element\.prototype, HTMLVideoElement\.prototype as FullscreenVideo\) !== 'none';/);
  assert.match(player, /\{fullscreenOffered && \(\s*<button\s+onClick=\{toggleFullscreen\}/);
  assert.equal(player.match(/onClick=\{toggleFullscreen\}/g)?.length, 1);
});
