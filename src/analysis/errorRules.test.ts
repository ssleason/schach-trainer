import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { classifyError } from "./errorRules";
import { DEFAULT_THRESHOLDS, type MoveAnalysis } from "../types";

function applyMove(fenBefore: string, uci: string): { fenAfter: string; san: string } {
  const chess = new Chess(fenBefore);
  const move = chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci.slice(4) : undefined,
  });
  if (!move) throw new Error(`Illegaler Zug im Test: ${uci} auf ${fenBefore}`);
  return { fenAfter: chess.fen(), san: move.san };
}

function baseMove(fenBefore: string, uci: string, overrides: Partial<MoveAnalysis> = {}): MoveAnalysis {
  const { fenAfter, san } = applyMove(fenBefore, uci);
  const mover = fenBefore.split(" ")[1] === "w" ? "white" : "black";
  return {
    gameId: "test",
    ply: overrides.ply ?? 20,
    moveNumber: overrides.moveNumber ?? 11,
    mover,
    san,
    uci,
    fenBefore,
    fenAfter,
    clockSecondsLeft: null,
    evalBeforeCp: 0,
    evalBeforeMate: null,
    evalAfterCp: 0,
    evalAfterMate: null,
    bestMoveUci: null,
    bestPv: null,
    multipv: null,
    punishPv: null,
    nodesUsed: null,
    analysisDepth: "deep",
    winProbBefore: 50,
    winProbAfter: 2,
    winProbLoss: 48,
    errorType: null,
    tags: [],
    ...overrides,
  };
}

describe("classifyError – jede Regel mit einer bekannten Stellung", () => {
  it("matt_verpasst: erzwungenes Matt vorhanden, aber nicht gespielt", () => {
    const m = baseMove("4k3/8/8/8/8/8/8/4K2R w - - 0 1", "e1d1", {
      evalBeforeMate: 2, // Weiß hätte Matt in 2 gehabt
      evalAfterMate: null, // nach dem (falschen) Zug kein Matt mehr
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("matt_verpasst");
  });

  it("matt_zugelassen: eigener Zug ermöglicht erzwungenes Matt des Gegners", () => {
    const m = baseMove("4k3/8/8/8/8/8/8/4K2R w - - 0 1", "e1d1", {
      evalBeforeMate: null,
      evalAfterMate: -3, // aus Sicht Weiß: Schwarz mattet
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("matt_zugelassen");
  });

  it("eigene Figur eingestellt: Turm zieht auf ein von der Dame angegriffenes, unverteidigtes Feld", () => {
    const fenBefore = "q3k3/8/8/8/8/8/8/R3K3 w - - 0 1";
    const m = baseMove(fenBefore, "a1a4", {
      bestMoveUci: "e1d1",
      punishPv: ["a8a4"],
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("eigene_figur_eingestellt");
  });

  it("Drohung übersehen: Turm hing schon vor dem (unbeteiligten) Zug", () => {
    const fenBefore = "q3k3/8/8/8/R7/8/8/4K3 w - - 0 1"; // Turm steht schon auf a4, hängt schon
    const m = baseMove(fenBefore, "e1d1", {
      bestMoveUci: "a4a1", // Turm hätte zurückziehen können
      punishPv: ["a8a4"],
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("drohung_uebersehen");
  });

  it("Hängende Figur nicht geschlagen: Dame stand frei, Turm hätte sie schlagen können", () => {
    const fenBefore = "q3k3/8/8/8/8/8/8/R3K3 w - - 0 1";
    const m = baseMove(fenBefore, "e1d1", {
      bestMoveUci: "a1a8", // Rxa8 war möglich und gewinnt die Dame kostenlos
      punishPv: null,
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("haengende_figur_nicht_geschlagen");
  });

  it("Kurze Taktik verpasst: Springergabel gewinnt den Turm nach einem Zwischenzug", () => {
    const fenBefore = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const m = baseMove(fenBefore, "e1d1", {
      bestMoveUci: "d5c7", // Sc7+ gabelt König und Turm, keine Schlagzug selbst
      bestPv: ["d5c7", "e8d8", "c7a8"], // Schach, erzwungener Königszug, dann Sxa8
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("kurze_taktik_verpasst");
  });

  it("Tiefere Taktik verpasst: Gewinn erst nach dem dritten eigenen Zug", () => {
    const fenBefore = "2b4k/8/2p5/8/3N4/8/8/4K3 w - - 0 1";
    const m = baseMove(fenBefore, "e1d1", {
      bestMoveUci: "d4c6",
      bestPv: ["d4c6", "h8g8", "c6e7", "g8h8", "e7c8"], // erst beim 3. eigenen Zug entscheidend
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("tiefere_taktik_verpasst");
  });

  it("Schlechter Abtausch: materiell fairer Tausch, aber bewertungsmäßig schlecht", () => {
    const fenBefore = "7k/1p6/2n5/4N3/8/8/8/4K3 w - - 0 1";
    const m = baseMove(fenBefore, "e5c6", {
      bestMoveUci: "e1d1",
      punishPv: ["b7c6"], // Bauer schlägt zurück -> fairer Springertausch
    });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("schlechter_abtausch");
  });

  it("Eröffnungsproblem: früher Zug, keine der anderen Regeln trifft zu", () => {
    const fenBefore = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const m = baseMove(fenBefore, "a2a3", { moveNumber: 5 });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("eroeffnungsproblem");
    expect(classifyError(m, DEFAULT_THRESHOLDS).tags).toContain("eroeffnung");
  });

  it("Endspielfehler: wenig Material auf dem Brett, keine andere Regel trifft zu", () => {
    const fenBefore = "4k3/8/8/8/8/8/8/4K3 w - - 0 1";
    const m = baseMove(fenBefore, "e1d1", { moveNumber: 40 });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("endspielfehler");
  });

  it("Positionell / nicht eindeutig: Fallback, wenn nichts eindeutig zutrifft", () => {
    const fenBefore = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    const m = baseMove(fenBefore, "a1b1", { moveNumber: 20 });
    expect(classifyError(m, DEFAULT_THRESHOLDS).errorType).toBe("positionell_unklar");
  });
});
