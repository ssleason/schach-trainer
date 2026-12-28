import { describe, it, expect } from "vitest";
import { computeReport, MIN_GAMES_FOR_FOCUS } from "./report";
import { DEFAULT_THRESHOLDS } from "../types";
import type { GameRecord, MoveAnalysis } from "../types";

const CHECKMATE_PGN = `[Result "0-1"]\n[Termination "opp won by checkmate"]\n\n1. e4 e5 0-1`;

function g(id: string, result: GameRecord["result"]): GameRecord {
  return {
    id,
    source: "pgn",
    pgn: CHECKMATE_PGN,
    white: "me",
    black: "opp",
    myColor: "white",
    result,
    endTime: 0,
    rated: true,
    timeClass: "blitz",
    baseSeconds: 300,
    incrementSeconds: 0,
    lostOnTime: false,
    importedAt: 0,
  };
}

function move(gameId: string, ply: number, errorType: MoveAnalysis["errorType"], winProbLoss: number): MoveAnalysis {
  return {
    gameId,
    ply,
    moveNumber: 1,
    mover: "white",
    san: "x",
    uci: "e2e4",
    fenBefore: "f",
    fenAfter: "f",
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
    winProbBefore: 50,
    winProbAfter: 50 - winProbLoss,
    winProbLoss,
    errorType,
    tags: [],
  };
}

describe("computeReport", () => {
  it("setzt keinen Hauptfokus, solange weniger als 20 Partien analysiert sind", () => {
    const games = [g("1", "loss")];
    const moves = [move("1", 0, "drohung_uebersehen", 20)];
    const r = computeReport(games, moves, DEFAULT_THRESHOLDS);
    expect(r.mainFocus).toBeNull();
    expect(r.analyzedGames).toBe(1);
  });

  it("setzt einen Hauptfokus ab 20 analysierten Partien, nach verschenkten Punkten gerankt", () => {
    const games: GameRecord[] = [];
    const moves: MoveAnalysis[] = [];
    // 15 Niederlagen durch "drohung_uebersehen", 5 durch "eigene_figur_eingestellt"
    for (let i = 0; i < 15; i++) {
      games.push(g(`d${i}`, "loss"));
      moves.push(move(`d${i}`, 0, "drohung_uebersehen", 20));
    }
    for (let i = 0; i < 5; i++) {
      games.push(g(`e${i}`, "loss"));
      moves.push(move(`e${i}`, 0, "eigene_figur_eingestellt", 20));
    }
    const r = computeReport(games, moves, DEFAULT_THRESHOLDS);
    expect(r.analyzedGames).toBe(MIN_GAMES_FOR_FOCUS);
    expect(r.mainFocus?.pillar).toBe("drohung_sehen");
    expect(r.mainFocus?.pointsLost).toBe(15);
  });

  it("zählt Partien ohne eindeutigen Hauptgrund als 'Sonstiges', nicht als Pfeiler", () => {
    const games = Array.from({ length: 20 }, (_, i) => g(`s${i}`, "loss"));
    const moves = games.map((game) => move(game.id, 0, null, 2)); // kein grober Fehler erkennbar
    const r = computeReport(games, moves, DEFAULT_THRESHOLDS);
    expect(r.sonstigesPoints).toBe(20);
    expect(r.pillarStats).toHaveLength(0);
  });

  it("zählt Partien ohne jede Analyse als wartend, nicht als 'Sonstiges'", () => {
    const games = [g("p1", "loss")];
    const r = computeReport(games, [], DEFAULT_THRESHOLDS);
    expect(r.pendingGames).toBe(1);
    expect(r.sonstigesPoints).toBe(0);
    expect(r.analyzedGames).toBe(0);
  });
});
