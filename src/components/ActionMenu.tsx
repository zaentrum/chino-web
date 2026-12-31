import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { MENUS, menuMove } from '../lib/actionMenu';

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

/** What an item of the menu takes: it is one stop of Tab with the others. */
export type MenuItemProps = ButtonHTMLAttributes<HTMLButtonElement> & { ref: (el: HTMLButtonElement | null) => void };

/** How near a menu may come to the window's side. */
const EDGE = 8;

/**
 * The design system's action menu: a button of three squares, and the menu
 * under it. One is open at a time. It takes its keys itself (lib/actionMenu.ts):
 * the arrows, Home and End move among its items, Escape closes it back to its
 * button, and Tab, or the focus going anywhere else, closes it; its items are
 * one stop of Tab. It stands within the window and clear of the bars at its
 * foot, wherever its button is.
 */
export function ActionMenu({
  label,
  count,
  busy = false,
  busyIcon,
  closes = 0,
  buttonClassName,
  onPress,
  onOpenChange,
  announce,
  children,
}: {
  /** The name of the button and of the menu, for screen readers. */
  label: string;
  count: number;
  /** The button rests, with `busyIcon` in place of its squares. */
  busy?: boolean;
  busyIcon?: ReactNode;
  /** An open menu closes when this changes. */
  closes?: number;
  buttonClassName: string;
  /** As the button is pressed, before the menu opens or closes. */
  onPress?: () => void;
  onOpenChange?: (open: boolean) => void;
  /** Told to a screen reader while the menu is open: an item's change, which
   *  its name alone would not say. Given, even empty, the region is there
   *  before anything changes in it. */
  announce?: string;
  /** The items. `close` shuts the menu and puts the focus back on the button,
   *  which it gives. */
  children: (item: (i: number) => MenuItemProps, close: () => HTMLButtonElement | null) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const shut = useCallback(() => setOpen(false), []);
  const up = open && !busy;

  const told = useRef(onOpenChange);
  told.current = onOpenChange;
  useEffect(() => {
    told.current?.(open);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    MENUS.opened(shut);
    const onDown = (e: MouseEvent) => {
      const to = e.target as Element;
      if (!box.current || box.current.contains(to)) return;
      // A press beside it, on nothing that takes the focus: back on the button.
      if (box.current.contains(document.activeElement) && !to.closest?.('a,button,input,select,textarea,label,[tabindex]')) {
        e.preventDefault();
        trigger.current?.focus({ preventScroll: true });
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      MENUS.closed(shut);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, shut]);

  const closed = useRef(closes);
  useLayoutEffect(() => {
    if (closed.current === closes) return;
    closed.current = closes;
    if (!open) return;
    if (box.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }, [closes, open]);

  // Right edge under the button's. A button at the start of a line has no room
  // to its left: there the left edges meet, moved in where the window ends.
  // Placed anew when the window is turned or resized.
  useLayoutEffect(() => {
    const el = menu.current;
    if (!up || !el) return;
    const place = () => {
      if (!trigger.current) return;
      el.style.transform = '';
      const { left, right, width } = el.getBoundingClientRect();
      const room = document.documentElement.clientWidth - EDGE;
      if (left >= EDGE && right <= room) return;
      const to = Math.max(EDGE, Math.min(trigger.current.getBoundingClientRect().left, room - width));
      el.style.transform = `translateX(${to - left}px)`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });

  // The item that has the stop of Tab has the focus while the menu is open,
  // and comes out from under a bar at the foot.
  useEffect(() => {
    if (!open) return;
    items.current[at]?.focus();
    items.current[at]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, at]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = menuMove(e.key, at, count);
    if (!move) return;
    if ('focus' in move) {
      e.preventDefault();
      setAt(move.focus);
      return;
    }
    // Closed from the button: Escape stays there, Tab goes on from it to
    // what follows the menu, whichever browser.
    if (move.close === 'back') {
      e.preventDefault();
      e.stopPropagation();
    }
    trigger.current?.focus();
    setOpen(false);
  };

  const item = (i: number): MenuItemProps => ({
    ref: (el) => {
      items.current[i] = el;
    },
    type: 'button',
    role: 'menuitem',
    tabIndex: i === at ? 0 : -1,
    onFocus: () => setAt(i),
  });
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
    return trigger.current;
  };

  return (
    <div
      ref={box}
      className="relative shrink-0"
      // Escape with the focus on the button, as after a press beside an item.
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          trigger.current?.focus();
          setOpen(false);
        }
      }}
      onBlur={(e) => {
        // The focus went elsewhere on the page: a click there, or Tab.
        const to = e.relatedTarget as Node | null;
        if (open && to && !box.current?.contains(to)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={up}
        aria-controls={up ? menuId : undefined}
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => {
          onPress?.();
          setAt(0);
          setOpen((v) => !v);
        }}
        className={buttonClassName}
      >
        {busy ? busyIcon : <Ellipsis />}
      </button>
      {up ? (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          // A press in the menu, on its own padding too, leaves the focus
          // where it is: on the body, Escape would reach no one.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute right-0 top-full z-50 w-max min-w-[min(10rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] py-1 border border-chino-border-2 bg-chino-surface shadow-[0_8px_24px_#00000073]"
        >
          {children(item, close)}
        </div>
      ) : null}
      {announce === undefined ? null : (
        <span role="status" className="sr-only">
          {open ? announce : ''}
        </span>
      )}
    </div>
  );
}
