import type { BenchmarkData, ErrorType, GameRecord, MoveAnalysis } from "../types";
import { computeThemeComparisons, type ThemeComparison } from "./benchmark";

// Grobe, offen gelegte Einschätzung, wie leicht ein Fehlertyp im Blitz trainierbar ist
// (1 = schwer, 3 = leicht). Reine Heuristik, kein Messwert – wird so auch angezeigt.
const LEARNABILITY: Record<ErrorType, number> = {
  eigene_figur_eingestellt: 3,
  drohung_uebersehen: 3,
  haengende_figur_nicht_geschlagen: 3,
  kurze_taktik_verpasst: 2.5,
  tiefere_taktik_verpasst: 1.5,
  matt_verpasst: 2,
  matt_zugelassen: 2.5,
  schlechter_abtausch: 1.5,
  eroeffnungsproblem: 2,
  endspielfehler: 1.5,
  positionell_unklar: 1,
};

export const ERROR_LABELS: Record<ErrorType, string> = {
  eigene_figur_eingestellt: "Eigene Figur eingestellt",
  drohung_uebersehen: "Drohung des Gegners übersehen",
  haengende_figur_nicht_geschlagen: "Hängende Figur nicht geschlagen",
  kurze_taktik_verpasst: "Kurze Taktik verpasst",
  tiefere_taktik_verpasst: "Tiefere Taktik verpasst",
  matt_verpasst: "Matt verpasst",
  matt_zugelassen: "Matt zugelassen",
  schlechter_abtausch: "Schlechter Abtausch",
  eroeffnungsproblem: "Eröffnungsproblem",
  endspielfehler: "Endspielfehler",
  positionell_unklar: "Positionell / nicht eindeutig",
};

export interface ErrorTypeStat {
  type: ErrorType;
  count: number;
  totalMovesSeen: number; // Nenner für "pro 100 Züge"
  avgWinProbLoss: number;
  per100Moves: number;
  distanceFactor: number; // 1 = neutral/unbekannt, >1 = nächste Stufe macht das deutlich seltener
  score: number; // Häufigkeit x verlorene Gewinnwahrscheinlichkeit x Lernbarkeit x Abstand zur nächsten Stufe
}

export interface HomeFocusResult {
  stats: ErrorTypeStat[];
  eligibleStats: ErrorTypeStat[]; // stats mit genug Stichprobe (>= MIN_SAMPLE_FOR_FOCUS), für Fokus-Wahl
  mainFocus: ErrorTypeStat | null;
  strength: { phase: string; blundersPer100: number; sampleSize: number } | null;
  sampleSizeWarning: boolean;
  comparisons: ThemeComparison[];
}

const MIN_SAMPLE_FOR_FOCUS = 5;

export function computeHomeFocus(
  moves: MoveAnalysis[],
  games: GameRecord[] = [],
  currentRating: number | null = null,
  benchmark: BenchmarkData | undefined = undefined,
): HomeFocusResult {
  const classified = moves.filter((m) => m.analysisDepth !== null);
  const errorMoves = classified.filter((m) => m.errorType !== null);
  const totalMoves = classified.length;

  const comparisons = computeThemeComparisons(moves, games, currentRating, benchmark);
  const comparisonByType = new Map(comparisons.map((c) => [c.type, c]));

  const byType = new Map<ErrorType, MoveAnalysis[]>();
  for (const m of errorMoves) {
    if (!m.errorType) continue;
    const list = byType.get(m.errorType) ?? [];
    list.push(m);
    byType.set(m.errorType, list);
  }

  const stats: ErrorTypeStat[] = [...byType.entries()].map(([type, list]) => {
    const avgLoss = list.reduce((sum, m) => sum + (m.winProbLoss ?? 0), 0) / list.length;
    const per100 = totalMoves > 0 ? (list.length / totalMoves) * 100 : 0;

    const next = comparisonByType.get(type)?.nextStage;
    const distanceFactor =
      next && per100 > 0 ? 1 + Math.max(0, (per100 - next.per100Moves) / per100) : 1;

    const score = per100 * avgLoss * LEARNABILITY[type] * distanceFactor;
    return {
      type,
      count: list.length,
      totalMovesSeen: totalMoves,
      avgWinProbLoss: avgLoss,
      per100Moves: per100,
      distanceFactor,
      score,
    };
  });
  stats.sort((a, b) => b.score - a.score);

  const eligible = stats.filter((s) => s.count >= MIN_SAMPLE_FOR_FOCUS);
  const mainFocus = eligible[0] ?? null;

  // Stärke: Spielphase mit der niedrigsten groben-Fehler-Rate bei ausreichend Stichprobe.
  const phaseBuckets = new Map<string, { blunders: number; total: number }>();
  for (const m of classified) {
    const phase = m.tags.find((t) => t === "eroeffnung" || t === "mittelspiel" || t === "endspiel");
    if (!phase) continue;
    const bucket = phaseBuckets.get(phase) ?? { blunders: 0, total: 0 };
    bucket.total++;
    if ((m.winProbLoss ?? 0) >= 15) bucket.blunders++;
    phaseBuckets.set(phase, bucket);
  }
  let strength: HomeFocusResult["strength"] = null;
  for (const [phase, b] of phaseBuckets) {
    if (b.total < 20) continue;
    const rate = (b.blunders / b.total) * 100;
    if (!strength || rate < strength.blundersPer100) {
      strength = { phase, blundersPer100: rate, sampleSize: b.total };
    }
  }

  return {
    stats,
    eligibleStats: eligible,
    mainFocus,
    strength,
    sampleSizeWarning: totalMoves < 300,
    comparisons,
  };
}

/**
 * Vorsprung-Thema: 2000er können es deutlich besser, es kommt in meinen Partien vor,
 * und ist jetzt schon lernbar. `excludeType` ist der (ggf. per Fortschritts-Logik
 * eingefrorene) aktuelle Hauptfokus – das Vorsprung-Thema muss sich davon unterscheiden.
 */
export function pickVorsprungTheme(
  eligibleStats: ErrorTypeStat[],
  comparisons: ThemeComparison[],
  excludeType: ErrorType | null,
): (ErrorTypeStat & { comparison: ThemeComparison }) | null {
  const comparisonByType = new Map(comparisons.map((c) => [c.type, c]));
  const candidates = eligibleStats
    .filter((s) => s.type !== excludeType)
    .map((s) => ({ stat: s, comparison: comparisonByType.get(s.type) }))
    .filter(
      (c): c is { stat: ErrorTypeStat; comparison: ThemeComparison } =>
        !!c.comparison?.stage2000 && LEARNABILITY[c.stat.type] >= 2,
    )
    .map((c) => ({ ...c, gap: c.stat.per100Moves - c.comparison.stage2000!.per100Moves }))
    .filter((c) => c.gap > 0)
    .sort((a, b) => b.gap - a.gap);
  return candidates[0] ? { ...candidates[0].stat, comparison: candidates[0].comparison } : null;
}
