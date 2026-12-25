import { getMetaValue, setMetaValue } from "../db";
import type { BenchmarkData, ErrorType, GameRecord, MoveAnalysis } from "../types";

const BENCHMARK_KEY = "benchmarkData";

export async function getBenchmark(): Promise<BenchmarkData | undefined> {
  return getMetaValue<BenchmarkData>(BENCHMARK_KEY);
}

export async function saveBenchmark(data: BenchmarkData): Promise<void> {
  await setMetaValue(BENCHMARK_KEY, data);
}

export interface SimpleStat {
  per100Moves: number;
  avgWinProbLoss: number;
  sampleMoves: number;
}

/**
 * "Erste Version" aus Vorgabe 5: Vergleich mit den eigenen Gegnern, die 50-200 Punkte
 * stärker waren als man selbst zum Zeitpunkt der Partie. Nutzt nur bereits vorhandene
 * Daten (keine zusätzlichen Partien nötig) und dient als Übergangslösung, bis das
 * Vergleichs-Skript eigene Daten für die nächste Stufe liefert.
 */
export function computeStrongerOpponentStats(
  allMoves: MoveAnalysis[],
  games: GameRecord[],
): Partial<Record<ErrorType, SimpleStat>> {
  const gameById = new Map(games.map((g) => [g.id, g]));
  const eligibleGameIds = new Set(
    games
      .filter((g) => {
        if (g.opponentRating === undefined || g.myRatingAfter === undefined) return false;
        const diff = g.opponentRating - g.myRatingAfter;
        return diff >= 50 && diff <= 200;
      })
      .map((g) => g.id),
  );

  const opponentMoves = allMoves.filter((m) => {
    if (!eligibleGameIds.has(m.gameId) || m.analysisDepth === null) return false;
    const g = gameById.get(m.gameId);
    return g && m.mover !== g.myColor; // nur die Züge des (stärkeren) Gegners
  });

  const total = opponentMoves.length;
  const byType = new Map<ErrorType, MoveAnalysis[]>();
  for (const m of opponentMoves) {
    if (!m.errorType) continue;
    const list = byType.get(m.errorType) ?? [];
    list.push(m);
    byType.set(m.errorType, list);
  }

  const out: Partial<Record<ErrorType, SimpleStat>> = {};
  for (const [type, list] of byType) {
    out[type] = {
      per100Moves: total > 0 ? (list.length / total) * 100 : 0,
      avgWinProbLoss: list.reduce((s, m) => s + (m.winProbLoss ?? 0), 0) / list.length,
      sampleMoves: total,
    };
  }
  return out;
}

export interface ThemeComparison {
  type: ErrorType;
  mine: SimpleStat;
  nextStage: (SimpleStat & { samplePlayers: number; source: "benchmark" | "eigene_gegner"; lowSample: boolean }) | null;
  stage2000: (SimpleStat & { samplePlayers: number; lowSample: boolean }) | null;
}

function nearestBand(benchmark: BenchmarkData, targetRating: number) {
  if (benchmark.bands.length === 0) return undefined;
  return benchmark.bands.reduce((best, b) =>
    Math.abs(b.ratingBand - targetRating) < Math.abs(best.ratingBand - targetRating) ? b : best,
  );
}

const RELIABLE_BENCHMARK_MOVES = 150; // darunter trotzdem anzeigen, aber als unsicher markieren
const RELIABLE_OPPONENT_MOVES = 80;

export function computeThemeComparisons(
  myMoves: MoveAnalysis[],
  games: GameRecord[],
  currentRating: number | null,
  benchmark: BenchmarkData | undefined,
): ThemeComparison[] {
  const classified = myMoves.filter((m) => m.analysisDepth !== null);
  const total = classified.length;
  const byType = new Map<ErrorType, MoveAnalysis[]>();
  for (const m of classified) {
    if (!m.errorType) continue;
    const list = byType.get(m.errorType) ?? [];
    list.push(m);
    byType.set(m.errorType, list);
  }

  const strongerOpponentStats = computeStrongerOpponentStats(myMoves, games);
  const level = currentRating ?? games[0]?.myRatingAfter ?? null;
  const nextLevel = level !== null ? Math.ceil((level + 1) / 200) * 200 : null;

  const benchmarkNextBand = benchmark && nextLevel !== null ? nearestBand(benchmark, nextLevel) : undefined;
  const benchmark2000Band = benchmark ? benchmark.bands.find((b) => b.ratingBand === 2000) : undefined;

  return [...byType.entries()].map(([type, list]) => {
    const mine: SimpleStat = {
      per100Moves: total > 0 ? (list.length / total) * 100 : 0,
      avgWinProbLoss: list.reduce((s, m) => s + (m.winProbLoss ?? 0), 0) / list.length,
      sampleMoves: total,
    };

    let nextStage: ThemeComparison["nextStage"] = null;
    const benchStat = benchmarkNextBand?.perType[type];
    if (benchStat && benchmarkNextBand) {
      nextStage = {
        ...benchStat,
        sampleMoves: benchmarkNextBand.sampleMoves,
        samplePlayers: benchmarkNextBand.samplePlayers,
        source: "benchmark",
        lowSample: benchmarkNextBand.sampleMoves < RELIABLE_BENCHMARK_MOVES,
      };
    } else {
      const v1 = strongerOpponentStats[type];
      if (v1) {
        nextStage = { ...v1, samplePlayers: 0, source: "eigene_gegner", lowSample: v1.sampleMoves < RELIABLE_OPPONENT_MOVES };
      }
    }

    let stage2000: ThemeComparison["stage2000"] = null;
    const stat2000 = benchmark2000Band?.perType[type];
    if (stat2000 && benchmark2000Band) {
      stage2000 = {
        ...stat2000,
        sampleMoves: benchmark2000Band.sampleMoves,
        samplePlayers: benchmark2000Band.samplePlayers,
        lowSample: benchmark2000Band.sampleMoves < RELIABLE_BENCHMARK_MOVES,
      };
    }

    return { type, mine, nextStage, stage2000 };
  });
}
