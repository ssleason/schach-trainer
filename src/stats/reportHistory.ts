// Pfeiler-Version von progress.ts' resolveActiveFocus: derselbe 20/40-Partien-Mechanismus
// (Vorgabe 10), aber für die 8 Grundpfeiler des neuen Spielberichts statt für ErrorTypes.
// Läuft unter einem eigenen meta-Schlüssel, damit progress.ts/queue.ts (ErrorType-basiert)
// unangetastet bleiben.
import { getMetaValue, setMetaValue } from "../db";
import type { GameRecord, MoveAnalysis, Pillar, TrainingItem, TrainingReview } from "../types";
import { pillarForErrorType } from "../analysis/pillars";
import type { PillarStat } from "./report";

const KEY = "pillarFocusHistory";
const MIN_GAMES_BEFORE_CHANGE = 20;
const GAMES_WITHOUT_IMPROVEMENT_LIMIT = 40;
const IMPROVEMENT_RATIO = 0.75;

interface PillarFocusHistoryEntry {
  pillar: Pillar;
  startedAt: number;
  startedAtGameCount: number;
}

export interface PillarFocusDecision {
  pillar: Pillar | null;
  startedAt: number | null;
  gamesSinceStart: number;
  improved: boolean | null;
  suggestChangeTrainingType: boolean;
}

function analyzedGamesChrono(myMoves: MoveAnalysis[], games: GameRecord[]): GameRecord[] {
  const analyzedGameIds = new Set(myMoves.filter((m) => m.analysisDepth !== null).map((m) => m.gameId));
  return games.filter((g) => analyzedGameIds.has(g.id)).sort((a, b) => a.endTime - b.endTime);
}

function pillarRateForGames(myMoves: MoveAnalysis[], gameIds: Set<string>, pillar: Pillar): number | null {
  const subset = myMoves.filter((m) => gameIds.has(m.gameId) && m.analysisDepth !== null);
  if (subset.length === 0) return null;
  const count = subset.filter((m) => m.errorType && pillarForErrorType(m.errorType) === pillar).length;
  return (count / subset.length) * 100;
}

export async function resolvePillarFocus(
  rankedPillars: PillarStat[],
  myMoves: MoveAnalysis[],
  games: GameRecord[],
): Promise<PillarFocusDecision> {
  const chrono = analyzedGamesChrono(myMoves, games);
  const analyzedGameCount = chrono.length;
  const history = (await getMetaValue<PillarFocusHistoryEntry[]>(KEY)) ?? [];
  const current = history[history.length - 1];
  const topCandidate = rankedPillars[0] ?? null;

  if (!current) {
    if (!topCandidate) {
      return { pillar: null, startedAt: null, gamesSinceStart: 0, improved: null, suggestChangeTrainingType: false };
    }
    const entry: PillarFocusHistoryEntry = {
      pillar: topCandidate.pillar,
      startedAt: Date.now(),
      startedAtGameCount: analyzedGameCount,
    };
    await setMetaValue(KEY, [...history, entry]);
    return { pillar: topCandidate.pillar, startedAt: entry.startedAt, gamesSinceStart: 0, improved: null, suggestChangeTrainingType: false };
  }

  const gamesSinceStart = analyzedGameCount - current.startedAtGameCount;
  if (gamesSinceStart < MIN_GAMES_BEFORE_CHANGE) {
    return { pillar: current.pillar, startedAt: current.startedAt, gamesSinceStart, improved: null, suggestChangeTrainingType: false };
  }

  const beforeIds = new Set(chrono.slice(0, current.startedAtGameCount).map((g) => g.id));
  const afterIds = new Set(chrono.slice(current.startedAtGameCount).map((g) => g.id));
  const beforeRate = pillarRateForGames(myMoves, beforeIds, current.pillar);
  const afterRate = pillarRateForGames(myMoves, afterIds, current.pillar);
  const improved = beforeRate !== null && afterRate !== null && beforeRate > 0 ? afterRate <= beforeRate * IMPROVEMENT_RATIO : null;

  if (improved) {
    const next = rankedPillars.find((s) => s.pillar !== current.pillar) ?? topCandidate;
    if (next && next.pillar !== current.pillar) {
      const entry: PillarFocusHistoryEntry = { pillar: next.pillar, startedAt: Date.now(), startedAtGameCount: analyzedGameCount };
      await setMetaValue(KEY, [...history, entry]);
      return { pillar: next.pillar, startedAt: entry.startedAt, gamesSinceStart: 0, improved: true, suggestChangeTrainingType: false };
    }
  }

  return {
    pillar: current.pillar,
    startedAt: current.startedAt,
    gamesSinceStart,
    improved,
    suggestChangeTrainingType: gamesSinceStart >= GAMES_WITHOUT_IMPROVEMENT_LIMIT && improved === false,
  };
}

// --- Pfeiler-Status-Leiter: Neu -> Verstanden -> Geübt -> In Partien sichtbar besser ---

export type PillarStatusLevel = "neu" | "verstanden" | "geuebt" | "sichtbar_besser";

const GEUEBT_MIN_ATTEMPTS = 10;
const GEUEBT_MIN_RATE = 0.7;

/**
 * Wurde dieser Pfeiler schon einmal zum Fokus und zeigte sich dabei eine echte Verbesserung
 * in neuen Partien? Jeder Verlaufseintrag außer dem letzten wurde nur deshalb durch den
 * nächsten ersetzt, weil resolvePillarFocus für ihn `improved === true` festgestellt hat
 * (siehe oben) – das zählt als Beleg. Für den aktuellen (letzten) Eintrag wird die schon
 * berechnete Entscheidung übernommen statt die Vergleichsrechnung zu wiederholen.
 */
function pillarEverImproved(pillar: Pillar, history: PillarFocusHistoryEntry[], currentDecision: PillarFocusDecision): boolean {
  const pastEntries = history.slice(0, -1);
  if (pastEntries.some((e) => e.pillar === pillar)) return true;
  return currentDecision.pillar === pillar && currentDecision.improved === true;
}

export async function getPillarFocusHistory(): Promise<{ pillar: Pillar }[]> {
  return (await getMetaValue<PillarFocusHistoryEntry[]>(KEY)) ?? [];
}

/**
 * Status eines einzelnen Pfeilers für die Startseite. Lektions-Infos (abgeschlossen? gibt es
 * überhaupt eine?) kommen als Parameter vom Aufrufer (lesson.ts gehört zur UI-Schicht, nicht
 * zu stats/) – hier wird nichts über Lektionen angenommen, was nicht belegt ist.
 */
export function pillarStatus(
  pillar: Pillar,
  items: TrainingItem[],
  reviews: TrainingReview[],
  lessonCompleted: boolean,
  hasLesson: boolean,
  history: { pillar: Pillar }[],
  currentDecision: PillarFocusDecision,
): PillarStatusLevel {
  if (pillarEverImproved(pillar, history as PillarFocusHistoryEntry[], currentDecision)) return "sichtbar_besser";

  const itemIdsForPillar = new Set(
    items.filter((it) => it.errorType && pillarForErrorType(it.errorType) === pillar).map((it) => it.id),
  );
  const relevantReviews = reviews.filter((r) => itemIdsForPillar.has(r.itemId));
  const totalAttempts = relevantReviews.reduce((sum, r) => sum + r.history.length, 0);
  const correctAttempts = relevantReviews.reduce((sum, r) => sum + r.history.filter((h) => h.correct).length, 0);

  if (totalAttempts >= GEUEBT_MIN_ATTEMPTS && correctAttempts / totalAttempts >= GEUEBT_MIN_RATE) return "geuebt";
  if (lessonCompleted || (!hasLesson && totalAttempts >= 1)) return "verstanden";
  return "neu";
}
