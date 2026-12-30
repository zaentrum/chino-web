// Whether a title can begin here with its sound while nobody presses
// anything, as when another of the person's devices starts it here
// (spec/chino/casting.md 14.7.6): a new element plays half a second of
// silence, unmuted. A browser that refuses says NotAllowedError. In the
// engines this was tried in, it answers as a title would.
//
// What the answer means where it is no differs by engine. In some a click
// anywhere on the page lets every later element play: "… needs a click
// first." is then true, and `start` is offered. WebKit lets only the element
// the click was on play: a click elsewhere changes nothing, so `start` is
// offered there only where the silence plays by itself. No probe tells the
// two apart before there has been a click, so it goes by the engine's name,
// here and nowhere else.
//
// No React: maySound.test.ts runs it under node --test.

/** Half a second of silence, 8 kHz, one channel, as a data address. */
export function silentWav(): string {
  const samples = 4000;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, samples, true);
  // 8-bit samples are unsigned: silence is the middle.
  bytes.fill(128, 44);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/** Whether the engine wants the person's press on the element that plays. */
export function wantsPressOnElement(vendor: string = navigator.vendor): boolean {
  return vendor === 'Apple Computer, Inc.';
}

/** How long the answer is waited for; a browser that says nothing refuses
 *  nothing. */
export const PROBE_MS = 2_000;

type Probe = Pick<HTMLMediaElement, 'play' | 'pause' | 'removeAttribute' | 'load'> & { src: string };

/** Whether an element made now may play with sound. */
export async function maySound(make: () => Probe = () => document.createElement('video')): Promise<boolean> {
  try {
    const video = make();
    video.src = silentWav();
    const played = Promise.resolve(video.play()).then(
      () => true,
      (e: unknown) => (e as { name?: string } | null)?.name !== 'NotAllowedError',
    );
    const late = new Promise<boolean>((done) => setTimeout(() => done(true), PROBE_MS));
    const may = await Promise.race([played, late]);
    video.pause();
    video.removeAttribute('src');
    video.load();
    return may;
  } catch {
    return true;
  }
}

// Whether `start` is in this browser's `can`: null until the probe of an
// engine that needs one has answered, which counts as no.
let plays: boolean | null = null;

export function startOffered(perElement: boolean = wantsPressOnElement()): boolean {
  return !perElement || plays === true;
}

/** Asks once, where it decides `can`; whether `start` is offered now and was
 *  not before. */
export async function probeStart(perElement: boolean = wantsPressOnElement(), probe: () => Promise<boolean> = maySound): Promise<boolean> {
  if (!perElement || plays !== null) return false;
  plays = await probe();
  return plays;
}

/** For the tests: as at a page's start. */
export function forgetProbe(): void {
  plays = null;
}
