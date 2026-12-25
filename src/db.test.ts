import { describe, it, expect, beforeEach } from "vitest";
import {
  resetDbForTests,
  saveGame,
  getGame,
  listGames,
  gameExists,
  saveMoves,
  getMoves,
  getMyMoves,
  getThresholds,
  saveThresholds,
  getMetaValue,
  setMetaValue,
  exportBackup,
  importBackup,
} from "./db";
import { DEFAULT_THRESHOLDS, type GameRecord, type MoveAnalysis } from "./types";

function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: "game1",
    source: "chesscom",
    pgn: "",
    white: "ich",
    black: "gegner",
    myColor: "white",
    result: "win",
    endTime: 1000,
    rated: true,
    timeClass: "blitz",
    baseSeconds: 180,
    incrementSeconds: 0,
    lostOnTime: false,
    importedAt: Date.now(),
    ...overrides,
  };
}

function makeMove(gameId: string, ply: number, mover: "white" | "black", overrides: Partial<MoveAnalysis> = {}): MoveAnalysis {
  return {
    gameId,
    ply,
    moveNumber: Math.floor(ply / 2) + 1,
    mover,
    san: "e4",
    uci: "e2e4",
    fenBefore: "startpos",
    fenAfter: "afterpos",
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
    analysisDepth: null,
    winProbBefore: null,
    winProbAfter: null,
    winProbLoss: null,
    errorType: null,
    tags: [],
    ...overrides,
  };
}

beforeEach(async () => {
  await resetDbForTests();
});

describe("Partien- und Zug-CRUD", () => {
  it("speichert und liest eine Partie", async () => {
    await saveGame(makeGame());
    const g = await getGame("game1");
    expect(g?.white).toBe("ich");
    expect(await gameExists("game1")).toBe(true);
    expect(await gameExists("unbekannt")).toBe(false);
  });

  it("listGames sortiert absteigend nach Endzeit (neueste zuerst)", async () => {
    await saveGame(makeGame({ id: "a", endTime: 100 }));
    await saveGame(makeGame({ id: "b", endTime: 300 }));
    await saveGame(makeGame({ id: "c", endTime: 200 }));
    const games = await listGames();
    expect(games.map((g) => g.id)).toEqual(["b", "c", "a"]);
  });

  it("getMyMoves gibt nur die Züge der eigenen Farbe zurück", async () => {
    await saveGame(makeGame({ id: "g1", myColor: "white" }));
    await saveMoves([
      makeMove("g1", 0, "white"),
      makeMove("g1", 1, "black"),
      makeMove("g1", 2, "white"),
    ]);
    const mine = await getMyMoves();
    expect(mine).toHaveLength(2);
    expect(mine.every((m) => m.mover === "white")).toBe(true);
  });

  it("getMoves sortiert nach ply", async () => {
    await saveGame(makeGame({ id: "g2" }));
    await saveMoves([makeMove("g2", 2, "white"), makeMove("g2", 0, "white"), makeMove("g2", 1, "black")]);
    const moves = await getMoves("g2");
    expect(moves.map((m) => m.ply)).toEqual([0, 1, 2]);
  });
});

describe("Schwellenwerte", () => {
  it("liefert Standardwerte, wenn nichts gespeichert ist", async () => {
    expect(await getThresholds()).toEqual(DEFAULT_THRESHOLDS);
  });

  it("speichert geänderte Schwellenwerte", async () => {
    await saveThresholds({ ...DEFAULT_THRESHOLDS, mistakePp: 15 });
    expect((await getThresholds()).mistakePp).toBe(15);
  });
});

describe("Backup Export/Import", () => {
  it("stellt Partien, Metadaten und Trainingsstand nach einem Reset wieder her", async () => {
    await saveGame(makeGame());
    await saveMoves([makeMove("game1", 0, "white")]);
    await setMetaValue("currentBlitzRating", 777);

    const backup = await exportBackup();
    expect(backup.version).toBe(2);
    expect(backup.meta.currentBlitzRating).toBe(777);

    await resetDbForTests();
    expect(await getGame("game1")).toBeUndefined();

    await importBackup(backup);
    expect((await getGame("game1"))?.id).toBe("game1");
    expect(await getMetaValue("currentBlitzRating")).toBe(777);
    expect((await getMoves("game1"))[0]?.san).toBe("e4");
  });
});
