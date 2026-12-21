import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { useNotices, type Notices } from '../hooks/useNotices';
import { browserIsTabAccount, useContributions } from '../hooks/useContributions';
import { toApp } from '../lib/basepath';
import { PHONE_LOOK } from '../lib/phoneFrame';
import { BUTTON_LG_MD, HIT_48, QUIET_BUTTON } from '../lib/chromeWords';
import { BUTTON_LOOK } from './addons/AddonParts';
import { PHONE_FRAME_QUERY, browserNoticesHistory, markAllReadFits } from '../lib/noticesScreen';
import { NothingYet } from './addons/AddonParts';
import {
  NOTIFICATION_WORDS,
  ageText,
  badgeText,
  bellLabel,
  deleteLabel,
  fromText,
  noticeTarget,
  openedAt,
  targetWords,
  type Notice,
  type PagesKnown,
} from '../lib/notices';

/**
 * The bell in the header: what addons told the signed-in person
 * (useNotices) — how many are unread, and the list, newest first, each with
 * whom it is from, when, its title and its body. A notice is its addon's
 * plain text and is shown as text, its line breaks kept. Opening one reads
 * it and goes where it leads (lib/notices.ts): its title, on the item route,
 * which holds a capped viewer to their cap; else the page of its addon's it
 * names, in the app, while the server offers it to the person (docs/chino,
 * addons in the apps, 19.5.6); else its link, while that stays on this
 * server. mark all read, and a delete on each. Its words are those of
 * docs/chino, notifications 15.9.
 *
 * Where chino-api has no notices to show — no portal-api behind it, or one
 * that does not answer — there is no bell at all, not an error. The bell is
 * its own error boundary too: whatever a notice holds, the worst it can do
 * is not show up. It never takes the header, or the home under it, down.
 */
export function NoticesBell() {
  return (
    <NoticesBoundary>
      <BellAndList />
    </NoticesBoundary>
  );
}

// ─── one list for the bell, the panel and the screen ─────────────────────────

interface NoticesShared {
  notices: Notices;
  /** The web shows the phone's frame: the bell opens the screen (15.C6). */
  phoneFrame: boolean;
  /** The notifications show as a screen of their own. */
  screen: boolean;
  /** Opens the screen: its step in the history (lib/noticesScreen.ts). */
  openScreen: () => void;
  /** Closes it: one step back, to the page under it. */
  closeScreen: () => void;
  /** A view was chosen while the frame shows (lib/noticesScreen.ts,
   *  viewChosen). */
  viewChosen: (samePlace: boolean, push: () => void) => void;
  /** The screen's list, where the focus stays after mark all read. */
  screenList: MutableRefObject<HTMLDivElement | null>;
  /** Mark all read stands under the bar: beside the heading it does not
   *  fit (NoticesBarEnd measures it). */
  markBelow: boolean;
  setMarkBelow: (below: boolean) => void;
  /** The screen's mark all read, wherever it stands. */
  markButton: MutableRefObject<HTMLButtonElement | null>;
}

const NoticesContext = createContext<NoticesShared | null>(null);

/** Whether the window shows the phone's frame, as it changes. */
function usePhoneFrame(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_FRAME_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE_FRAME_QUERY);
    const changed = () => setPhone(query.matches);
    query.addEventListener('change', changed);
    changed();
    return () => query.removeEventListener('change', changed);
  }, []);
  return phone;
}

/**
 * The person's notifications, once for the frame: the bell counts them, and
 * the panel or the screen lists them, so a read, a delete or mark all read
 * shows in both at once. The screen shows while the history's step is the
 * screen's and the window shows the phone's frame.
 */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const notices = useNotices();
  const phoneFrame = usePhoneFrame();
  const steps = browserNoticesHistory();
  const [onStep, setOnStep] = useState(() => steps.isOpen());
  const screenList = useRef<HTMLDivElement | null>(null);
  const [markBelow, setMarkBelow] = useState(false);
  const markButton = useRef<HTMLButtonElement | null>(null);
  const { refresh } = notices;

  const openScreen = useCallback(() => {
    steps.open();
    setOnStep(steps.isOpen());
    refresh();
  }, [steps, refresh]);

  const closeScreen = useCallback(() => steps.close(), [steps]);

  const viewChosen = useCallback(
    (samePlace: boolean, push: () => void) => {
      steps.viewChosen(samePlace, push);
      setOnStep(steps.isOpen());
    },
    [steps],
  );

  // A step back or forward shows the screen where it lands on its step,
  // and the page where it doesn't.
  useEffect(() => {
    const onPop = () => setOnStep(steps.isOpen());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [steps]);

  // The screen's step where the window shows the computer's frame - grown
  // wider, or loaded at that width onto it - or where the server has no
  // notifications (any more): one step back, so no step shows nothing new.
  const unavailable = notices.list === null;
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    if (!unavailable) setAnswered(true);
  }, [unavailable]);
  useEffect(() => {
    if (onStep && (!phoneFrame || (answered && unavailable))) closeScreen();
  }, [onStep, phoneFrame, answered, unavailable, closeScreen]);

  const screen = onStep && phoneFrame;
  return (
    <NoticesContext.Provider value={{ notices, phoneFrame, screen, openScreen, closeScreen, viewChosen, screenList, markBelow, setMarkBelow, markButton }}>
      {children}
    </NoticesContext.Provider>
  );
}

/** The frame's notifications (NoticesProvider). */
export function useNoticesShared(): NoticesShared {
  const shared = useContext(NoticesContext);
  if (!shared) throw new Error('useNoticesShared outside NoticesProvider');
  return shared;
}

function BellAndList() {
  const { notices, phoneFrame, screen, openScreen, closeScreen } = useNoticesShared();
  const { list, refresh } = notices;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bellRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // No list to show, or the phone's frame now: no panel left open.
  useEffect(() => {
    if (!list || phoneFrame) setOpen(false);
  }, [list, phoneFrame]);

  // The screen closed: the focus back on the bell, which shows again.
  const screenWas = useRef(screen);
  useEffect(() => {
    if (screenWas.current && !screen) bellRef.current?.focus();
    screenWas.current = screen;
  }, [screen]);

  // The list closes on a click outside it, and on Escape, back to the bell.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      bellRef.current?.focus();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!list) return null;
  const unread = list.unread;
  // In the phone's frame the bell opens the screen (15.C6); in the
  // computer's, the panel under it (15.3).
  const asScreen = phoneFrame;

  const toggle = () => {
    if (asScreen) {
      if (screen) closeScreen();
      else openScreen();
      return;
    }
    if (!open) refresh();
    setOpen(!open);
  };

  return (
    // On a phone the bell is a 48 px button, as the search and the avatar
    // beside it are (docs/chino, the frame, 2.4.1); 36 px on a computer.
    <div ref={rootRef} className="relative">
      <button
        ref={bellRef}
        type="button"
        onClick={toggle}
        className={`relative ${PHONE_LOOK.touch} md:min-w-0 md:min-h-0 p-2 text-chino-text hover:bg-chino-surface rounded-lg transition-colors`}
        title={NOTIFICATION_WORDS.name}
        aria-label={bellLabel(unread)}
        aria-haspopup={asScreen ? undefined : 'dialog'}
        aria-expanded={asScreen ? undefined : open}
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 bg-chino-accent text-chino-bg font-mono text-[0.625rem] font-bold leading-4 text-center"
          >
            {badgeText(unread)}
          </span>
        ) : null}
      </button>

      {open && !asScreen ? (
        // Under the bell, over the page (15.3).
        <div
          ref={panelRef}
          role="dialog"
          aria-label={NOTIFICATION_WORDS.name}
          tabIndex={-1}
          className="absolute right-0 top-full mt-1 w-[360px] max-h-[70vh] flex flex-col bg-chino-surface border border-chino-border shadow-2xl z-50 focus:outline-none"
        >
          <div className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 border-b border-chino-border">
            <h2 className="text-sm font-medium text-white py-1">{NOTIFICATION_WORDS.name}</h2>
            {unread > 0 ? <MarkAllRead keepFocus={panelRef} className={QUIET_BUTTON} /> : null}
          </div>
          <NoticeItems keepFocus={panelRef} onLeave={() => setOpen(false)} className="overflow-y-auto" />
        </div>
      ) : null}
    </div>
  );
}

/** mark all read: every notification read at once; the focus stays where
 *  the list is. */
function MarkAllRead({
  keepFocus,
  className,
  icon = true,
  buttonRef,
}: {
  keepFocus: RefObject<HTMLElement | null>;
  className: string;
  icon?: boolean;
  buttonRef?: MutableRefObject<HTMLButtonElement | null>;
}) {
  const { notices } = useNoticesShared();
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => {
        notices.readAll();
        keepFocus.current?.focus();
      }}
      className={className}
    >
      {icon ? <CheckCheck className="w-4 h-4" aria-hidden="true" /> : null}
      {NOTIFICATION_WORDS.markAllRead}
    </button>
  );
}

/** The list, newest first, or "no notifications yet". */
function NoticeItems({
  keepFocus,
  onLeave,
  className,
}: {
  keepFocus: RefObject<HTMLElement | null>;
  onLeave: () => void;
  className: string;
}) {
  const { notices } = useNoticesShared();
  const { list, now, read, remove } = notices;
  // A notice's page is looked up in the person's list of this server's
  // contributions, as the tab knows it for its account.
  const { contributions } = useContributions();
  const pages = (): PagesKnown => ({ list: contributions, browserIsTab: browserIsTabAccount() });
  if (!list) return null;
  // What the rows say of where each leads; a press looks again, as it goes.
  const here = pages();

  // Opening a notice reads it, and goes where it leads with a page load, as
  // chino opens a title or an addon's page anywhere else. The read is sent
  // first, and outlives the page. One that leads nowhere - a page the server
  // no longer offers among them - is only read, and the list stays open.
  const follow = (n: Notice) => {
    read(n);
    const to = openedAt(noticeTarget(n, window.location.href, pages()));
    if (!to) return;
    onLeave();
    window.location.assign('app' in to ? toApp(to.app) : to.href);
  };
  // A button that goes away with what it did leaves the focus in the list.
  const del = (n: Notice) => {
    remove(n);
    keepFocus.current?.focus();
  };

  if (list.notices.length === 0) return <NothingYet title={NOTIFICATION_WORDS.noneYet} />;
  return (
    <ul className={className}>
      {list.notices.map((n) => (
        <NoticeRow key={n.id} notice={n} now={now} pages={here} onOpen={() => follow(n)} onDelete={() => del(n)} />
      ))}
    </ul>
  );
}

/** mark all read at the right of the screen's bar, while any is unread
 *  (figure 15.5): the quiet button at its large size, its words alone, as
 *  the figure draws it, so it fits beside "notifications" at 360 px. After
 *  it the focus stays in the list. */
export function NoticesBarEnd() {
  const { notices, screenList, markBelow, setMarkBelow, markButton } = useNoticesShared();
  const end = useRef<HTMLSpanElement | null>(null);
  const shows = !!notices.list && notices.list.unread > 0;
  // Beside the heading while it fits there, measured: the room after the
  // heading against the button's width, the same sum wherever the button
  // stands (lib/noticesScreen.ts markAllReadFits). With the browser's text
  // set large it does not, and the button stands under the bar.
  useLayoutEffect(() => {
    const bar = end.current?.parentElement;
    const heading = bar?.querySelector('h1');
    if (!shows || !bar || !heading) return;
    const measure = () => {
      const button = markButton.current;
      if (!button) return;
      const inner = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight || '0');
      setMarkBelow(!markAllReadFits(inner - heading.getBoundingClientRect().right, button.getBoundingClientRect().width));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(bar);
    seen.observe(heading);
    if (markButton.current) seen.observe(markButton.current);
    return () => seen.disconnect();
  }, [shows, markBelow, markButton, setMarkBelow]);
  if (!shows) return null;
  if (markBelow) return <span ref={end} className="ml-auto" />;
  return (
    <>
      <span ref={end} className="hidden" />
      <MarkAllRead keepFocus={screenList} icon={false} className={NOTICES_BAR_BUTTON} buttonRef={markButton} />
    </>
  );
}

/** mark all read in the screen's bar: the large quiet button, narrower at
 *  its sides than the standard's, after the heading. */
export const NOTICES_BAR_BUTTON = `ml-auto shrink-0 ${BUTTON_LG_MD} !px-3 ${BUTTON_LOOK.quiet}`;

/**
 * The notifications as a screen of their own, in the phone's frame (15.4;
 * 15.C6): the list across the page, under the screen's bar.
 */
export function NoticesScreen() {
  const { notices, screenList, markBelow, markButton } = useNoticesShared();
  return (
    <NoticesBoundary>
      {markBelow && notices.list && notices.list.unread > 0 ? (
        <div className="flex px-2 py-1 border-b border-chino-border">
          <MarkAllRead keepFocus={screenList} icon={false} className={NOTICES_BAR_BUTTON} buttonRef={markButton} />
        </div>
      ) : null}
      <div ref={screenList} tabIndex={-1} className="focus:outline-none">
        <NoticeItems keepFocus={screenList} onLeave={() => undefined} className="border-b border-chino-border" />
      </div>
    </NoticesBoundary>
  );
}

function NoticeRow({
  notice: n,
  now,
  pages,
  onOpen,
  onDelete,
}: {
  notice: Notice;
  now: number;
  pages: PagesKnown;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const unread = n.readAt === null;
  const target = noticeTarget(n, window.location.href, pages);
  return (
    <li
      className={`flex items-start border-b border-chino-border last:border-b-0 border-l-2 ${
        unread ? 'border-l-chino-accent' : 'border-l-transparent'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 text-left pl-2.5 pr-1 py-2.5 hover:bg-chino-surface-2 focus-visible:bg-chino-surface-2 chino-focus-inset"
      >
        <span className="flex items-baseline justify-between gap-2 text-xs text-chino-dim">
          <span className="truncate">{fromText(n)}</span>
          <span className="shrink-0">{ageText(n.createdAt, now)}</span>
        </span>
        {/* Text, never markup: React puts what the addon wrote in as it is. */}
        <span className={`block mt-0.5 text-sm break-words ${unread ? 'font-semibold text-white' : 'text-chino-text'}`}>
          {unread ? <span className="sr-only">{`${NOTIFICATION_WORDS.unread} `}</span> : null}
          {n.title}
        </span>
        {n.body ? (
          <span className="block mt-0.5 text-sm text-chino-muted whitespace-pre-line break-words">{n.body}</span>
        ) : null}
        {target ? <span className="block mt-1 text-xs font-medium text-chino-accent">{targetWords(target)}</span> : null}
      </button>
      <button
        type="button"
        onClick={onDelete}
        className={`relative shrink-0 mt-2.5 mr-2.5 p-1.5 text-chino-muted hover:text-white hover:bg-chino-surface-2 ${HIT_48}`}
        title={NOTIFICATION_WORDS.delete}
        aria-label={deleteLabel(n.title)}
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Renders nothing in place of a bell that failed to render. Not reported:
 *  what the list shows comes from addons, not from chino. */
class NoticesBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.warn('[notices] not rendered:', error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
