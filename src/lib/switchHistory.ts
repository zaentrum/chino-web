// The pipeline switches the Playback info dialog lists: when and why the way
// a title is served changed. Its first line is the way the title started,
// from the title's first answer of /play/info. The player asks /play/info
// more than once while a title plays: again at every renewal of the sign-in,
// every few minutes, and again for other caps. So a later answer adds a line
// only where it says the title is served another way than the answer before
// it; the same answer again adds nothing. Pure: switchHistory.test.ts runs it
// under node --test.

/** What an answer of /play/info says of how a title is served. */
export interface ServedInfo {
  mode: string;
  video_codec: string;
  container: string;
}

/** The way a title is served, as the dialog names it. */
export function servedLabel(j: ServedInfo): string {
  if (j.mode === 'transcode') return `Transcode (${j.video_codec.toUpperCase()} → H.264)`;
  if (j.mode === 'remux') return `Remux (${j.container} → MP4)`;
  if (j.mode === 'packaged') return `Packaged (${j.video_codec.toUpperCase()})`;
  return `Direct (${j.video_codec.toUpperCase()})`;
}

/** The way the last answer said a title is served: `title` null before a
 *  first answer. */
export interface Served {
  title: string | null;
  label: string | null;
}

export const NOT_SERVED: Served = { title: null, label: null };

/** A line of the switch history. */
export interface SwitchLine {
  label: string;
  reason: 'startup' | 'auto';
}

/**
 * The line an answer for `title`, saying the title is served as `label`,
 * adds: the way it starts on the title's first answer; the new way where a
 * later answer says another - an answer for other caps may; none for the
 * same way again, as a renewed sign-in asks for.
 */
export function answerLine(prev: Served, title: string, label: string): SwitchLine | null {
  if (prev.title !== title) return { label, reason: 'startup' };
  if (prev.label === label) return null;
  return { label: `→ ${label}`, reason: 'auto' };
}
