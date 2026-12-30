import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import {
  MENU_HEADER,
  MENU_HEADERS,
  SUBTITLES_LIST_AT_TOP,
  SUBTITLES_LIST_SCROLLED,
  SUBTITLES_OFF_ROW,
} from '../lib/playerMenus';
import type { SubtitleEntry, SubtitleMenu, SubtitleSource } from '../lib/subtitles';
import type { AudioRow } from '../lib/trackMenus';

// The player's audio and subtitle menus, as the player shows them and as the
// panel of the full controls has them (spec/chino/casting.md 14.7.4): their
// headers, their rows, their names and marks. Where each stands, and what a
// pick does, is the caller's.

/** One row of a menu of one choice - subtitles, audio, quality, speed: the
 *  picked one in the accent blue with a small filled square before it, the
 *  others with the square's place empty; no checkboxes (docs/chino,
 *  playback: the player's menus). The square is 8 px, with the design
 *  system's square corners, as the hero's markers are. A row is a name,
 *  in the body face; the menu's header is in the mono one (MENU_HEADER).
 *  A `busy` row turns in the square's place until its pick is answered. */
export function MenuChoice({ picked, onPick, busy, children }: { picked: boolean; onPick: () => void; busy?: boolean; children: ReactNode }) {
  return (
    <button
      role="menuitemradio"
      aria-checked={picked}
      aria-busy={busy || undefined}
      onClick={onPick}
      className={`flex w-full items-start gap-2 text-left px-4 py-2 font-sans hover:bg-white/10 ${picked ? 'text-chino-accent' : ''}`}
    >
      <span aria-hidden className="w-4 h-5 shrink-0 inline-flex items-center justify-center">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : picked ? <span className="w-2 h-2 bg-current" /> : null}
      </span>
      <span className="flex-1 leading-snug break-words">{children}</span>
    </button>
  );
}

export function AudioChoices({
  rows,
  picked,
  busy,
  onPick,
}: {
  rows: readonly AudioRow[];
  picked: (index: number) => boolean;
  busy?: (index: number) => boolean;
  onPick: (index: number) => void;
}) {
  return (
    <>
      <div className={`px-4 pt-2 pb-1 ${MENU_HEADER}`}>{MENU_HEADERS.audio}</div>
      {rows.map((t) => (
        <MenuChoice key={t.index} picked={picked(t.index)} busy={busy?.(t.index)} onPick={() => onPick(t.index)}>
          {t.label}
          <span className="ml-2 text-xs text-chino-muted">{t.detail}</span>
        </MenuChoice>
      ))}
    </>
  );
}

/**
 * The subtitles menu under its header: "off", the languages that matter here,
 * then "more languages" with the rest. One subtitle at a time: a pick
 * replaces the one on. "off" stays with the header, outside the list that
 * scrolls where it is long: "more languages" opened scrolls the rest into
 * view and "off" is still there, a press away. It is mounted as the menu
 * opens.
 */
export function SubtitleChoices<T extends SubtitleSource>({
  menu,
  on,
  busy,
  onPick,
  listClass,
}: {
  menu: SubtitleMenu<T>;
  /** The id of the listed subtitle that is marked; null for "off", undefined
   *  for no mark. */
  on: string | null | undefined;
  /** The id of the row whose pick waits for an answer, null for "off". */
  busy?: string | null;
  onPick: (entry: SubtitleEntry<T> | null) => void;
  listClass: string;
}) {
  // "more languages" opens closed, unless the subtitle on is among them; its
  // list at its top.
  const [moreLangsOpen, setMoreLangsOpen] = useState(() => menu.more.some((s) => s.id === on));
  // The list scrolled away from its top: a hairline under "off".
  const [subListScrolled, setSubListScrolled] = useState(false);
  // Opened by a click, the list scrolls to "more languages", so what it
  // opened shows below it - "off", pinned above the list, stays in view.
  const subListRef = useRef<HTMLDivElement | null>(null);
  const moreLangsRef = useRef<HTMLButtonElement | null>(null);
  const openMoreLangs = () => {
    const opening = !moreLangsOpen;
    setMoreLangsOpen(opening);
    if (!opening) return;
    window.requestAnimationFrame(() => {
      const list = subListRef.current;
      const more = moreLangsRef.current;
      if (list && more) list.scrollTop = more.offsetTop - list.offsetTop;
    });
  };
  const row = (s: SubtitleEntry<T>) => (
    <MenuChoice key={s.id} picked={s.id === on} busy={s.id === busy} onPick={() => onPick(s)}>
      {s.label}
    </MenuChoice>
  );
  return (
    <>
      <div className={`px-4 pt-2 pb-1 ${MENU_HEADER}`}>{MENU_HEADERS.subtitles}</div>
      <MenuChoice picked={on === null} busy={busy === null} onPick={() => onPick(null)}>
        {SUBTITLES_OFF_ROW}
      </MenuChoice>
      <div
        ref={subListRef}
        onScroll={(e) => setSubListScrolled(e.currentTarget.scrollTop > 0)}
        className={`${listClass} ${subListScrolled ? SUBTITLES_LIST_SCROLLED : SUBTITLES_LIST_AT_TOP}`}
      >
        {menu.top.map(row)}
        {menu.more.length > 0 && (
          <>
            <button
              ref={moreLangsRef}
              role="menuitem"
              onClick={openMoreLangs}
              aria-expanded={moreLangsOpen}
              className="flex w-full items-center gap-2 text-left px-4 py-2 hover:bg-white/10"
            >
              <span aria-hidden className="w-4 shrink-0" />
              <span className="flex-1">more languages</span>
              <ChevronDown
                aria-hidden
                className={`w-4 h-4 shrink-0 text-chino-muted transition-transform motion-reduce:transition-none ${moreLangsOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {moreLangsOpen && menu.more.map(row)}
          </>
        )}
      </div>
    </>
  );
}
