import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { BUTTON_LG_MD } from '../lib/chromeWords';
import type { PlaySession, PlaySessionState, PlayingSession } from '../lib/playSession';
import {
  CANCEL,
  PLAYING_ELSEWHERE,
  STOP_STREAM,
  STREAM_STOPPED,
  couldntStop,
  elsewhereSentence,
  sinceWords,
  stoppedSentence,
} from '../lib/playSessionWords';
import { BUTTON_LOOK, Illustration } from './addons/AddonParts';
import { Dialog } from './Dialog';
import { StatusPage } from './StatusPage';

// What a player shows when an account's limits refuse a stream, or end one
// (spec/chino/errors.md, When an account's limits refuse; 17.C16). Neither
// is a failure: no report is filed and nothing offers to try again.

/** In the player's place: who stopped the stream, and back. */
export function StreamStopped({
  state,
  inPlace,
}: {
  state: Extract<PlaySessionState, { kind: 'stopped' }>;
  inPlace?: boolean;
}) {
  return (
    <StatusPage
      drawing={<Illustration kind="error" />}
      title={STREAM_STOPPED}
      message={stoppedSentence(state) || undefined}
      inPlace={inPlace}
    />
  );
}

/**
 * The account plays on as many devices as it may: where, with stop on each.
 * stop ends that stream and this player's opens; cancel closes the dialog and
 * the player.
 */
export function PlayingElsewhere({
  maxStreams,
  sessions,
  session,
  onCancel,
}: {
  maxStreams: number;
  sessions: readonly PlayingSession[];
  session: PlaySession;
  onCancel: () => void;
}) {
  const sentenceId = useId();
  // What tells one stop button from the next: its row's device and title.
  const rowId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // A pressed row that goes takes the focus with it: it goes to cancel.
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    if (pressed.current === null || sessions.some((s) => s.id === pressed.current)) return;
    pressed.current = null;
    cancel.current?.focus();
  }, [sessions]);
  const stop = async (id: string) => {
    if (busy) return;
    pressed.current = id;
    setBusy(id);
    setFailed(null);
    const r = await session.stopStream(id);
    // Stopped and opened: the dialog is gone with the state.
    setBusy(null);
    if (!r.ok) setFailed(couldntStop(r.status));
  };
  return (
    <Dialog
      title={PLAYING_ELSEWHERE}
      describedBy={sentenceId}
      returnTo={null}
      initialFocus={cancel}
      onCancel={onCancel}
      footer={
        <button ref={cancel} type="button" onClick={onCancel} className={`${BUTTON_LG_MD} ${BUTTON_LOOK.quiet}`}>
          {CANCEL}
        </button>
      }
    >
      {failed ? (
        <div role="alert" className="flex items-start gap-2 mb-4 px-3 py-2 bg-chino-red/10 border border-chino-red/30 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-chino-red" aria-hidden="true" />
          <p className="m-0 text-chino-fg">{failed}</p>
        </div>
      ) : null}
      <p id={sentenceId} className="m-0 text-sm">{elsewhereSentence(maxStreams)}</p>
      <ul className="mt-3 mb-0 p-0 list-none">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-3 border-t border-chino-border">
            <div className="flex-1 min-w-0">
              <p id={`${rowId}-${s.id}-device`} className="m-0 font-mono text-sm text-chino-fg break-words">{s.device?.name}</p>
              <p id={`${rowId}-${s.id}-title`} className="m-0 text-sm break-words">{s.title}</p>
              <p className="m-0 text-xs text-chino-muted">{sinceWords(s.startedAt, s.state)}</p>
            </div>
            <button
              type="button"
              aria-describedby={`${rowId}-${s.id}-device ${rowId}-${s.id}-title`}
              onClick={() => void stop(s.id)}
              aria-busy={busy === s.id || undefined}
              className={`${BUTTON_LG_MD} ${BUTTON_LOOK.default} shrink-0`}
            >
              {STOP_STREAM}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
