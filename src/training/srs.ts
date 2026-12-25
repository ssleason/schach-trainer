import type { SrsState } from "../types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function newSrsState(): SrsState {
  return { dueAt: Date.now(), intervalDays: 0, ease: 2.3, reps: 0, lapses: 0 };
}

/** Vereinfachtes SM-2: bei richtig wachsen die Abstände, bei falsch zurück auf "bald wieder". */
export function applySrsAnswer(state: SrsState, correct: boolean): SrsState {
  const now = Date.now();
  if (!correct) {
    return {
      dueAt: now + 10 * 60 * 1000, // in 10 Minuten (gleiche Sitzung) erneut
      intervalDays: 0,
      ease: Math.max(1.3, state.ease - 0.2),
      reps: 0,
      lapses: state.lapses + 1,
    };
  }
  const reps = state.reps + 1;
  const ease = Math.min(2.8, state.ease + 0.1);
  let intervalDays: number;
  if (reps === 1) intervalDays = 1;
  else if (reps === 2) intervalDays = 3;
  else intervalDays = Math.round(state.intervalDays * ease);
  return {
    dueAt: now + intervalDays * MS_PER_DAY,
    intervalDays,
    ease,
    reps,
    lapses: state.lapses,
  };
}

export function isDue(state: SrsState): boolean {
  return state.dueAt <= Date.now();
}
