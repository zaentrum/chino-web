// What this browser says it is when it opens a play session (spec/portal/
// people.md, A play session): the app's installation id - 16 random bytes in
// hex, made at the first use and kept in the browser's own storage, through a
// sign-out (section Account lock) -, a name, "Firefox on Linux", and a kind.
// Pure: device.test.ts runs it under node --test.

/** localStorage: one for each browser profile, no account's. */
export const INSTALLATION_ID_KEY = 'chino:installationId';

const ID = /^[0-9a-f]{32}$/;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Where the browser keeps nothing: the id lasts as long as the page. */
let unkept: string | null = null;

function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** This installation's id: the one kept in `store`, else a new one, kept. */
export function installationId(store: Store | null): string {
  try {
    const kept = store?.getItem(INSTALLATION_ID_KEY);
    if (kept && ID.test(kept)) return kept;
    if (store) {
      const made = unkept ?? newId();
      store.setItem(INSTALLATION_ID_KEY, made);
      return made;
    }
  } catch {
    /* storage off, or full */
  }
  return (unkept ??= newId());
}

export type DeviceKind = 'tv' | 'phone' | 'tablet' | 'computer';

/** `touchPoints` is navigator.maxTouchPoints: an iPad names itself a Mac. */
export function deviceKind(ua: string, touchPoints = 0): DeviceKind {
  if (/SMART-?TV|SmartTV|GoogleTV|AppleTV|HbbTV|Web0S|NetCast|Tizen|CrKey|BRAVIA|\bTV\b/i.test(ua)) return 'tv';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'tablet';
  if (/iPhone|iPod/.test(ua)) return 'phone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'phone' : 'tablet';
  return /Mobile/.test(ua) ? 'phone' : 'computer';
}

// In order: a browser built on another names that one too.
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\/|Chromium\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

function system(ua: string, touchPoints: number): string | null {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iPadOS';
  if (/iPhone|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macOS';
  if (/Tizen/.test(ua)) return 'Tizen';
  if (/Web0S|webOS/i.test(ua)) return 'webOS';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

/** "Firefox on Linux": the browser and the system, as far as they are told. */
export function deviceName(ua: string, touchPoints = 0): string {
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? 'Browser';
  const on = system(ua, touchPoints);
  return on ? `${browser} on ${on}` : browser;
}
