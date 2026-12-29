import { Banner } from './designSystem';
import { DEVICE_WORDS, askNotice } from '../lib/deviceBarWords';
import type { AskOutcome } from '../lib/deviceBar';

// What a press of the bar's button that did nothing says, over the bar
// (spec/chino/casting.md 14.7.11, figure 14.22).

export default function DeviceNotice({
  outcome,
  name,
  onDismiss,
}: {
  outcome: Exclude<AskOutcome, 'done' | 'silent'>;
  name: string;
  onDismiss: () => void;
}) {
  return (
    <div className="chino-device-notice fixed inset-x-0 bottom-[calc(var(--chino-tabs-clear)+var(--chino-device-bar))] z-40 border-t border-chino-border bg-chino-bg p-3 md:px-4">
      <Banner state="error" onDismiss={onDismiss} dismissLabel={DEVICE_WORDS.dismiss}>
        {askNotice(outcome, name)}
      </Banner>
    </div>
  );
}
