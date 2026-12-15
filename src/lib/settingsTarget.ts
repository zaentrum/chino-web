// A screen that opens settings at one of its groups (docs/chino, home 4.C26:
// manage home opens settings at the group home): it names the group here, and
// settings, once drawn, take it and bring the group into view.

let wanted: string | null = null;

/** Settings are to open at the group `id`. */
export function openSettingsAt(id: string): void {
  wanted = id;
}

/** The group settings were asked to open at, once. */
export function takeSettingsTarget(): string | null {
  const id = wanted;
  wanted = null;
  return id;
}
