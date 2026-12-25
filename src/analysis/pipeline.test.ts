import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { terminalWinProbOverride } from "./pipeline";

// Regressionstest für den Phase-1-Fund: nach Matt/Patt gibt die Engine keine
// Bewertung mehr ab; ohne diese Korrektur sah ein mattsetzender Zug wie ein
// Fehler aus (neutrale 50%, obwohl die Partie gerade gewonnen wurde).
describe("terminalWinProbOverride", () => {
  it("gibt 100 zurück, wenn der Ziehende gerade mattgesetzt hat (Schäfermatt)", () => {
    const chess = new Chess();
    for (const san of ["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"]) chess.move(san);
    expect(chess.isCheckmate()).toBe(true); // Testvoraussetzung absichern
    expect(terminalWinProbOverride(chess.fen())).toBe(100);
  });

  it("gibt 50 bei Patt zurück", () => {
    // bekannte Patt-Stellung: Schwarzer König in der Ecke eingesperrt, kein Schach, kein Zug legal
    const stalemateFen = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1";
    const chess = new Chess(stalemateFen);
    expect(chess.isStalemate()).toBe(true); // Testvoraussetzung absichern
    expect(terminalWinProbOverride(stalemateFen)).toBe(50);
  });

  it("gibt null zurück, wenn die Partie weitergeht (kein Sonderfall)", () => {
    const normalFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    expect(terminalWinProbOverride(normalFen)).toBeNull();
  });
});
