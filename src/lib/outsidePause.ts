// A pause nobody pressed in the player: a media key, a headset's button, the
// picture-in-picture window. Only the element tells of it, as it does of a
// stream that waits, of the browser's own pause as the page goes into the
// background, and of an end or a failure. This tells the person's apart.

/** As the element and the player have it when the pause is heard. */
export interface HeardPause {
  /** The viewer wants it to play: the player's controls haven't said pause. */
  wanted: boolean;
  /** The element still is paused: the player has not played it on since. */
  paused: boolean;
  /** Its source has loaded and is not being taken down. */
  sourceUp: boolean;
  /** The browser's own, as the page goes into the background. */
  browsers: boolean;
  ended: boolean;
  failed: boolean;
  /** The browser refused to start the title, and nothing has since. */
  startPending: boolean;
  /** Seconds buffered ahead of the playhead. */
  aheadSec: number;
}

/** With less than this ahead the stream has stopped, not the person. */
const ENOUGH_AHEAD_SEC = 0.5;

/** Whether this pause is the person's: their wish to play goes with it. */
export function isPersonsPause(p: HeardPause): boolean {
  return p.wanted && p.paused && p.sourceUp && !p.browsers && !p.ended && !p.failed && !p.startPending && p.aheadSec >= ENOUGH_AHEAD_SEC;
}
