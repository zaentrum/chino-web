// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INSTALLATION_ID_KEY, deviceKind, deviceName, installationId } from './device.ts';

const UA = {
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
  chromeTablet: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  tv: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0 TV Safari/537.36',
};

function memory() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

test('the installation id: 16 random bytes in hex, one for each browser, kept', () => {
  const store = memory();
  const id = installationId(store);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(installationId(store), id);
  assert.equal(store.map.get(INSTALLATION_ID_KEY), id);
  const other = memory();
  other.setItem(INSTALLATION_ID_KEY, 'f'.repeat(32));
  assert.equal(installationId(other), 'f'.repeat(32));
  other.setItem(INSTALLATION_ID_KEY, 'not an id');
  assert.match(installationId(other), /^[0-9a-f]{32}$/);
});

test('a browser that keeps nothing has one id for as long as the page', () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  const id = installationId(full);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(installationId(full), id);
  assert.equal(installationId(null), id);
});

test('the device by name and kind', () => {
  for (const [ua, name, kind, touch] of [
    [UA.firefoxLinux, 'Firefox on Linux', 'computer', 0],
    [UA.edgeWindows, 'Edge on Windows', 'computer', 0],
    [UA.chromeAndroid, 'Chrome on Android', 'phone', 5],
    [UA.chromeTablet, 'Chrome on Android', 'tablet', 5],
    [UA.iphone, 'Safari on iOS', 'phone', 5],
    [UA.mac, 'Safari on macOS', 'computer', 0],
    [UA.mac, 'Safari on iPadOS', 'tablet', 5],
    [UA.tv, 'Chrome on Tizen', 'tv', 0],
    ['something else', 'Browser', 'computer', 0],
  ] as const) {
    assert.equal(deviceName(ua, touch), name, ua);
    assert.equal(deviceKind(ua, touch), kind, ua);
  }
});
