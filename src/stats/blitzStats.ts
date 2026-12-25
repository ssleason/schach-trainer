import type { ErrorType, GameRecord, MoveAnalysis } from "../types";

export interface PhaseTimeStat {
  phase: string;
  avgSecondsPerMove: number;
  sampleMoves: number;
}

function timeSpent(prev: MoveAnalysis | undefined, m: MoveAnalysis): number | null {
  if (!prev || prev.clockSecondsLeft === null || m.clockSecondsLeft === null) return null;
  const spent = prev.clockSecondsLeft - m.clockSecondsLeft;
  return spent >= 0 ? spent : null;
}

/** Zeitverbrauch je Partiephase (grober Schnitt, Inkrement wird nicht separat herausgerechnet). */
export function computeTimePerPhase(myMoves: MoveAnalysis[]): PhaseTimeStat[] {
  const byGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    const list = byGame.get(m.gameId) ?? [];
    list.push(m);
    byGame.set(m.gameId, list);
  }
  const buckets = new Map<string, { total: number; count: number }>();
  for (const list of byGame.values()) {
    list.sort((a, b) => a.ply - b.ply);
    for (let i = 0; i < list.length; i++) {
      const spent = timeSpent(list[i - 1], list[i]);
      if (spent === null) continue;
      const phase = list[i].tags.find((t) => t === "eroeffnung" || t === "mittelspiel" || t === "endspiel") ?? "mittelspiel";
      const b = buckets.get(phase) ?? { total: 0, count: 0 };
      b.total += spent;
      b.count++;
      buckets.set(phase, b);
    }
  }
  return [...buckets.entries()].map(([phase, b]) => ({
    phase,
    avgSecondsPerMove: b.count > 0 ? b.total / b.count : 0,
    sampleMoves: b.count,
  }));
}

export interface LongThinkMove {
  gameId: string;
  ply: number;
  secondsSpent: number;
  phaseAverage: number;
}

/** Lange Denkzeit bei Zügen, die im Nachhinein keine echten Fehler waren (= "einfach"). */
export function findLongThinksOnSimpleMoves(myMoves: MoveAnalysis[], factor = 2.5): LongThinkMove[] {
  const phaseStats = new Map(computeTimePerPhase(myMoves).map((p) => [p.phase, p.avgSecondsPerMove]));
  const byGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    const list = byGame.get(m.gameId) ?? [];
    list.push(m);
    byGame.set(m.gameId, list);
  }
  const out: LongThinkMove[] = [];
  for (const list of byGame.values()) {
    list.sort((a, b) => a.ply - b.ply);
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m.analysisDepth === null || (m.winProbLoss ?? 0) >= 5) continue; // nur "einfache", nicht fehlerhafte Züge
      const spent = timeSpent(list[i - 1], m);
      if (spent === null) continue;
      const phase = m.tags.find((t) => t === "eroeffnung" || t === "mittelspiel" || t === "endspiel") ?? "mittelspiel";
      const avg = phaseStats.get(phase) ?? 0;
      if (avg > 0 && spent > avg * factor && spent >= 10) {
        out.push({ gameId: m.gameId, ply: m.ply, secondsSpent: spent, phaseAverage: avg });
      }
    }
  }
  return out;
}

export interface TimeLossGame {
  gameId: string;
  winProbBeforeEnd: number | null;
}

/** Partien, die wegen Zeitüberschreitung verloren gingen, obwohl die Stellung gut war. */
export function findTimeLossesInGoodPosition(myMoves: MoveAnalysis[], games: GameRecord[]): TimeLossGame[] {
  const byGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    const list = byGame.get(m.gameId) ?? [];
    list.push(m);
    byGame.set(m.gameId, list);
  }
  const out: TimeLossGame[] = [];
  for (const g of games) {
    if (!g.lostOnTime) continue;
    const list = byGame.get(g.id);
    if (!list || list.length === 0) continue;
    list.sort((a, b) => a.ply - b.ply);
    const last = list[list.length - 1];
    if (last.analysisDepth === null) continue;
    if ((last.winProbAfter ?? 0) >= 60) {
      out.push({ gameId: g.id, winProbBeforeEnd: last.winProbAfter });
    }
  }
  return out;
}

export interface TimeControlComparison {
  baseSeconds: number;
  per100Moves: number;
  sampleMoves: number;
  topErrorType: ErrorType | null;
}

/** Vergleich 3 vs. 5 Minuten: grobe Fehlerrate je Bedenkzeit. */
export function compareTimeControls(myMoves: MoveAnalysis[], games: GameRecord[]): TimeControlComparison[] {
  const baseByGame = new Map(games.map((g) => [g.id, g.baseSeconds]));
  const byBase = new Map<number, MoveAnalysis[]>();
  for (const m of myMoves) {
    if (m.analysisDepth === null) continue;
    const base = baseByGame.get(m.gameId);
    if (base === undefined) continue;
    const list = byBase.get(base) ?? [];
    list.push(m);
    byBase.set(base, list);
  }
  return [...byBase.entries()].map(([base, list]) => {
    const errors = list.filter((m) => m.errorType !== null);
    const counts = new Map<ErrorType, number>();
    for (const m of errors) counts.set(m.errorType!, (counts.get(m.errorType!) ?? 0) + 1);
    let topType: ErrorType | null = null;
    let topCount = 0;
    for (const [type, count] of counts) {
      if (count > topCount) {
        topCount = count;
        topType = type;
      }
    }
    return {
      baseSeconds: base,
      per100Moves: list.length > 0 ? (errors.length / list.length) * 100 : 0,
      sampleMoves: list.length,
      topErrorType: topType,
    };
  });
}
