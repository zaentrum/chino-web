import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { DEVICE_WORDS, nameOf } from '../lib/deviceBarWords';
import { listOrder, plays, stateWord, titleLine } from '../lib/deviceBar';
import { deviceKind } from '../lib/device';
import type { Device } from '../lib/devices';
import { DeviceIcon } from './DeviceIcon';

// The list of the person's devices (spec/chino/casting.md 14.7.3, figures
// 14.12 and 14.14): a sheet at a phone's foot, a panel over the bar on a
// computer - `under` the button at the top right where the full controls open
// it. This browser first, the device of the bar second, the others by name. A
// row that plays another title turns the bar to it; a row that would move a
// title or choose a device (14.C24) is no button yet.

// Marks and gaps in pixels, so the names keep their room at 200 % text; a name
// that doesn't fit its line goes on in the next: the bar alone cuts one.
const ROW = 'flex w-full items-center gap-[16px] border-s-2 px-[16px] py-3 text-start';
const MARK = 'h-[24px] w-[24px] shrink-0';

export default function DeviceList({
  devices,
  bar,
  under,
  onChoose,
  onClose,
}: {
  devices: Device[];
  bar: string;
  under?: boolean;
  onChoose: (ref: string) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // While the list is open the focus is in it: it takes it as it opens, and
  // again where it was lost - the row that had it turns into the bar's device,
  // or its device leaves, and is a button no more. Escape and Tab act on the
  // panel, and would go to the page otherwise.
  useLayoutEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
  });

  // The keys stay in the panel while it is open; Escape closes it.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const rows = [...(panel.current?.querySelectorAll('button') ?? [])];
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0 ? (e.shiftKey ? rows.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + rows.length) % rows.length;
    rows[next].focus();
  };

  return (
    <>
      <div
        aria-hidden
        data-device-beside
        onClick={onClose}
        className={`fixed inset-x-0 top-0 z-50 bg-black/60 md:bottom-0 md:bg-transparent ${under ? 'bottom-0' : 'bottom-[var(--chino-tabs-clear)]'}`}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={DEVICE_WORDS.devices}
        tabIndex={-1}
        onKeyDown={onKey}
        className={`fixed inset-x-0 z-50 flex max-h-[70vh] flex-col border-t border-chino-border-2 bg-chino-surface md:start-auto md:end-4 md:w-[25rem] md:border ${
          under
            ? 'bottom-0 md:bottom-auto md:top-[56px]'
            : 'bottom-[var(--chino-tabs-clear)] md:bottom-[calc(var(--chino-tabs-clear)+var(--chino-device-bar)+0.75rem)]'
        }`}
      >
        <h2 className="m-0 shrink-0 border-b border-chino-border px-4 py-4 font-mono text-base font-bold text-chino-fg">{DEVICE_WORDS.devices}</h2>
        <ul className="m-0 min-h-0 list-none overflow-y-auto px-0 py-2">
          <li>
            <div className={`${ROW} border-transparent`}>
              <DeviceIcon kind={deviceKind(navigator.userAgent, navigator.maxTouchPoints)} className={`${MARK} text-chino-text`} />
              <span className="min-w-0 break-words text-sm font-medium text-chino-fg">{DEVICE_WORDS.thisBrowser}</span>
            </div>
          </li>
          {listOrder(devices, bar).map((d) => {
            const current = d.ref === bar;
            const title = plays(d) ? titleLine(d.playing) : null;
            const content = (
              <>
                <DeviceIcon kind={d.kind} className={`${MARK} ${current ? 'text-chino-accent' : 'text-chino-text'}`} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`break-words text-sm font-medium ${current ? 'text-chino-accent' : 'text-chino-fg'}`}>
                    {nameOf(d.name)}
                  </span>
                  {title && <span className="break-words text-xs text-chino-muted">{title}</span>}
                </span>
                {plays(d) && (
                  <span className={`shrink-0 font-mono text-xs ${current ? 'text-chino-accent' : 'text-chino-muted'}`}>{stateWord(d)}</span>
                )}
              </>
            );
            return (
              <li key={d.ref}>
                {plays(d) && !current ? (
                  <button type="button" onClick={() => onChoose(d.ref)} className={`${ROW} chino-focus-inset border-transparent hover:bg-chino-surface-2`}>
                    {content}
                  </button>
                ) : (
                  <div aria-current={current || undefined} className={`${ROW} ${current ? 'border-chino-accent' : 'border-transparent'}`}>
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
