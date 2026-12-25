import { describe, it, expect, beforeEach } from "vitest";
import { resetDbForTests, setMetaValue } from "../db";
import { resolveActiveFocus } from "./progress";
import type { ErrorTypeStat } from "./homeStats";
import type { ErrorType, GameRecord, MoveAnalysis, FocusHistoryEntry } from "../types";

beforeEach(async () => {
  await resetDbForTests();
});

function stat(type: ErrorType, count: number, score: number): ErrorTypeStat {
  return { type, count, totalMovesSeen: 1000, avgWinProbLoss: 20, per100Moves: 2, distanceFactor: 1, score };
}

function gamesAndMoves(
  n: number,
  errorIndexes: Set<number>,
  errorType: ErrorType,
): { games: GameRecord[]; moves: MoveAnalysis[] } {
  const games: GameRecord[] = [];
  const moves: MoveAnalysis[] = [];
  for (let i = 0; i < n; i++) {
    const id = `g${i}`;
    games.push({
      id,
      source: "chesscom",
      pgn: "",
      white: "ich",
      black: "gegner",
      myColor: "white",
      result: "win",
      endTime: i, // chronologische Reihenfolge = Index
      rated: true,
      timeClass: "blitz",
      baseSeconds: 180,
      incrementSeconds: 0,
      lostOnTime: false,
      importedAt: 0,
    });
    moves.push({
      gameId: id,
      ply: 0,
      moveNumber: 1,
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
      winProbLoss: null,
      errorType: errorIndexes.has(i) ? errorType : null,
      tags: [],
    });
  }
  return { games, moves };
}

describe("resolveActiveFocus", () => {
  it("legt beim ersten Mal einen neuen Fokus an (bester Kandidat)", async () => {
    const stats = [stat("kurze_taktik_verpasst", 10, 50), stat("eroeffnungsproblem", 8, 30)];
    const { games, moves } = gamesAndMoves(5, new Set(), "kurze_taktik_verpasst");
    const decision = await resolveActiveFocus(stats, moves, games);
    expect(decision.focusType).toBe("kurze_taktik_verpasst");
    expect(decision.gamesSinceStart).toBe(0);
  });

  it("bleibt vor 20 neuen Partien beim alten Fokus, auch wenn ein anderes Thema jetzt höher punktet", async () => {
    const history: FocusHistoryEntry[] = [
      { errorType: "eroeffnungsproblem", startedAt: Date.now() - 1000, startedAtGameCount: 0 },
    ];
    await setMetaValue("focusHistory", history);
    const stats = [stat("kurze_taktik_verpasst", 10, 99), stat("eroeffnungsproblem", 8, 10)];
    const { games, moves } = gamesAndMoves(10, new Set(), "eroeffnungsproblem"); // nur 10 neue Partien
    const decision = await resolveActiveFocus(stats, moves, games);
    expect(decision.focusType).toBe("eroeffnungsproblem");
    expect(decision.gamesSinceStart).toBe(10);
    expect(decision.improved).toBeNull();
  });

  it("wechselt nach mind. 20 Partien bei klarer Verbesserung zu einem neuen Fokus", async () => {
    const history: FocusHistoryEntry[] = [
      { errorType: "eroeffnungsproblem", startedAt: Date.now() - 1000, startedAtGameCount: 10 },
    ];
    await setMetaValue("focusHistory", history);
    // Vorher (Partien 0-9): bei jeder Partie der Fehler. Danach (10-29): nie mehr.
    const { games, moves } = gamesAndMoves(30, new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), "eroeffnungsproblem");
    const stats = [stat("kurze_taktik_verpasst", 10, 99), stat("eroeffnungsproblem", 2, 5)];
    const decision = await resolveActiveFocus(stats, moves, games);
    expect(decision.improved).toBe(true);
    expect(decision.focusType).toBe("kurze_taktik_verpasst");
    expect(decision.gamesSinceStart).toBe(0); // neuer Fokus, Zähler beginnt neu
  });

  it("schlägt nach 40 Partien ohne Verbesserung eine andere Trainingsart vor, Thema bleibt gleich", async () => {
    const history: FocusHistoryEntry[] = [
      { errorType: "eroeffnungsproblem", startedAt: Date.now() - 1000, startedAtGameCount: 5 },
    ];
    await setMetaValue("focusHistory", history);
    // Fehlerrate bleibt über die ganze Zeit konstant hoch -> keine Verbesserung.
    const allErrors = new Set(Array.from({ length: 45 }, (_, i) => i));
    const { games, moves } = gamesAndMoves(45, allErrors, "eroeffnungsproblem");
    const stats = [stat("eroeffnungsproblem", 45, 50)];
    const decision = await resolveActiveFocus(stats, moves, games);
    expect(decision.focusType).toBe("eroeffnungsproblem"); // Thema bleibt
    expect(decision.improved).toBe(false);
    expect(decision.suggestChangeTrainingType).toBe(true);
  });

  it("schlägt vor 40 Partien ohne Verbesserung noch keinen Wechsel der Trainingsart vor", async () => {
    const history: FocusHistoryEntry[] = [
      { errorType: "eroeffnungsproblem", startedAt: Date.now() - 1000, startedAtGameCount: 5 },
    ];
    await setMetaValue("focusHistory", history);
    const allErrors = new Set(Array.from({ length: 25 }, (_, i) => i));
    const { games, moves } = gamesAndMoves(25, allErrors, "eroeffnungsproblem");
    const stats = [stat("eroeffnungsproblem", 25, 50)];
    const decision = await resolveActiveFocus(stats, moves, games);
    expect(decision.improved).toBe(false);
    expect(decision.suggestChangeTrainingType).toBe(false);
  });
});
