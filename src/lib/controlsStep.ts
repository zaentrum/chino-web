// The full controls of another device are a step in the browser's history at
// the page's own address (spec/chino/casting.md 14.7.4): the browser's back
// closes them, and closing them by the arrow or Escape is that same one step
// back. The page under them stays as it is: a step that only adds or takes
// them away mounts nothing again. They don't open by the history: a step onto
// them with none showing - forward, a reload - is taken back.
//
// Pure: controlsStep.test.ts drives it on a history like the browser's.

import type { StepHistory } from './noticesScreen.ts';

export const CONTROLS_STEP = 'chino:controls';

export function isControlsStep(state: unknown): boolean {
  return !!state && typeof state === 'object' && (state as Record<string, unknown>)[CONTROLS_STEP] === true;
}

export interface ControlsHistory {
  /** Whether the step shown is theirs. */
  isStep(): boolean;
  /** Opens them: their step on top of the page's, never two. false while the
   *  step back of closing them is still on its way: then they don't open. */
  open(): boolean;
  /** Closes them: one step back, to the page's own step. */
  close(): void;
  /** Another page's entry was put where theirs was, or on top of it. */
  replaced(): void;
  /** A step back or forward came: true where only the controls came or went,
   *  at the same address. Called once for each popstate, by whoever mounts
   *  the pages (App). */
  popped(): boolean;
}

export function controlsHistory(history: StepHistory, where: () => string): ControlsHistory {
  let shown = { at: where(), step: isControlsStep(history.state) };
  const note = () => {
    shown = { at: where(), step: isControlsStep(history.state) };
  };
  let showing = false;
  let leaving = false;
  const back = () => {
    if (leaving || !isControlsStep(history.state)) return;
    leaving = true;
    history.back();
  };
  // A page loaded on their step shows none.
  back();
  return {
    isStep: () => isControlsStep(history.state),
    open() {
      if (leaving) return false;
      if (!isControlsStep(history.state)) {
        const own = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {};
        history.pushState({ ...own, [CONTROLS_STEP]: true }, '');
        note();
      }
      showing = true;
      return true;
    },
    close() {
      showing = false;
      back();
    },
    replaced() {
      showing = false;
      note();
    },
    popped() {
      leaving = false;
      const was = shown;
      note();
      const only = was.at === shown.at && was.step !== shown.step;
      if (!shown.step) showing = false;
      else if (!showing) back();
      return only;
    },
  };
}

let current: ControlsHistory | null = null;

/** This document's steps of the controls, over the browser's history. */
export function browserControlsHistory(): ControlsHistory {
  current ??= controlsHistory(window.history, () => window.location.pathname + window.location.search);
  return current;
}
