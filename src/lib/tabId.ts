// This tab, among this browser's: a new one for every page load. The play
// session marks the tab that opened one last with it (lib/playSession.ts
// PLAYING_TAB_KEY), and the tabs that share the devices' connection name each
// other by it (lib/deviceTabs.ts).
export const TAB = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
