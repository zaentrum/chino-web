// The players' hls.js against a server that answers 503 session_unchecked, with
// the real library: only the network is a stand-in. hls.js takes a 503 for any
// server failure and, after a few, plays a lower level; this one is no failure
// (spec/portal/people.md, A play session).
import Hls, { type HlsConfig } from 'hls.js';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HLS_BASE_CONFIG, startOnFirstVariant } from './hlsConfig';

const MASTER = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080',
  'high.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360',
  'low.m3u8',
  '',
].join('\n');

const media = (name: string) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-MAP:URI="${name}-init.mp4"`,
    '#EXTINF:6,',
    `${name}-1.m4s`,
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');

/** Every address asked, with when. */
let asked: { name: string; at: number }[] = [];
/** Which addresses the server refuses as unchecked. */
let refused: (name: string) => boolean = () => false;

/** A response's bytes, in an ArrayBuffer of the page's own, as a browser's
 *  XMLHttpRequest answers. */
function bytesOf(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

/** What hls.js asks of an XMLHttpRequest. */
class Xhr {
  readyState = 0;
  status = 0;
  statusText = '';
  responseType = '';
  response: unknown = null;
  responseText = '';
  responseURL = '';
  timeout = 0;
  withCredentials = false;
  onreadystatechange: (() => void) | null = null;
  onprogress: (() => void) | null = null;
  private url = '';
  private headers: Record<string, string> = {};

  open(_method: string, url: string) {
    this.url = url;
    this.readyState = 1;
  }
  setRequestHeader() {}
  send() {
    const name = this.url.split('/').pop() as string;
    asked.push({ name, at: Date.now() });
    setTimeout(() => {
      if (this.readyState !== 1) return;
      const no = refused(name);
      const text = no ? '{"error":"session_unchecked"}' : name === 'master.m3u8' ? MASTER : media(name.replace('.m3u8', ''));
      this.status = no ? 503 : 200;
      this.headers = no ? { 'Retry-After': '2' } : {};
      this.responseURL = this.url;
      this.response = this.responseType === 'arraybuffer' ? bytesOf(text) : text;
      this.responseText = this.responseType === 'arraybuffer' ? '' : text;
      this.readyState = 4;
      this.onreadystatechange?.();
    }, 10);
  }
  abort() {
    this.readyState = 0;
  }
  getAllResponseHeaders() {
    return 'content-type: application/vnd.apple.mpegurl\r\n';
  }
  getResponseHeader(name: string) {
    return this.headers[name] ?? null;
  }
  addEventListener() {}
}

let playing: Hls | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  vi.stubGlobal('XMLHttpRequest', Xhr);
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
});

afterEach(() => {
  playing?.destroy();
  playing = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** An hls.js set up as the player's is (components/PlayerPage.tsx), loading
 *  its first fragment with no media to play it, for `ms`. */
async function play(config: Partial<HlsConfig>, ms: number) {
  const fatal: string[] = [];
  const hls = new Hls({
    ...config,
    manifestLoadingRetryDelay: 1000,
    manifestLoadingMaxRetry: 4,
    fragLoadingRetryDelay: 1000,
    fragLoadingMaxRetry: 6,
    startFragPrefetch: true,
    enableWorker: false,
    testBandwidth: false,
  });
  playing = hls;
  startOnFirstVariant(hls);
  hls.on(Hls.Events.ERROR, (_, data) => {
    if (data.fatal) fatal.push(data.details);
  });
  hls.loadSource('http://app.test/v/master.m3u8');
  await vi.advanceTimersByTimeAsync(ms);
  return { hls, fatal };
}

const fragments = () => asked.filter((a) => /\.(m4s|mp4)$/.test(a.name));

test('the library as it ships plays a lower level after a few such answers', async () => {
  refused = (name) => /\.(m4s|mp4)$/.test(name);
  const { errorController: _, ...shipped } = HLS_BASE_CONFIG;
  await play(shipped, 90_000);
  expect(fragments().some((a) => a.name.startsWith('low'))).toBe(true);
});

test('a fragment refused as unchecked is asked again after its Retry-After, on the same level, for as long as it takes', async () => {
  refused = (name) => /\.(m4s|mp4)$/.test(name);
  const { fatal } = await play(HLS_BASE_CONFIG, 90_000);
  const names = fragments().map((a) => a.name);
  expect(names.length).toBeGreaterThan(20);
  expect(names.filter((n) => !n.startsWith('high'))).toEqual([]);
  const gaps = fragments().slice(1).map((a, i) => a.at - fragments()[i].at);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2_000);
  expect(fatal).toEqual([]);
});

test('a playlist refused as unchecked is asked again, and no other level is', async () => {
  refused = (name) => name === 'high.m3u8';
  const { fatal } = await play(HLS_BASE_CONFIG, 90_000);
  expect(asked.filter((a) => a.name === 'high.m3u8').length).toBeGreaterThan(20);
  expect(asked.filter((a) => a.name.startsWith('low'))).toEqual([]);
  expect(fatal).toEqual([]);
});
