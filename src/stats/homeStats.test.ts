import { describe, it, expect } from "vitest";
import { computeHomeFocus, pickVorsprungTheme } from "./homeStats";
import type { ErrorType, MoveAnalysis, BenchmarkData } from "../types";

function makeMoves(n: number, errorType: ErrorType | null, errorCount: number, avgLoss = 20): MoveAnalysis[] {
  const out: MoveAnalysis[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      gameId: "g",
      ply: i,
      moveNumber: i + 1,
      mover: "white",
      san: "e4",
      uci: "e2e4",
      fenBefore: "x",
      fenAfter: "y",
      clockSecondsLeft: null,
      evalBeforeCp: null,
      evalBeforeMate: null,
      evalAfterCp: null,
      evalAfterMate: null,
      bestMoveUci: null,
      bestPv: null,
      multipv: null,
      punishPv: null,
      nodesUsed: null,
      analysisDepth: "deep",
      winProbBefore: null,
      winProbAfter: null,
      winProbLoss: i < errorCount ? avgLoss : 0,
      errorType: i < errorCount && errorType ? errorType : null,
      tags: [],
    });
  }
  return out;
}

describe("computeHomeFocus", () => {
  it("wählt keinen Hauptfokus, wenn kein Fehlertyp die Mindest-Stichprobe erreicht", () => {
    const moves = makeMoves(100, "schlechter_abtausch", 4); // nur 4, Minimum ist 5
    const result = computeHomeFocus(moves);
    expect(result.mainFocus).toBeNull();
    expect(result.eligibleStats).toHaveLength(0);
  });

  it("wählt den Fehlertyp mit genug Stichprobe als Hauptfokus", () => {
    const moves = makeMoves(100, "eigene_figur_eingestellt", 10);
    const result = computeHomeFocus(moves);
    expect(result.mainFocus?.type).toBe("eigene_figur_eingestellt");
    expect(result.mainFocus?.count).toBe(10);
  });

  it("bevorzugt einen häufigeren/teureren Fehler bei der Priorisierung", () => {
    const a = makeMoves(200, "positionell_unklar", 20, 12); // häufig, aber wenig Verlust, schwer lernbar
    const b = makeMoves(200, "eigene_figur_eingestellt", 8, 40); // seltener, aber teuer + leicht lernbar
    const result = computeHomeFocus([...a, ...b]);
    expect(result.mainFocus?.type).toBe("eigene_figur_eingestellt");
  });

  it("sampleSizeWarning ist bei wenig Datenbasis gesetzt", () => {
    expect(computeHomeFocus(makeMoves(50, null, 0)).sampleSizeWarning).toBe(true);
    expect(computeHomeFocus(makeMoves(400, null, 0)).sampleSizeWarning).toBe(false);
  });
});

describe("pickVorsprungTheme", () => {
  it("schlägt kein Thema vor, wenn keine Vergleichsdaten vorhanden sind", () => {
    const moves = makeMoves(100, "haengende_figur_nicht_geschlagen", 10);
    const result = computeHomeFocus(moves);
    expect(pickVorsprungTheme(result.eligibleStats, result.comparisons, null)).toBeNull();
  });

  it("schlägt ein Thema vor, das 2000er deutlich seltener machen, außer dem aktuellen Fokus", () => {
    const moves = makeMoves(100, "haengende_figur_nicht_geschlagen", 10, 30);
    const benchmark: BenchmarkData = {
      version: 1,
      generatedAt: Date.now(),
      myUsername: "x",
      myRatingAtGeneration: 500,
      bands: [
        {
          ratingBand: 2000,
          samplePlayers: 4,
          sampleGames: 10,
          sampleMoves: 400,
          perType: { haengende_figur_nicht_geschlagen: { count: 2, per100Moves: 0.5, avgWinProbLoss: 10 } },
        },
      ],
    };
    const result = computeHomeFocus(moves, [], 500, benchmark);
    const vt = pickVorsprungTheme(result.eligibleStats, result.comparisons, "etwas_anderes" as ErrorType);
    expect(vt?.type).toBe("haengende_figur_nicht_geschlagen");
  });

  it("schließt das aktuell ausgewählte Hauptfokus-Thema als Vorsprung-Thema aus", () => {
    const moves = makeMoves(100, "haengende_figur_nicht_geschlagen", 10, 30);
    const benchmark: BenchmarkData = {
      version: 1,
      generatedAt: Date.now(),
      myUsername: "x",
      myRatingAtGeneration: 500,
      bands: [
        {
          ratingBand: 2000,
          samplePlayers: 4,
          sampleGames: 10,
          sampleMoves: 400,
          perType: { haengende_figur_nicht_geschlagen: { count: 2, per100Moves: 0.5, avgWinProbLoss: 10 } },
        },
      ],
    };
    const result = computeHomeFocus(moves, [], 500, benchmark);
    const vt = pickVorsprungTheme(result.eligibleStats, result.comparisons, "haengende_figur_nicht_geschlagen");
    expect(vt).toBeNull();
  });
});
