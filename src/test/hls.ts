// hls.js of the player tests with a DOM: no media, only what the players ask
// of it. A test says
//   vi.mock('hls.js', async () => ({ default: (await import('../test/hls')).FakeHls }));
// and then plays the events hls.js would send.

import { vi } from 'vitest';

/** What jsdom's video element lacks and the players use. */
export function mediaStandIns(): void {
  const proto = window.HTMLMediaElement.prototype;
  vi.spyOn(proto, 'load').mockImplementation(() => {});
  vi.spyOn(proto, 'play').mockImplementation(async () => {});
  vi.spyOn(proto, 'pause').mockImplementation(() => {});
  Object.defineProperty(proto, 'textTracks', {
    configurable: true,
    get: () => Object.assign(new EventTarget(), { length: 0 }),
  });
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // A browser that decodes what it is asked about and calls back for its
  // first frame. A player is started only when a test fires the video's
  // events; until then its startup deadline runs.
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
  Object.defineProperty(window.HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
    configurable: true,
    value: (shown: (now: number) => void) => window.setTimeout(() => shown(performance.now()), 0),
  });
  Object.defineProperty(window.HTMLVideoElement.prototype, 'cancelVideoFrameCallback', {
    configurable: true,
    value: (id: number) => window.clearTimeout(id),
  });
  vi.stubGlobal('matchMedia',(query: string) => Object.assign(new EventTarget(), { matches: false, media: query }));
  vi.stubGlobal('ResizeObserver', Observer);
  Observer.all = [];
  vi.stubGlobal('IntersectionObserver', Observer);
}

class Observer {
  static all: Observer[] = [];
  private readonly heard: (entries: unknown[]) => void;

  constructor(heard: (entries: unknown[]) => void) {
    this.heard = heard;
    Observer.all.push(this);
  }

  /** `target` is the one on screen. */
  static show(target: Element): void {
    Observer.all.forEach((o) => o.heard([{ target, intersectionRatio: 1, isIntersecting: true }]));
  }

  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Scrolls the pager, or whatever watches what is on screen, to `target`. */
export const show = (target: Element) => Observer.show(target);

const names = () => new Proxy({} as Record<string, string>, { get: (_, key) => String(key) });

export class FakeHls {
  static instances: FakeHls[] = [];
  static isSupported = () => true;
  static DefaultConfig = { errorController: class {} };
  static Events = names();
  static ErrorTypes = names();

  /** The instance the player has now. */
  static get last(): FakeHls {
    return FakeHls.instances[FakeHls.instances.length - 1];
  }

  config: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void };
  source = '';
  loads = 0;
  starts = 0;
  destroyed = false;
  levels: unknown[] = [];
  allAudioTracks: unknown[] = [];
  audioTracks: unknown[] = [];
  audioTrack = 0;
  /** What the player asked for last as its audio. */
  audioOption: unknown = null;
  setAudioOption(option: unknown): void {
    this.audioOption = option;
  }
  loadLevel = 0;
  startLevel = -1;
  loadingEnabled = true;
  capLevelToPlayerSize = false;
  bandwidthEstimate = 0;
  private readonly heard = new Map<string, ((event: string, data: unknown) => void)[]>();

  constructor(config: FakeHls['config']) {
    this.config = config;
    FakeHls.instances.push(this);
  }

  on(event: string, listener: (event: string, data: unknown) => void): void {
    this.heard.set(event, [...(this.heard.get(event) ?? []), listener]);
  }

  off(event: string, listener: (event: string, data: unknown) => void): void {
    this.heard.set(event, (this.heard.get(event) ?? []).filter((l) => l !== listener));
  }

  emit(event: string, data: unknown = {}): void {
    (this.heard.get(event) ?? []).forEach((l) => l(event, data));
  }

  /** An error of a request the server answered `status`, with `body`; of the
   *  fragment at `fragment`, where a test names one. */
  refuse(status: number, body: unknown, o: { fatal?: boolean; details?: string; fragment?: string } = {}): void {
    this.emit('ERROR', {
      type: 'NETWORK_ERROR',
      details: o.details ?? 'fragLoadError',
      fatal: o.fatal ?? true,
      ...(o.fragment ? { frag: { sn: 1, url: o.fragment } } : {}),
      response: { code: status },
      networkDetails: { response: JSON.stringify(body), getResponseHeader: () => '1' },
    });
  }

  attachMedia(): void {
    queueMicrotask(() => this.emit('MEDIA_ATTACHED'));
  }

  loadSource(url: string): void {
    this.source = url;
    this.loads += 1;
  }

  startLoad(): void {
    this.starts += 1;
  }

  stopLoad(): void {}
  recoverMediaError(): void {}

  destroy(): void {
    this.destroyed = true;
  }
}
