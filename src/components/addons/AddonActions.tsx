import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { closesFromBeside, questionMove, toasts, type Question, type Toasts } from '../../lib/contributionActions';
import { BUTTON_LOOK, BUTTON_SHAPE } from './AddonParts';

// What an addon's action shows around it (docs/chino, addons in the apps,
// 19.7): the design system's dialog that asks first, where the addon
// declares a question; its toast once the addon took the action; its
// warning banner where the action failed.

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** While the question shows the page doesn't scroll under it, as under the
 *  design system's dialog: the document's and the frame's scrolling stand
 *  still, and are given back as they were. */
function useStillPage(): void {
  useEffect(() => {
    const still = [document.body, document.querySelector<HTMLElement>('main')].filter((el): el is HTMLElement => !!el);
    const before = still.map((el) => el.style.overflow);
    still.forEach((el) => {
      el.style.overflow = 'hidden';
    });
    return () => still.forEach((el, i) => {
      el.style.overflow = before[i];
    });
  }, []);
}

/**
 * The question before an action (figure 19.19): the design system's dialog,
 * titled with the action's label, the addon's sentence, then **cancel** and
 * the action again as the confirming button - the danger button where the
 * addon marks the action so, else the emphasized one. In the middle of the
 * screen on a phone too, as a confirmation never is a sheet. The focus
 * starts on its first control, the close button; Tab stays inside it;
 * Escape, the close button, **cancel** or a click beside it close it - one
 * that started beside it, not the second click of a double click that
 * opened it - and the focus returns to `returnTo`, the button that asked.
 * It takes its keys itself; the page under it doesn't scroll.
 */
export function AddonQuestion({
  question,
  returnTo,
  onCancel,
  onConfirm,
}: {
  question: Question;
  returnTo: HTMLElement | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const textId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const pressedBeside = useRef(false);
  useStillPage();

  useEffect(() => {
    const node = dialog.current;
    (node?.querySelector<HTMLElement>(FOCUSABLE) ?? node)?.focus();
    return () => {
      if (returnTo?.isConnected) returnTo.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const node = dialog.current;
    if (!node) return;
    const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute('disabled'));
    const move = questionMove(e.key, e.shiftKey, items.indexOf(document.activeElement as HTMLElement), items.length);
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    if ('cancel' in move) onCancel();
    else (items[move.focus] ?? node).focus();
  };

  return createPortal(
    <div role="presentation" onKeyDown={onKeyDown} className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        aria-hidden
        className="absolute inset-0 bg-[rgba(11,15,25,0.72)]"
        onMouseDown={(e) => {
          // The focus stays in the question, where its keys are taken.
          e.preventDefault();
          pressedBeside.current = true;
        }}
        onClick={(e) => {
          const beside = pressedBeside.current;
          pressedBeside.current = false;
          if (closesFromBeside(beside, e.detail)) onCancel();
        }}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        className="relative w-full max-w-[30rem] max-h-[calc(100vh-3rem)] flex flex-col bg-chino-surface border border-chino-border-2 text-chino-text outline-none"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-chino-border">
          <h2 id={titleId} className="m-0 min-w-0 font-mono font-semibold text-[0.9375rem] text-chino-fg break-words">
            {question.title}
          </h2>
          <button
            type="button"
            aria-label="close"
            onClick={onCancel}
            className="relative shrink-0 w-[1.625rem] h-[1.625rem] inline-flex items-center justify-center border border-transparent text-chino-muted hover:bg-chino-surface-2 hover:text-chino-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan after:absolute after:content-[''] after:w-12 after:h-12 after:left-1/2 after:top-1/2 after:-translate-x-1/2 after:-translate-y-1/2"
          >
            <svg viewBox="0 0 14 14" width="0.875rem" height="0.875rem" fill="none" aria-hidden focusable={false}>
              <path d="M3 3 L11 11 M11 3 L3 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="p-4 overflow-y-auto">
          <p id={textId} className="m-0 text-sm leading-[1.55] break-words">
            {question.sentence}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-chino-border">
          <button type="button" onClick={onCancel} className={`${BUTTON_SHAPE} ${BUTTON_LOOK.quiet}`}>
            {question.cancel}
          </button>
          <button type="button" onClick={onConfirm} className={`${BUTTON_SHAPE} ${BUTTON_LOOK[question.look]}`}>
            {question.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The design system's warning glyph: a triangle with a bar. */
function WarningGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="0.875rem" height="0.875rem" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="square" aria-hidden focusable={false}>
      <path d="M6 1.5 L11 10.5 H1 Z" />
      <path d="M6 5 V7" />
      <path d="M6 8.75 V9" />
    </svg>
  );
}

/**
 * Where an action failed (19.7, 19.12): the design system's warning banner,
 * with the app's own sentence, "That didn't work: requests didn't answer.".
 * It stands until the person leaves the page or an action works. The live
 * region is there before the banner, so a screen reader hears it once, with
 * "warning:" before it; a second failure is heard again (`at`).
 */
export function AddonWarning({ failure }: { failure: { sentence: string; at: number } | null }) {
  return (
    <div role="status" aria-atomic="true">
      {failure ? (
        <div className="mb-6 max-w-5xl flex items-start gap-3 py-3 pr-3 pl-4 border border-[#846B3B] border-l-[3px] border-l-chino-amber bg-[#24211A] text-chino-fg text-[0.8125rem] leading-normal">
          <span aria-hidden className="inline-flex shrink-0 mt-[0.1875rem] text-chino-amber">
            <WarningGlyph />
          </span>
          <p key={failure.at} className="m-0 flex-1 min-w-0 break-words">
            <span className="sr-only">warning: </span>
            {failure.sentence}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** The toasts of the addons' actions, for the whole tab. */
export const ACTION_TOASTS: Toasts = toasts(
  {
    setTimeout: (run, ms) => window.setTimeout(run, ms),
    clearTimeout: (timer) => window.clearTimeout(timer as number),
  },
  () => Date.now(),
);

/** The design system's success glyph: a check. */
function SuccessGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="0.75rem" height="0.75rem" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square" aria-hidden focusable={false}>
      <path d="M2 6.5 L4.75 9.25 L10 3" />
    </svg>
  );
}

/**
 * Where an action's toast appears (figure 19.20): the design system's
 * toaster, at the foot of the screen in the middle, above the phone's tabs,
 * three at the most. Its list is a polite live region that is there before
 * the first toast, so each is heard once; nothing in it takes the focus. A
 * toast leaves by itself after five seconds, later while the pointer rests
 * on it. Leaving the frame takes the toasts, and their timers, with it.
 */
export function AddonToaster() {
  const shown = useSyncExternalStore(ACTION_TOASTS.subscribe, ACTION_TOASTS.shown);
  useEffect(() => () => ACTION_TOASTS.clear(), []);
  return (
    <section
      aria-label="notifications"
      className="fixed left-1/2 -translate-x-1/2 z-[200] w-max max-w-[calc(100vw-2rem)] pointer-events-none bottom-[calc(var(--chino-bottom-clear)+1.5rem)]"
    >
      <ol aria-live="polite" aria-relevant="additions text" className="m-0 p-0 list-none flex flex-col items-center gap-2">
        {shown.map((t) => (
          <li
            key={t.id}
            onMouseEnter={() => ACTION_TOASTS.pause(t.id)}
            onMouseLeave={() => ACTION_TOASTS.resume(t.id)}
            className="pointer-events-auto max-w-full flex items-center gap-2 py-2 pr-4 pl-3 border border-chino-border-2 border-l-[3px] border-l-chino-green bg-chino-surface-2 text-chino-fg text-[0.8125rem] leading-[1.4]"
          >
            <span aria-hidden className="inline-flex shrink-0 text-chino-green">
              <SuccessGlyph />
            </span>
            <span className="min-w-0 break-words">{t.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
