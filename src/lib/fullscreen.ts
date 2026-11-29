// Fullscreen, by what the browser has (11.C55; docs/chino, playback: held
// upright): the page's full screen where the browser can make a part of a
// page full screen; the video's own where only the video can, as on a phone
// whose browser has none for a page - the picture fills the screen under the
// system's controls, without the player's own and without the subtitles the
// page draws itself; and none where the browser has neither, where the
// player has no fullscreen button. As the decision - which full screen there
// is, what a press does now - and the press itself, on the three things it
// needs of the browser. No DOM: fullscreen.test.ts runs it under node --test.

/** What the browser makes full screen of a page: the player's wrapper. */
export interface FullscreenPage {
  requestFullscreen?: () => Promise<void> | void;
}

/** The video, where the browser has a full screen of the video's own. */
export interface FullscreenVideo {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  /** The video's own full screen is on. */
  webkitDisplayingFullscreen?: boolean;
}

/** The document: what of the page is full screen now, and the way out. */
export interface FullscreenDocument {
  fullscreenElement?: unknown;
  exitFullscreen?: () => Promise<void> | void;
}

/** The full screen a browser has for the player: the page's, the video's
 *  own, or none. */
export type FullscreenWay = 'page' | 'video' | 'none';

/**
 * Which full screen the browser has: the page's where an element can ask
 * for it, as before; else the video's own, where the video can; else none.
 * Asked of the elements, or of their prototypes before there are any.
 */
export function fullscreenWay(
  page: FullscreenPage | null | undefined,
  video: FullscreenVideo | null | undefined,
): FullscreenWay {
  if (typeof page?.requestFullscreen === 'function') return 'page';
  if (typeof video?.webkitEnterFullscreen === 'function') return 'video';
  return 'none';
}

/** What a press on fullscreen does now. */
export type FullscreenStep = 'enter-page' | 'leave-page' | 'enter-video' | 'leave-video' | 'nothing';

/**
 * What a press on fullscreen or exit fullscreen, or the F key, does now.
 * While a part of the page is full screen it leaves that; else it enters
 * the full screen the browser has (fullscreenWay) - or, the video's own
 * being on, leaves it. Nothing where the browser lacks what the step needs.
 */
export function fullscreenStep(
  page: FullscreenPage | null | undefined,
  video: FullscreenVideo | null | undefined,
  doc: FullscreenDocument,
): FullscreenStep {
  if (doc.fullscreenElement) return typeof doc.exitFullscreen === 'function' ? 'leave-page' : 'nothing';
  const way = fullscreenWay(page, video);
  if (way === 'page') return 'enter-page';
  if (way === 'none') return 'nothing';
  if (!video?.webkitDisplayingFullscreen) return 'enter-video';
  return typeof video.webkitExitFullscreen === 'function' ? 'leave-video' : 'nothing';
}

/**
 * The press: takes the step (fullscreenStep) and says which it was. It
 * never throws and leaves no refusal unhandled: a browser may refuse a full
 * screen - not asked for by a press, not allowed where the page is shown, a
 * video whose metadata is not in yet - by throwing or in its promise, and
 * the press is then one that did nothing.
 */
export function pressFullscreen(
  page: FullscreenPage | null | undefined,
  video: FullscreenVideo | null | undefined,
  doc: FullscreenDocument,
): FullscreenStep {
  const step = fullscreenStep(page, video, doc);
  try {
    if (step === 'enter-video') video?.webkitEnterFullscreen?.();
    else if (step === 'leave-video') video?.webkitExitFullscreen?.();
    else {
      const asked =
        step === 'enter-page' ? page?.requestFullscreen?.() : step === 'leave-page' ? doc.exitFullscreen?.() : undefined;
      if (asked && typeof asked.catch === 'function') asked.catch(() => undefined);
    }
  } catch {
    /* refused: the press did nothing */
  }
  return step;
}
