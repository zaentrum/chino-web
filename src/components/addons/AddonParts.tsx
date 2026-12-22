import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FadeImage } from '../FadeImage';
import { ROW_CARD_WIDTH, ROW_HEADING } from '../MediaRow';
import { PAGE_HEADING } from '../../lib/chromeWords';
import { LOADING_NAME } from '../../lib/playerStatus';
import { TRY_AGAIN } from '../../lib/loadFailure';
import { MENUS, menuMove } from '../../lib/actionMenu';
import { OWN_PLACES, cardFace, cardPlaces, type CardPlaces } from '../../lib/addonCards';
import { actionId } from '../../lib/contributionActions';
import {
  COULDNT_LOAD_PAGE,
  NOTHING_HERE_YET,
  agoText,
  type Badge,
  type Card,
  type ContentAction,
  type ContentOpen,
  type State,
  type Status,
  type Tone,
} from '../../lib/contributionContent';
import { drawsSomething, factSpoken, progressFacts, progressLook, spokenValue, valueLine, type Ago, type Progress, type ProgressState } from '../../lib/contributionProgress';

// The parts an addon's templates are drawn with (docs/chino, addons in the
// apps, 19.5 and 19.6): the heading that names the addon, chino's own card
// and row, the design system's badge, status, action menu and empty states.
// Every text an addon wrote is shown as it wrote it, as text.

/** Where a card or a row leads, for the slot to say. */
export type OnOpen = (open: ContentOpen) => void;

/** Whether what an action was pressed on - a row, a page for one thing -
 *  offers it now, by its key and values: asked for as long as its question
 *  shows (19.7). No longer once that row or page isn't drawn. */
export type Offered = (action: ContentAction) => boolean;

/** Offered, for a row or a page whose actions are `actions` as they are drawn. */
export function useOffered(actions: readonly ContentAction[]): Offered {
  const drawn = useRef(actions);
  useLayoutEffect(() => {
    drawn.current = actions;
    return () => {
      drawn.current = [];
    };
  });
  return useCallback((action) => drawn.current.some((a) => actionId(a) === actionId(action)), []);
}

/** An action pressed, for the slot to run (19.7), with the button that sent
 *  it: a browser that doesn't focus a button on a click (Safari) still says
 *  which, for the question and the focus to go back to. */
export type OnAction = (action: ContentAction, from: HTMLElement | null, offered: Offered) => void;

/** Whether an action is sent now: its button rests (19.7). */
export type Busy = (action: ContentAction) => boolean;

/**
 * The heading an addon's content stands under: the addon's name, quieter,
 * a dot, then the contribution's title - a page's at the page heading's
 * size, a group's or a section's at a row's.
 */
export function AddonHeading({
  addonTitle,
  title,
  page = false,
  level = 2,
  id,
}: {
  addonTitle: string;
  title: string;
  page?: boolean;
  level?: 1 | 2 | 3;
  id?: string;
}) {
  const H = (`h${level}` as 'h1' | 'h2' | 'h3');
  return (
    <H id={id} className={`${page ? PAGE_HEADING : `${ROW_HEADING} mb-4`} font-mono break-words`}>
      <span className="text-chino-muted font-medium">{addonTitle}</span>
      <span className="text-chino-muted font-medium"> · </span>
      <span>{title}</span>
    </H>
  );
}

/** A badge, in the design system's tones: square, in the mono face. */
const BADGE_TONE: Readonly<Record<Tone, string>> = {
  neutral: 'border-chino-border-2 bg-chino-surface-2 text-chino-muted',
  blue: 'border-[#3F6697] bg-[#162333] text-chino-accent',
  green: 'border-[#2C6342] bg-[#11221C] text-chino-green',
  amber: 'border-[#846B3B] bg-[#28241A] text-chino-amber',
};

export function AddonBadge({ badge, id }: { badge: Badge; id?: string }) {
  return (
    <span
      id={id}
      className={`inline-flex items-center h-5 max-w-full px-2 border font-mono text-[0.6875rem] leading-none tracking-[0.02em] whitespace-nowrap ${BADGE_TONE[badge.tone]}`}
    >
      <span className="truncate">{badge.text}</span>
    </span>
  );
}

/** A status, the design system's chip: its state's colours and glyph, and
 *  for a warning or an error the state said to a screen reader. */
const STATUS_LOOK: Readonly<Record<State, string>> = {
  neutral: 'border-[#2A3142] bg-[#161B26] text-[#AEB8C2]',
  information: 'border-[#3F6697] bg-[#15202E] text-[#58A6FF]',
  success: 'border-[#2C6342] bg-[#101F1B] text-[#2EA043]',
  warning: 'border-[#846B3B] bg-[#24211A] text-[#F2B233]',
  error: 'border-[#873F45] bg-[#25171C] text-[#F85149]',
};

function StateGlyph({ state }: { state: State }) {
  const common = {
    viewBox: '0 0 12 12',
    width: 12,
    height: 12,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'square' as const,
    'aria-hidden': true,
    focusable: false,
  };
  switch (state) {
    case 'success':
      return <svg {...common}><path d="M2 6.5 L4.75 9.25 L10 3" /></svg>;
    case 'information':
      return <svg {...common}><path d="M6 5.5 V10" /><path d="M6 2.25 V2.75" strokeWidth={1.75} /></svg>;
    case 'warning':
      return (
        <svg {...common} strokeWidth={1.25}>
          <path d="M6 1.5 L11 10.5 H1 Z" />
          <path d="M6 5 V7" />
          <path d="M6 8.75 V9" />
        </svg>
      );
    case 'error':
      return <svg {...common}><path d="M2.75 2.75 L9.25 9.25 M9.25 2.75 L2.75 9.25" /></svg>;
    default:
      return <svg {...common}><path d="M3 6 H9" /></svg>;
  }
}

export function AddonStatus({ status }: { status: Status }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-5 max-w-full px-2 border font-mono text-[0.6875rem] leading-none tracking-[0.02em] whitespace-nowrap ${STATUS_LOOK[status.state]}`}
    >
      <span className="shrink-0 inline-flex">
        <StateGlyph state={status.state} />
      </span>
      {status.state === 'warning' || status.state === 'error' ? <span className="sr-only">{status.state}: </span> : null}
      <span className="truncate">{status.text}</span>
    </span>
  );
}

/** The bar's colour by its state, the design system's: on its way
 *  state-information (#58A6FF), waiting state-neutral (#AEB8C2), failed
 *  state-error (#F85149); its track border-2 (#2A3142). */
const PROGRESS_TONE: Readonly<Record<ProgressState, string>> = {
  active: 'bg-[#58A6FF]',
  waiting: 'bg-[#AEB8C2]',
  failed: 'bg-[#F85149]',
};

/**
 * A progress (19.C21, figures 19.19 to 19.22, 19.30 and 19.31): the design
 * system's progress bar - a track 0.25rem high and square, the part done at
 * the share in its state's colour - and under it, 0.5rem apart, the value
 * line the app writes, in the mono face at 0.75rem. Where the share isn't
 * known there is no bar: the small loader before the value line while it is
 * on its way, the value line alone while it waits or failed. What is drawn
 * here says nothing to a screen reader: the control does (ProgressControl),
 * named by the row's or the page's title.
 */
export function AddonProgress({
  progress,
  locale,
  className = '',
  now = Date.now(),
}: {
  progress: Progress;
  locale: string | undefined;
  className?: string;
  /** What the last report's time since is counted from. */
  now?: number;
}) {
  if (!drawsSomething(progress, locale)) return null;
  const look = progressLook(progress);
  const line = valueLine(progress, locale);
  const facts = progressFacts(progress, locale, agoOf(now, locale));
  return (
    <span aria-hidden className={`flex flex-col gap-2 min-w-0 ${className}`} data-progress={progress.state}>
      {look.bar ? (
        <span className="relative block h-1 bg-chino-border-2 overflow-hidden">
          <span
            className={`absolute inset-y-0 start-0 ${PROGRESS_TONE[look.state]} transition-[width] duration-200 ease-out motion-reduce:transition-none`}
            style={{ width: `${look.share}%` }}
          />
        </span>
      ) : null}
      {line || (!look.bar && look.loader) ? (
        <span className="flex items-start gap-1.5 min-w-0">
          {!look.bar && look.loader ? (
            <span className="shrink-0 inline-flex mt-[0.0625rem] text-chino-accent">
              <Snake size="0.75rem" />
            </span>
          ) : null}
          <span className="min-w-0 font-mono text-xs leading-[1.4] text-chino-fg break-words">{line}</span>
        </span>
      ) : null}
      {facts.length > 0 ? (
        <span className="flex flex-wrap gap-x-4 gap-y-1 min-w-0 font-mono text-xs leading-[1.4]">
          {facts.map((f) => (
            <AddonFact key={f.label} label={f.label} value={f.value} time={f.time} />
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** A fact of a row or a progress: its label, quieter, then its value. In a
 *  progress it stands in what a screen reader doesn't read (the control says
 *  it); with `id` it is read, as a name and a value: "more: 3". */
export function AddonFact({ label, value, time, id }: { label: string; value: string; time?: string; id?: string }) {
  const shown = (
    <span aria-hidden={id ? true : undefined} className="inline-flex items-baseline gap-1.5 min-w-0 max-w-full">
      <span className="text-chino-dim whitespace-nowrap">{label}</span>
      {time ? (
        <time dateTime={time} className="text-chino-fg whitespace-nowrap">
          {value}
        </time>
      ) : (
        <span className="text-chino-fg break-words min-w-0">{value}</span>
      )}
    </span>
  );
  if (!id) return shown;
  // Read as one text, "more: 3", not as the flex items it is drawn in.
  return (
    <span id={id} className="inline-flex min-w-0 max-w-full">
      {shown}
      <span className="sr-only">{factSpoken({ label, value })}</span>
    </span>
  );
}

/** The time since a report, as the app writes a time since (agoText). */
const agoOf = (now: number, locale: string | undefined): Ago => (time) => agoText(time, now, locale);

/**
 * The progress as the platform's own control, for a screen reader alone:
 * the browser's progress element, named by `labelledBy` - the row's or the
 * page's title - with its value in words, "62%, 1.4 of 2.2 GB". Without a
 * share it has no value, as a progress whose end isn't known.
 */
export function ProgressControl({
  progress,
  labelledBy,
  locale,
  now = Date.now(),
}: {
  progress: Progress;
  labelledBy: string;
  locale: string | undefined;
  now?: number;
}) {
  const text = spokenValue(progress, locale, agoOf(now, locale));
  return progress.share !== null ? (
    <progress className="sr-only" max={100} value={progress.share} aria-labelledby={labelledBy} aria-valuetext={text} />
  ) : (
    <progress className="sr-only" aria-labelledby={labelledBy} aria-valuetext={text} />
  );
}

/** A picture, two wide and three high: the sealed address, else the
 *  stand-in for a title without artwork (FadeImage). It says nothing to a
 *  screen reader: the title beside it names the thing. */
export function AddonPicture({ src, title, className = '' }: { src: string; title: string; className?: string }) {
  return (
    <FadeImage
      src={src || undefined}
      alt=""
      fallbackTitle={title}
      fallbackAs="span"
      className={`w-full h-full object-cover ${className}`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
}

/**
 * A card: chino's own, at the size of the library's posters - the picture,
 * the title on one line and the line under it, in the faces a library card
 * has - with the badge on a line of its own. No status marks and no menu.
 * Named by its title; one that opens something is a button.
 */
export function AddonCard({ card, onOpen, places = OWN_PLACES }: { card: Card; onOpen?: OnOpen; places?: CardPlaces }) {
  const id = useId();
  // Every card of a content is one size (19.C20): the line's place always,
  // a badge's where one of them has a badge.
  const face = cardFace(card, places);
  const described = [card.line ? `${id}-line` : '', card.badge ? `${id}-badge` : ''].filter(Boolean).join(' ') || undefined;
  const inner = (
    <>
      <span className="block aspect-[2/3] relative overflow-hidden">
        <AddonPicture src={card.picture} title={card.title} />
      </span>
      <span className="block p-3">
        <span className="block font-mono text-chino-text font-medium truncate">{card.title}</span>
        {face.line ? (
          <span id={`${id}-line`} className="block mt-1 text-sm text-chino-muted truncate">
            {face.line}
          </span>
        ) : (
          <span aria-hidden className="block mt-1 text-sm">
            {'\u00a0'}
          </span>
        )}
        {face.badge === 'none' ? null : (
          <span aria-hidden={card.badge ? undefined : true} className="flex mt-2 h-5 max-w-full">
            {card.badge ? <AddonBadge badge={card.badge} id={`${id}-badge`} /> : null}
          </span>
        )}
      </span>
    </>
  );
  const look = 'block w-full text-left bg-chino-surface';
  const open = card.open;
  if (!open || !onOpen) {
    return (
      <div className={look} aria-label={card.title} aria-describedby={described} role="group">
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(open)}
      aria-label={card.title}
      aria-describedby={described}
      className={`${look} cursor-pointer transition-transform hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan`}
    >
      {inner}
    </button>
  );
}

/**
 * One line of cards, scrolling sideways, as chino's own row holds them: up
 * to 20, at the width of the library's posters, with the row's arrows where
 * there is more to one side. A vertical wheel over it scrolls the page, as
 * on chino's rows (MediaRow). `cardWidth`, in pixels, is the width of the
 * library's posters where the place lays them out otherwise than a row, as
 * search's results do.
 */
export function AddonCardLine({
  items,
  onOpen,
  label,
  cardWidth,
  places,
}: {
  items: readonly Card[];
  onOpen?: OnOpen;
  label?: string;
  cardWidth?: number;
  /** What every card of the content keeps a place for; the line's own
   *  cards' where it is left out. */
  places?: CardPlaces;
}) {
  const kept = places ?? cardPlaces([items]);
  const ref = useRef<HTMLUListElement>(null);
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const edges = () => {
      setLeft(el.scrollLeft > 4);
      setRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    edges();
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      let p: HTMLElement | null = el.parentElement;
      while (p) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) {
          e.preventDefault();
          p.scrollBy({ top: e.deltaY });
          return;
        }
        p = p.parentElement;
      }
      const root = document.scrollingElement as HTMLElement | null;
      if (root && root.scrollHeight > root.clientHeight) {
        e.preventDefault();
        root.scrollBy({ top: e.deltaY });
      }
    };
    el.addEventListener('scroll', edges, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', edges);
    return () => {
      el.removeEventListener('scroll', edges);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', edges);
    };
  }, [items]);

  const step = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    const card = el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth + 16 : 200;
    el.scrollBy({ left: dir * Math.max(card, el.clientWidth - card), behavior: 'smooth' });
  };

  const arrow = 'absolute top-1/2 -translate-y-1/2 z-20 p-2 bg-black/70 hover:bg-black/90 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100';
  return (
    <div className="relative group">
      {left ? (
        <button type="button" aria-label="Scroll left" onClick={() => step(-1)} className={`${arrow} left-2`}>
          <ChevronLeft className="w-5 h-5" aria-hidden />
        </button>
      ) : null}
      {right ? (
        <button type="button" aria-label="Scroll right" onClick={() => step(1)} className={`${arrow} right-2`}>
          <ChevronRight className="w-5 h-5" aria-hidden />
        </button>
      ) : null}
      <ul
        ref={ref}
        aria-label={label}
        className="flex gap-4 py-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [overscroll-behavior-x:contain]"
      >
        {items.map((card, i) => (
          <li key={i} className={ROW_CARD_WIDTH} style={cardWidth ? { width: `${cardWidth}px` } : undefined}>
            <AddonCard card={card} onOpen={onOpen} places={kept} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The design system's action menu's trigger: three squares. */
function Ellipsis() {
  return (
    <svg viewBox="0 0 16 16" width={16} height={16} fill="currentColor" aria-hidden focusable={false}>
      <rect x="2" y="7" width="2.5" height="2.5" />
      <rect x="6.75" y="7" width="2.5" height="2.5" />
      <rect x="11.5" y="7" width="2.5" height="2.5" />
    </svg>
  );
}

/**
 * A row's menu, the design system's action menu: "actions for" and the
 * row's title, with a touch area of 48 px; each action one item, one that
 * the addon marks as a danger in the design system's danger colour. One is
 * open at a time. It takes its keys itself (lib/actionMenu.ts): the arrows,
 * Home and End move among its items, Escape closes it back to its trigger,
 * and Tab, or the focus going anywhere else, closes it; its items are one
 * stop of Tab. It shows, and a press sends, the actions there were when it
 * was opened, whatever a read brings meanwhile; one that asks first is sent
 * only while `offered` still says so (19.7).
 */
export function AddonActionMenu({
  title,
  actions,
  onAction,
  offered,
  busy = false,
  closes = 0,
}: {
  title: string;
  actions: readonly ContentAction[];
  onAction?: OnAction;
  offered: Offered;
  /** An open menu closes when this changes (followRows). */
  closes?: number;
  /** One of the row's actions is sent: the menu's button rests, as the
   *  design system's busy button does, until it came to something. */
  busy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(actions);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    MENUS.opened(close);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      MENUS.closed(close);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);

  const closed = useRef(closes);
  useLayoutEffect(() => {
    if (closed.current === closes) return;
    closed.current = closes;
    if (!open) return;
    if (box.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }, [closes, open]);

  // The item that has the stop of Tab has the focus while the menu is open.
  useEffect(() => {
    if (open) items.current[at]?.focus();
  }, [open, at]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = menuMove(e.key, at, shown.length);
    if (!move) return;
    if ('focus' in move) {
      e.preventDefault();
      setAt(move.focus);
      return;
    }
    // Closed from the trigger: Escape stays there, Tab goes on from it to
    // what follows the row's menu, whichever browser.
    if (move.close === 'back') e.preventDefault();
    trigger.current?.focus();
    setOpen(false);
  };

  return (
    <div
      ref={box}
      className="relative shrink-0"
      onBlur={(e) => {
        // The focus went elsewhere on the page: a click there, or Tab.
        const to = e.relatedTarget as Node | null;
        if (open && to && !box.current?.contains(to)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={`actions for ${title}`}
        aria-haspopup="menu"
        aria-expanded={open && !busy}
        aria-controls={open && !busy ? menuId : undefined}
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => {
          setAt(0);
          setShown(actions);
          setOpen((v) => !v);
        }}
        className="w-12 h-12 flex items-center justify-center text-chino-muted hover:text-chino-fg hover:bg-chino-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan disabled:opacity-[0.45] disabled:hover:bg-transparent disabled:hover:text-chino-muted aria-busy:cursor-progress"
      >
        {busy ? <Snake /> : <Ellipsis />}
      </button>
      {open && !busy ? (
        <div
          id={menuId}
          role="menu"
          aria-label={`actions for ${title}`}
          onKeyDown={onKeyDown}
          className="absolute right-0 top-full z-50 min-w-[10rem] py-1 border border-chino-border-2 bg-chino-surface shadow-[0_8px_24px_#00000073]"
        >
          {shown.map((a, i) => (
            <button
              key={a.key}
              ref={(el) => {
                items.current[i] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={i === at ? 0 : -1}
              onFocus={() => setAt(i)}
              onClick={() => {
                // Back on its button, as the design system's menu does: what
                // the action asks first, and what it came to, return there.
                setOpen(false);
                trigger.current?.focus();
                onAction?.(a, trigger.current, offered);
              }}
              className={`w-full flex items-center min-h-12 md:min-h-8 px-3 py-1 font-mono text-[0.8125rem] text-left whitespace-nowrap hover:bg-chino-surface-2 focus-visible:bg-chino-surface-2 chino-focus-inset ${
                a.danger ? 'text-chino-amber' : 'text-chino-text hover:text-chino-fg focus:text-chino-fg'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The design system's buttons, as an action and its question draw them:
 *  the danger button, the emphasized one, the default one and the quiet one;
 *  at rest none answers the pointer. */
export const BUTTON_LOOK = {
  danger: 'border-chino-amber text-chino-amber bg-transparent enabled:hover:bg-chino-amber enabled:hover:text-chino-bg',
  primary: 'border-transparent bg-chino-accent text-chino-bg enabled:hover:brightness-110',
  default: 'border-chino-border-2 bg-chino-surface text-chino-fg enabled:hover:bg-chino-surface-2 enabled:hover:border-chino-accent',
  quiet: 'border-transparent bg-transparent text-chino-text enabled:hover:bg-chino-surface-2 enabled:hover:text-chino-fg',
} as const;

/** A button of an action's: at the title page's height, in the mono face. */
export const BUTTON_SHAPE =
  'relative h-12 px-6 inline-flex items-center justify-center border font-mono font-semibold text-sm whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan disabled:opacity-[0.45] aria-busy:cursor-progress';

/**
 * An action as a button on a page for one thing: the design system's
 * emphasized button for the first, its danger button for one the addon
 * marks so, its default button for the others; at the title page's height,
 * across the page's width on a phone. While it is sent it rests, as the
 * design system's busy button: the spinner at its start, its width as it
 * was, and a press sends nothing (19.7).
 */
export function AddonActionButton({
  action,
  first,
  onAction,
  offered,
  busy = false,
}: {
  action: ContentAction;
  first: boolean;
  onAction?: OnAction;
  offered: Offered;
  busy?: boolean;
}) {
  const look = action.danger ? BUTTON_LOOK.danger : first ? BUTTON_LOOK.primary : BUTTON_LOOK.default;
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={(e) => onAction?.(action, e.currentTarget, offered)}
      className={`${BUTTON_SHAPE} w-full md:w-auto ${look}`}
    >
      {busy ? (
        <span className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex">
          <Snake />
        </span>
      ) : null}
      {action.label}
    </button>
  );
}

/** The design system's spinner: a still square frame, three quarters of it
 *  lit, the gap running round it once in four seconds; standing still where
 *  the person asks for less motion (index.css). 14 px at the usual text
 *  size, in the colour of the text around it. */
export function Snake({ size: shown = '0.875rem' }: { size?: string } = {}) {
  const size = 14;
  const stroke = 2;
  const side = size - stroke;
  const o = stroke / 2;
  const perimeter = 4 * side;
  const d = `M${o + side / 2} ${o}H${o + side}V${o + side}H${o}V${o}Z`;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={shown}
      height={shown}
      fill="none"
      aria-hidden
      focusable={false}
      style={{ '--chino-snake-travel': `${-perimeter}px` } as CSSProperties}
    >
      <path d={d} strokeWidth={stroke} stroke="currentColor" strokeOpacity={0.2} />
      <path
        className="chino-snake"
        d={d}
        strokeWidth={stroke}
        stroke="currentColor"
        strokeLinejoin="miter"
        style={{ strokeDasharray: `${perimeter * 0.75}px ${perimeter * 0.25}px` }}
      />
    </svg>
  );
}

// ─── the states of a page (19.12) ────────────────────────────────────────────

/** The design system's empty-state illustrations, of the nothing-yet kind
 *  and of the error kind. */
export function Illustration({ kind, small = false }: { kind: 'empty' | 'error'; small?: boolean }) {
  const frame = '#646C7A';
  const soft = '#2A3142';
  const accent = kind === 'error' ? '#F85149' : '#58A6FF';
  return (
    <svg viewBox="0 0 160 120" fill="none" strokeWidth={1.5} strokeLinecap="square" aria-hidden focusable={false} className={`${small ? 'w-24 mb-2' : 'w-40 mb-4'} h-auto`}>
      <rect x="24.75" y="18.75" width="110.5" height="82.5" stroke={frame} />
      <path d="M24.75 30.75 H135.25" stroke={frame} />
      <path d="M31 24.75 H35 M39 24.75 H43 M47 24.75 H51" stroke={soft} />
      {kind === 'error' ? (
        <>
          <path d="M36 66 H64 M96 66 H124" stroke={frame} />
          <rect x="64.75" y="60.75" width="10.5" height="10.5" stroke={accent} />
          <rect x="84.75" y="60.75" width="10.5" height="10.5" stroke={accent} />
          <path d="M77 50 L80 56 M83 50 L80 56" stroke={soft} />
        </>
      ) : (
        <>
          <path d="M42 52 L52 60 L42 68" stroke={accent} />
          <path d="M58 68.25 H72" stroke={soft} />
        </>
      )}
    </svg>
  );
}

function StateBlock({
  kind,
  title,
  small = false,
  level = 2,
  children,
}: {
  kind: 'empty' | 'error';
  title: string;
  small?: boolean;
  level?: 2 | 3;
  children?: ReactNode;
}) {
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <div className={`${small ? 'py-6' : 'py-16'} px-4 flex flex-col items-center text-center`}>
      <Illustration kind={kind} small={small} />
      <Heading className={`font-mono font-semibold text-chino-fg ${small ? 'text-base' : 'text-xl'}`}>{title}</Heading>
      {children}
    </div>
  );
}

/** The design system's empty state of the nothing-yet kind with its
 *  sentence: at its usual size, or at its small size in place of a row's
 *  cards (docs/chino, watchlist 8.10). */
export function NothingYetWith({
  title,
  sentence,
  small = false,
  action,
}: {
  title: string;
  sentence: string;
  small?: boolean;
  /** A button under the sentence, which has the focus as the state shows. */
  action?: { label: string; onPress: () => void };
}) {
  return (
    <StateBlock kind="empty" title={title} small={small} level={small ? 3 : 2}>
      <p className="mt-2 max-w-[46ch] text-sm text-chino-muted">{sentence}</p>
      {action ? (
        <button
          type="button"
          onClick={action.onPress}
          className="mt-5 h-12 px-6 inline-flex items-center justify-center border border-chino-border-2 bg-chino-surface text-chino-fg font-mono font-semibold text-sm hover:bg-chino-surface-2 hover:border-chino-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan"
        >
          {action.label}
        </button>
      ) : null}
    </StateBlock>
  );
}

/** The design system's empty state of the nothing-yet kind, its title alone:
 *  where there is nothing to do about it, nothing stands under it
 *  ("no notifications yet", docs/chino, notifications 15.C2). */
export function NothingYet({ title }: { title: string }) {
  return <StateBlock kind="empty" title={title} />;
}

/** A list with nothing in it, or a page all of whose rows are left out:
 *  "nothing here yet", and the addon's sentence where it declares one. */
export function AddonEmpty({ sentence }: { sentence: string }) {
  return (
    <StateBlock kind="empty" title={NOTHING_HERE_YET}>
      {sentence ? <p className="mt-2 max-w-[46ch] text-sm text-chino-muted">{sentence}</p> : null}
    </StateBlock>
  );
}

/** A page that couldn't load: "couldn't load this page", why, and "try
 *  again", which asks the server again. */
export function AddonFailed({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  return (
    <StateBlock kind="error" title={COULDNT_LOAD_PAGE}>
      <p className="mt-2 max-w-[46ch] text-sm text-chino-muted">{reason}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 h-12 px-6 inline-flex items-center justify-center border border-chino-border-2 bg-chino-surface text-chino-fg font-mono font-semibold text-sm hover:bg-chino-surface-2 hover:border-chino-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan"
      >
        {TRY_AGAIN}
      </button>
    </StateBlock>
  );
}

/** A grey block of what loads. */
function Block({ className }: { className: string }) {
  return <span aria-hidden className={`block bg-chino-surface-2 ${className}`} />;
}

function BlockCards() {
  return (
    <div className="flex gap-4 py-3 overflow-hidden">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={ROW_CARD_WIDTH}>
          <Block className="aspect-[2/3] w-full" />
          <Block className="mt-3 h-4 w-3/4" />
          <Block className="mt-2 h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

/**
 * A page loading, after its first 0.4 seconds: grey blocks in the shape of
 * what loads - rows of cards, a list's rows, or a page for one thing - as the
 * design system's loading and progress has it. A screen reader hears
 * "Loading".
 */
export function AddonBlocks({ template }: { template: 'rows' | 'list' | 'detail' }) {
  return (
    <div role="status">
      <span className="sr-only">{LOADING_NAME}</span>
      {template === 'rows' ? (
        <>
          {[0, 1].map((r) => (
            <div key={r} className="mb-8">
              <Block className="h-6 w-56 mb-4" />
              <BlockCards />
            </div>
          ))}
        </>
      ) : template === 'list' ? (
        <ul className="border-t border-chino-border">
          {[0, 1, 2, 3].map((r) => (
            <li key={r} className="flex gap-4 py-3 border-b border-chino-border">
              <Block className="w-10 h-[3.75rem] md:w-12 md:h-[4.5rem] shrink-0" />
              <span className="flex-1 pt-1">
                <Block className="h-4 w-48 max-w-full" />
                <Block className="mt-2 h-3 w-16" />
                <Block className="mt-2 h-3 w-72 max-w-full" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="grid grid-cols-[6rem_1fr] md:grid-cols-[200px_1fr] md:grid-rows-[auto_1fr] gap-x-4 md:gap-x-8">
            <Block className="aspect-[2/3] w-full" />
            <span className="self-end md:self-start md:pt-2">
              <Block className="h-8 md:h-12 w-2/3" />
              <Block className="mt-3 h-4 w-1/2" />
              <Block className="hidden md:block mt-6 h-4 w-full" />
              <Block className="hidden md:block mt-2 h-4 w-5/6" />
              <Block className="hidden md:block mt-6 h-12 w-40" />
            </span>
          </div>
          <div className="mt-10">
            <Block className="h-6 w-56 mb-4" />
            <BlockCards />
          </div>
        </>
      )}
    </div>
  );
}
