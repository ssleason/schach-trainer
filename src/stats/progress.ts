import { getMetaValue, setMetaValue } from "../db";
import type { ErrorType, FocusHistoryEntry, GameRecord, MoveAnalysis } from "../types";
import type { ErrorTypeStat } from "./homeStats";

const FOCUS_HISTORY_KEY = "focusHistory";
const MIN_GAMES_BEFORE_CHANGE = 20;
const GAMES_WITHOUT_IMPROVEMENT_LIMIT = 40;
const IMPROVEMENT_RATIO = 0.75; // "nachher" muss höchstens 75% der "vorher"-Fehlerrate sein

export async function getFocusHistory(): Promise<FocusHistoryEntry[]> {
  return (await getMetaValue<FocusHistoryEntry[]>(FOCUS_HISTORY_KEY)) ?? [];
}

export interface FocusDecision {
  focusType: ErrorType | null;
  startedAt: number | null;
  gamesSinceStart: number;
  improved: boolean | null; // null = noch nicht beurteilbar (zu wenige neue Partien)
  suggestChangeTrainingType: boolean;
}

function analyzedGamesChrono(myMoves: MoveAnalysis[], games: GameRecord[]): GameRecord[] {
  const analyzedGameIds = new Set(myMoves.filter((m) => m.analysisDepth !== null).map((m) => m.gameId));
  return games.filter((g) => analyzedGameIds.has(g.id)).sort((a, b) => a.endTime - b.endTime);
}

function errorRateForGames(myMoves: MoveAnalysis[], gameIds: Set<string>, type: ErrorType): number | null {
  const subset = myMoves.filter((m) => gameIds.has(m.gameId) && m.analysisDepth !== null);
  if (subset.length === 0) return null;
  const errCount = subset.filter((m) => m.errorType === type).length;
  return (errCount / subset.length) * 100;
}

/**
 * Bestimmt den aktuell "eingefrorenen" Hauptfokus gemäß Vorgabe 10: ein neuer Fokus wird
 * erst nach mindestens 20 neuen Partien UND klarer Verbesserung vorgeschlagen. Schwankungen
 * zählen nicht als Fortschritt. Nach 40 Partien ohne Verbesserung wird eine andere
 * Trainingsart vorgeschlagen (nicht zwangsläufig ein anderes Thema).
 */
export async function resolveActiveFocus(
  rankedStats: ErrorTypeStat[],
  myMoves: MoveAnalysis[],
  games: GameRecord[],
): Promise<FocusDecision> {
  const chrono = analyzedGamesChrono(myMoves, games);
  const analyzedGameCount = chrono.length;
  const history = (await getMetaValue<FocusHistoryEntry[]>(FOCUS_HISTORY_KEY)) ?? [];
  const current = history[history.length - 1];
  const topCandidate = rankedStats[0] ?? null;

  if (!current) {
    if (!topCandidate) {
      return { focusType: null, startedAt: null, gamesSinceStart: 0, improved: null, suggestChangeTrainingType: false };
    }
    const entry: FocusHistoryEntry = { errorType: topCandidate.type, startedAt: Date.now(), startedAtGameCount: analyzedGameCount };
    await setMetaValue(FOCUS_HISTORY_KEY, [...history, entry]);
    return { focusType: topCandidate.type, startedAt: entry.startedAt, gamesSinceStart: 0, improved: null, suggestChangeTrainingType: false };
  }

  const gamesSinceStart = analyzedGameCount - current.startedAtGameCount;

  if (gamesSinceStart < MIN_GAMES_BEFORE_CHANGE) {
    return {
      focusType: current.errorType,
      startedAt: current.startedAt,
      gamesSinceStart,
      improved: null,
      suggestChangeTrainingType: false,
    };
  }

  const beforeIds = new Set(chrono.slice(0, current.startedAtGameCount).map((g) => g.id));
  const afterIds = new Set(chrono.slice(current.startedAtGameCount).map((g) => g.id));
  const beforeRate = errorRateForGames(myMoves, beforeIds, current.errorType);
  const afterRate = errorRateForGames(myMoves, afterIds, current.errorType);
  const improved =
    beforeRate !== null && afterRate !== null && beforeRate > 0 ? afterRate <= beforeRate * IMPROVEMENT_RATIO : null;

  if (improved) {
    const next = rankedStats.find((s) => s.type !== current.errorType) ?? topCandidate;
    if (next && next.type !== current.errorType) {
      const entry: FocusHistoryEntry = { errorType: next.type, startedAt: Date.now(), startedAtGameCount: analyzedGameCount };
      await setMetaValue(FOCUS_HISTORY_KEY, [...history, entry]);
      return { focusType: next.type, startedAt: entry.startedAt, gamesSinceStart: 0, improved: true, suggestChangeTrainingType: false };
    }
  }

  return {
    focusType: current.errorType,
    startedAt: current.startedAt,
    gamesSinceStart,
    improved,
    suggestChangeTrainingType: gamesSinceStart >= GAMES_WITHOUT_IMPROVEMENT_LIMIT && improved === false,
  };
}

export interface FocusBeforeAfter {
  beforeRate: number | null;
  afterRate: number | null;
  beforeMoves: number;
  afterMoves: number;
}

/** Fehlerrate für den aktuellen Fokus-Typ, aufgeteilt in "vor" und "seit" Fokus-Beginn. */
export function computeFocusBeforeAfter(
  myMoves: MoveAnalysis[],
  games: GameRecord[],
  focusType: ErrorType,
  startedAtGameCount: number,
): FocusBeforeAfter {
  const chrono = analyzedGamesChrono(myMoves, games);
  const beforeIds = new Set(chrono.slice(0, startedAtGameCount).map((g) => g.id));
  const afterIds = new Set(chrono.slice(startedAtGameCount).map((g) => g.id));
  const beforeSubset = myMoves.filter((m) => beforeIds.has(m.gameId) && m.analysisDepth !== null);
  const afterSubset = myMoves.filter((m) => afterIds.has(m.gameId) && m.analysisDepth !== null);
  return {
    beforeRate: errorRateForGames(myMoves, beforeIds, focusType),
    afterRate: errorRateForGames(myMoves, afterIds, focusType),
    beforeMoves: beforeSubset.length,
    afterMoves: afterSubset.length,
  };
}

export interface TimeSeriesBucket {
  gamesUpTo: number;
  perType: Partial<Record<ErrorType, number>>; // Fehler pro 100 Züge in diesem Abschnitt
  movesInBucket: number;
}

/** Fehlerrate je Typ pro 100 Züge, in Blöcken von `bucketSize` Partien, zeitlich sortiert. */
export function computeErrorRateTimeSeries(
  myMoves: MoveAnalysis[],
  games: GameRecord[],
  bucketSize = 10,
): TimeSeriesBucket[] {
  const chrono = analyzedGamesChrono(myMoves, games);
  const buckets: TimeSeriesBucket[] = [];
  for (let i = 0; i < chrono.length; i += bucketSize) {
    const slice = chrono.slice(i, i + bucketSize);
    const ids = new Set(slice.map((g) => g.id));
    const subset = myMoves.filter((m) => ids.has(m.gameId) && m.analysisDepth !== null);
    const perType: Partial<Record<ErrorType, number>> = {};
    const counts = new Map<ErrorType, number>();
    for (const m of subset) {
      if (!m.errorType) continue;
      counts.set(m.errorType, (counts.get(m.errorType) ?? 0) + 1);
    }
    for (const [type, count] of counts) {
      perType[type] = subset.length > 0 ? (count / subset.length) * 100 : 0;
    }
    buckets.push({ gamesUpTo: Math.min(i + bucketSize, chrono.length), perType, movesInBucket: subset.length });
  }
  return buckets;
}
