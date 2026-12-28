// Der neue Spielbericht: fasst alle Partien zu höchstens 3 Kernpunkten zusammen, gerankt
// nach tatsächlich verschenkten Partiepunkten (nicht nur Zug-Häufigkeit). Ersetzt die
// ErrorType-Feinauswertung NUR auf der Startseite – progress.ts/blitz.ts/queue.ts nutzen
// weiterhin computeHomeFocus() unverändert für ihre feineren Ansichten.
import type { ErrorType, GameRecord, MoveAnalysis, Pillar, Thresholds } from "../types";
import { PILLAR_ORDER, EARLY_PRIORITY_PILLARS } from "../types";
import { computeGameOutcome, type GameOutcome } from "../analysis/gameOutcome";
import { pillarForErrorType } from "../analysis/pillars";

export const MIN_GAMES_FOR_FOCUS = 20;

const LEARNABILITY: Partial<Record<Pillar, number>> = {
  sicher_ziehen: 3,
  drohung_sehen: 3,
  geschenke_nehmen: 3,
  matt_und_patt: 2.5,
  vorsprung_heimbringen: 2,
  uhr: 2.5,
  guter_start: 2,
  zwingende_zuege: 1.5,
};

export interface PillarStat {
  pillar: Pillar;
  pointsLost: number;
  gamesCount: number;
  per100Moves: number;
  avgWinProbLoss: number;
  exampleGameIds: string[];
}

export interface ReportResult {
  totalGames: number;
  analyzedGames: number;
  pendingGames: number;
  wins: number;
  losses: number;
  draws: number;
  stalemateWithLeadCount: number;
  timeoutWithLeadCount: number;
  pillarStats: PillarStat[]; // nur Pfeiler mit pointsLost > 0, sortiert
  mainFocus: PillarStat | null; // erst ab MIN_GAMES_FOR_FOCUS gesetzt
  sonstigesPoints: number;
  outcomesByGame: Map<string, GameOutcome>;
}

export function computeReport(
  games: GameRecord[],
  myMoves: MoveAnalysis[],
  thresholds: Thresholds,
  currentRating: number | null = null,
): ReportResult {
  const movesByGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    const list = movesByGame.get(m.gameId) ?? [];
    list.push(m);
    movesByGame.set(m.gameId, list);
  }

  const outcomesByGame = new Map<string, GameOutcome>();
  let wins = 0,
    losses = 0,
    draws = 0,
    stalemateWithLeadCount = 0,
    timeoutWithLeadCount = 0,
    pendingGames = 0;

  const pillarAgg = new Map<Pillar, { pointsLost: number; gameIds: string[] }>();
  let sonstigesPoints = 0;

  for (const g of games) {
    const outcome = computeGameOutcome(g, movesByGame.get(g.id) ?? [], thresholds);
    outcomesByGame.set(g.id, outcome);

    if (g.result === "win") wins++;
    else if (g.result === "loss") losses++;
    else draws++;

    if (outcome.tags.includes("patt_mit_vorsprung")) stalemateWithLeadCount++;
    if (outcome.tags.includes("zeit_verloren_mit_vorsprung")) timeoutWithLeadCount++;
    if (outcome.pending) pendingGames++;

    if (outcome.pointsLost === 0) continue;
    if (outcome.pending) continue;

    if (outcome.pillar) {
      const agg = pillarAgg.get(outcome.pillar) ?? { pointsLost: 0, gameIds: [] };
      agg.pointsLost += outcome.pointsLost;
      agg.gameIds.push(g.id);
      pillarAgg.set(outcome.pillar, agg);
    } else {
      sonstigesPoints += outcome.pointsLost;
    }
  }

  // Sekundär-Gewichtung je Pfeiler: Häufigkeit x Ø-Verlust unter den eigenen klassifizierten
  // Zügen, deren ErrorType auf diesen Pfeiler zeigt (für die Reihenfolge bei gleichem Punktverlust).
  const classifiedMoves = myMoves.filter((m) => m.analysisDepth !== null);
  const totalClassified = classifiedMoves.length;
  const errorMovesByPillar = new Map<Pillar, MoveAnalysis[]>();
  for (const m of classifiedMoves) {
    if (!m.errorType) continue;
    const pillar = pillarForErrorType(m.errorType);
    if (!pillar) continue;
    const list = errorMovesByPillar.get(pillar) ?? [];
    list.push(m);
    errorMovesByPillar.set(pillar, list);
  }

  const pillarStats: PillarStat[] = PILLAR_ORDER.filter((p) => pillarAgg.has(p)).map((pillar) => {
    const agg = pillarAgg.get(pillar)!;
    const errMoves = errorMovesByPillar.get(pillar) ?? [];
    const per100Moves = totalClassified > 0 ? (errMoves.length / totalClassified) * 100 : 0;
    const avgWinProbLoss = errMoves.length > 0 ? errMoves.reduce((s, m) => s + (m.winProbLoss ?? 0), 0) / errMoves.length : 0;
    return {
      pillar,
      pointsLost: agg.pointsLost,
      gamesCount: agg.gameIds.length,
      per100Moves,
      avgWinProbLoss,
      exampleGameIds: agg.gameIds,
    };
  });

  const secondaryScore = (s: PillarStat): number => s.per100Moves * s.avgWinProbLoss * (LEARNABILITY[s.pillar] ?? 1.5);
  pillarStats.sort((a, b) => b.pointsLost - a.pointsLost || secondaryScore(b) - secondaryScore(a));

  const analyzedGames = games.length - pendingGames;
  let mainFocus: PillarStat | null = null;
  if (analyzedGames >= MIN_GAMES_FOR_FOCUS && pillarStats.length > 0) {
    const early = currentRating !== null && currentRating < 1000;
    const candidates = early ? pillarStats.filter((s) => EARLY_PRIORITY_PILLARS.includes(s.pillar)) : pillarStats;
    mainFocus = candidates[0] ?? pillarStats[0];
  }

  return {
    totalGames: games.length,
    analyzedGames,
    pendingGames,
    wins,
    losses,
    draws,
    stalemateWithLeadCount,
    timeoutWithLeadCount,
    pillarStats,
    mainFocus,
    sonstigesPoints,
    outcomesByGame,
  };
}

/** Für die "Vorsprung-Thema"-Anzeige: welcher Pfeiler gehört zu einem bestimmten ErrorType. */
export function pillarOfErrorType(type: ErrorType): Pillar | null {
  return pillarForErrorType(type);
}
