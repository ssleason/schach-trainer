import { describe, it, expect } from "vitest";
import { computeGameOutcome } from "./gameOutcome";
import { DEFAULT_THRESHOLDS } from "../types";
import type { GameRecord, MoveAnalysis } from "../types";

function baseGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: "g1",
    source: "pgn",
    pgn: "",
    white: "me",
    black: "opp",
    myColor: "white",
    result: "loss",
    endTime: 0,
    rated: true,
    timeClass: "blitz",
    baseSeconds: 300,
    incrementSeconds: 0,
    lostOnTime: false,
    importedAt: 0,
    ...overrides,
  };
}

function move(overrides: Partial<MoveAnalysis>): MoveAnalysis {
  return {
    gameId: "g1",
    ply: 0,
    moveNumber: 1,
    mover: "white",
    san: "e4",
    uci: "e2e4",
    fenBefore: "start",
    fenAfter: "after",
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
    winProbAfter: 50,
    winProbLoss: 0,
    errorType: null,
    tags: [],
    ...overrides,
  };
}

const CHECKMATE_PGN = `[Result "0-1"]\n[Termination "opp won by checkmate"]\n\n1. e4 e5 0-1`;
const TIMEOUT_PGN = `[Result "0-1"]\n[Termination "opp won on time"]\n\n1. e4 e5 0-1`;
const STALEMATE_PGN = `[Result "1/2-1/2"]\n[Termination "Game drawn by stalemate"]\n\n1. e4 e5 1/2-1/2`;

describe("computeGameOutcome", () => {
  it("ordnet gewonnenen Partien nie einen Pfeiler zu (0 verschenkte Punkte)", () => {
    const out = computeGameOutcome(baseGame({ result: "win", pgn: CHECKMATE_PGN }), [], DEFAULT_THRESHOLDS);
    expect(out.pointsLost).toBe(0);
    expect(out.pillar).toBeNull();
  });

  it("Patt zählt als 0,5 verschenkte Punkte und immer als 'Matt und Patt'", () => {
    const out = computeGameOutcome(baseGame({ result: "draw", pgn: STALEMATE_PGN }), [], DEFAULT_THRESHOLDS);
    expect(out.pointsLost).toBe(0.5);
    expect(out.pillar).toBe("matt_und_patt");
  });

  it("Zeitniederlage zählt als 1 verschenkter Punkt und als Pfeiler 'Die Uhr'", () => {
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: TIMEOUT_PGN }), [], DEFAULT_THRESHOLDS);
    expect(out.pointsLost).toBe(1);
    expect(out.pillar).toBe("uhr");
    expect(out.tags).toContain("zeit_ueberschritten");
  });

  it("noch nicht analysierte Niederlage bleibt 'pending' statt falsch zugeordnet zu werden", () => {
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: CHECKMATE_PGN }), [], DEFAULT_THRESHOLDS);
    expect(out.pending).toBe(true);
    expect(out.pillar).toBeNull();
  });

  it("Matt zugelassen hat Vorrang vor anderen Fehlern derselben Partie", () => {
    const moves = [
      move({ ply: 2, errorType: "eigene_figur_eingestellt", winProbLoss: 20 }),
      move({ ply: 4, errorType: "matt_zugelassen", winProbLoss: 30 }),
    ];
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: CHECKMATE_PGN }), moves, DEFAULT_THRESHOLDS);
    expect(out.pillar).toBe("matt_und_patt");
    expect(out.decisiveMove?.ply).toBe(4);
  });

  it("verspielter Vorsprung hat Vorrang vor einem generischen groben Fehler", () => {
    const moves = [
      move({ ply: 2, errorType: "schlechter_abtausch", winProbLoss: 20 }),
      move({ ply: 10, errorType: "haengende_figur_nicht_geschlagen", winProbLoss: 18, tags: ["vorteil_verspielt"] }),
    ];
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: CHECKMATE_PGN }), moves, DEFAULT_THRESHOLDS);
    expect(out.pillar).toBe("vorsprung_heimbringen");
  });

  it("einzelner grober Fehler ohne Matt/Vorsprung wird über seinen ErrorType einem Pfeiler zugeordnet", () => {
    const moves = [move({ ply: 6, errorType: "drohung_uebersehen", winProbLoss: 25 })];
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: CHECKMATE_PGN }), moves, DEFAULT_THRESHOLDS);
    expect(out.pillar).toBe("drohung_sehen");
    expect(out.tags).toContain("verloren_grober_fehler");
  });

  it("ohne erkennbaren groben Fehler gilt die Partie als 'langsam überspielt' (Sonstiges)", () => {
    const moves = [move({ ply: 6, errorType: null, winProbLoss: 3 })];
    const out = computeGameOutcome(baseGame({ result: "loss", pgn: CHECKMATE_PGN }), moves, DEFAULT_THRESHOLDS);
    expect(out.pillar).toBeNull();
    expect(out.tags).toContain("langsam_ueberspielt");
  });

  it("Patt mit mindestens 3 Bauern Materialvorsprung bekommt den Zusatz-Tag", () => {
    // 3. Qh5?? Nxh5 – Schwarz gewinnt die Dame für nichts, danach (fiktiv) Patt.
    const pgnWithGain = `[Result "1/2-1/2"]\n[Termination "Game drawn by stalemate"]\n\n1. e4 Nc6 2. Bc4 Nf6 3. Qh5 Nxh5 1/2-1/2`;
    const out = computeGameOutcome(baseGame({ result: "draw", pgn: pgnWithGain, myColor: "black" }), [], DEFAULT_THRESHOLDS);
    expect(out.tags).toContain("patt_mit_vorsprung");
  });
});
