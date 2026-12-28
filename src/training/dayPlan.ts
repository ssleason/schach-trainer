// Baut aus den vorhandenen Bausteinen (Wiederholung, Fokus-Übung, Partie-Rückblick,
// gemischte Aufgaben, Vorsatz) einen festen Tagesablauf statt einer freien Aufgabenliste.
// Fehlt ein Baustein, wird er übersprungen – nichts wird erzwungen oder erfunden.
import { listGames, getMyMoves, getMetaValue, setMetaValue } from "../db";
import { dueEntries, packIntoBudget, type QueueEntry } from "./queue";
import { pillarOfErrorType } from "../stats/report";
import type { GameRecord, Pillar } from "../types";

const REVIEWED_GAMES_KEY = "reviewedGameIds";

export type DayPlanStep =
  | { kind: "queue"; label: string; queue: QueueEntry[]; useBlitzGate?: boolean }
  | { kind: "lesson_link"; label: string; pillar: Pillar }
  | { kind: "game_review_link"; label: string; gameId: string }
  | { kind: "vorsatz"; label: string };

export interface DayPlanOptions {
  minutes: 10 | 20 | 30;
  focusPillar: Pillar | null;
  lessonAvailableAndIncomplete: boolean;
}

// Anteile aus der Vorgabe (5/12/7/5/1 Minuten bei einer vollen 30-Minuten-Sitzung),
// proportional auf die gewählte Gesamtzeit skaliert.
const SHARE = { repeat: 5, focus: 12, review: 7, mixed: 5, vorsatz: 1 };
const SHARE_TOTAL = SHARE.repeat + SHARE.focus + SHARE.review + SHARE.mixed + SHARE.vorsatz;

function secondsFor(share: number, totalMinutes: number): number {
  return Math.round((share / SHARE_TOTAL) * totalMinutes * 60);
}

export async function getReviewedGameIds(): Promise<Set<string>> {
  const ids = await getMetaValue<string[]>(REVIEWED_GAMES_KEY);
  return new Set(ids ?? []);
}

export async function markGameReviewed(gameId: string): Promise<void> {
  const ids = await getReviewedGameIds();
  ids.add(gameId);
  await setMetaValue(REVIEWED_GAMES_KEY, [...ids]);
}

export function pickFreshGameForReview(
  games: GameRecord[],
  analyzedGameIds: Set<string>,
  reviewedIds: Set<string>,
): GameRecord | null {
  const candidates = games
    .filter((g) => analyzedGameIds.has(g.id) && !reviewedIds.has(g.id))
    .sort((a, b) => b.endTime - a.endTime);
  return candidates[0] ?? null;
}

export function lastTwoGamesLost(games: GameRecord[]): boolean {
  const chrono = [...games].sort((a, b) => b.endTime - a.endTime);
  return chrono.length >= 2 && chrono[0].result === "loss" && chrono[1].result === "loss";
}

export async function buildDayPlan(opts: DayPlanOptions): Promise<DayPlanStep[]> {
  const [games, myMoves, entries, reviewedIds] = await Promise.all([
    listGames(),
    getMyMoves(),
    dueEntries(),
    getReviewedGameIds(),
  ]);
  const analyzedGameIds = new Set(myMoves.filter((m) => m.analysisDepth !== null).map((m) => m.gameId));

  const steps: DayPlanStep[] = [];
  const usedIds = new Set<string>();

  // 1. Wiederholung fälliger eigener Stellungen.
  const repeatQueue = packIntoBudget(entries, secondsFor(SHARE.repeat, opts.minutes));
  repeatQueue.forEach((e) => usedIds.add(e.item.id));
  if (repeatQueue.length > 0) steps.push({ kind: "queue", label: "Wiederholung", queue: repeatQueue });

  // 2. Lektion oder Übung zum aktuellen Hauptfokus.
  if (opts.focusPillar) {
    if (opts.lessonAvailableAndIncomplete) {
      steps.push({ kind: "lesson_link", label: "Lektion zu deinem aktuellen Fokus", pillar: opts.focusPillar });
    } else {
      const focusCandidates = entries.filter(
        (e) => !usedIds.has(e.item.id) && e.item.errorType && pillarOfErrorType(e.item.errorType) === opts.focusPillar,
      );
      const focusQueue = packIntoBudget(focusCandidates, secondsFor(SHARE.focus, opts.minutes));
      focusQueue.forEach((e) => usedIds.add(e.item.id));
      if (focusQueue.length > 0) {
        steps.push({ kind: "queue", label: "Übung zu deinem aktuellen Fokus", queue: focusQueue });
      }
    }
  }

  // 3. Rückblick auf eine frische, noch nicht angesehene Partie.
  const freshGame = pickFreshGameForReview(games, analyzedGameIds, reviewedIds);
  if (freshGame) {
    steps.push({ kind: "game_review_link", label: "Rückblick auf eine frische Partie", gameId: freshGame.id });
  }

  // 4. Gemischte Aufgaben aus allen Pfeilern.
  const mixedCandidates = entries.filter((e) => !usedIds.has(e.item.id));
  const mixedQueue = packIntoBudget(mixedCandidates, secondsFor(SHARE.mixed, opts.minutes));
  mixedQueue.forEach((e) => usedIds.add(e.item.id));
  if (mixedQueue.length > 0) {
    steps.push({ kind: "queue", label: "Gemischt aus allen Themen", queue: mixedQueue, useBlitzGate: true });
  }

  // 5. Vorsatz für die nächste Partie.
  steps.push({ kind: "vorsatz", label: "Dein Vorsatz" });

  // Nach 2 Niederlagen in Folge: Rückblick vorziehen statt an Position 3 zu belassen.
  if (lastTwoGamesLost(games)) {
    const idx = steps.findIndex((s) => s.kind === "game_review_link");
    if (idx > 0) {
      const [reviewStep] = steps.splice(idx, 1);
      steps.unshift({
        ...reviewStep,
        label: "Die letzten 2 Partien gingen verloren – erst ein Rückblick, bevor es weitergeht?",
      });
    }
  }

  return steps;
}
