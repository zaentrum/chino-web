import { useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Dialog } from './Dialog';
import { BUTTON_LOOK } from './addons/AddonParts';
import { BUTTON_LG_MD } from '../lib/chromeWords';
import { MARK_DAY_WORDS, confirmLabel, dayOf, isFuture, validDay, viewerZone, type MarkOutcome } from '../lib/markDay';

/**
 * Marking as watched asks for a day (docs/chino, 16.C30): the design
 * system's dialog with **Today**, first and chosen, or **choose a day**, a
 * day field that takes no day later than today; **cancel** and **mark as
 * watched**. Today sends the mark as it always was. If the server refuses
 * the day all the same the dialog stays open and says so under the field.
 */
export function MarkDayDialog({
  mark,
  returnTo,
  onClose,
  confirmLabel: label,
}: {
  /** Marks the item: no day is Today. Answers whether the server took the day. */
  mark: (day: string | null) => Promise<MarkOutcome>;
  returnTo: HTMLElement | null;
  onClose: () => void;
  /** The confirming button's words; a viewing's change of day (16.C31) says "change day". */
  confirmLabel?: string;
}) {
  const [choice, setChoice] = useState<'today' | 'day'>('today');
  const [typed, setTyped] = useState('');
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const todayRef = useRef<HTMLInputElement | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const name = useId();
  const fieldId = useId();
  const errorId = useId();
  const latest = useMemo(() => dayOf(new Date(), viewerZone()), []);
  const day = choice === 'day' ? validDay(typed) : null;
  const ready = choice === 'today' || (day !== null && !isFuture(day, latest));

  const submit = async () => {
    if (busy || !ready) return;
    setBusy(true);
    setRefused(false);
    const outcome = await mark(choice === 'day' ? day : null);
    if (outcome === 'future') {
      setRefused(true);
      setBusy(false);
      field.current?.focus();
      return;
    }
    onClose();
  };

  return (
    <Dialog
      title={MARK_DAY_WORDS.question}
      returnTo={returnTo}
      initialFocus={todayRef}
      onCancel={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={`${BUTTON_LG_MD} ${BUTTON_LOOK.quiet}`}>
            {MARK_DAY_WORDS.cancel}
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => void submit()}
            aria-busy={busy || undefined}
            className={`${BUTTON_LG_MD} ${BUTTON_LOOK.primary} disabled:opacity-50`}
          >
            {confirmLabel(label)}
          </button>
        </>
      }
    >
      <div role="radiogroup" aria-label={MARK_DAY_WORDS.question} className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-[0.9375rem] text-chino-fg cursor-pointer">
          <input
            ref={todayRef}
            type="radio"
            name={name}
            checked={choice === 'today'}
            onChange={() => {
              setChoice('today');
              setRefused(false);
            }}
            className="accent-chino-accent w-4 h-4"
          />
          {MARK_DAY_WORDS.today}
        </label>
        <label className="flex items-center gap-2 text-[0.9375rem] text-chino-fg cursor-pointer">
          <input
            type="radio"
            name={name}
            checked={choice === 'day'}
            onChange={() => {
              setChoice('day');
              setTimeout(() => field.current?.focus(), 0);
            }}
            className="accent-chino-accent w-4 h-4"
          />
          {MARK_DAY_WORDS.chooseDay}
        </label>
        {choice === 'day' ? (
          <div className="flex flex-col gap-2 pl-6">
            <input
              ref={field}
              id={fieldId}
              type="date"
              max={latest}
              value={typed}
              aria-label={MARK_DAY_WORDS.chooseDay}
              aria-invalid={refused || undefined}
              aria-describedby={refused ? errorId : undefined}
              onChange={(e) => {
                setTyped(e.target.value);
                setRefused(false);
              }}
              className="h-[2.625rem] md:h-[2.125rem] px-3 bg-chino-bg-2 border border-[#646C7A] focus:border-chino-accent outline-none font-mono text-[0.8125rem] text-chino-fg"
            />
            {refused || (day !== null && isFuture(day, latest)) ? (
              <p id={errorId} role="alert" className="flex items-start gap-2 m-0 text-sm text-chino-fg">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-chino-red" aria-hidden="true" />
                {MARK_DAY_WORDS.future}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
