import { Banner } from './designSystem';
import { DEVICE_WORDS, askNotice } from '../lib/deviceBarWords';
import type { AskOutcome } from '../lib/deviceBar';

// What a press that did nothing says (spec/chino/casting.md 14.7.11, figure
// 14.22): over the bar, or `inline` at the foot of the full controls.

const OVER_BAR = 'fixed inset-x-0 bottom-[calc(var(--chino-tabs-clear)+var(--chino-device-bar))] z-40';

export default function DeviceNotice({
  outcome,
  name,
  inline,
  onDismiss,
}: {
  outcome: Exclude<AskOutcome, 'done' | 'silent'>;
  name: string;
  inline?: boolean;
  onDismiss: () => void;
}) {
  return (
    <div className={`chino-device-notice ${inline ? 'shrink-0' : OVER_BAR} border-t border-chino-border bg-chino-bg p-3 md:px-4`}>
      <Banner state="error" onDismiss={onDismiss} dismissLabel={DEVICE_WORDS.dismiss}>
        {askNotice(outcome, name)}
      </Banner>
    </div>
  );
}
