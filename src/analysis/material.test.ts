import { describe, it, expect } from "vitest";
import { materialBalance, nonPawnMaterial, detectPhase, isCaptureUci, materialAlongLine } from "./material";
import { DEFAULT_THRESHOLDS } from "../types";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("materialBalance", () => {
  it("ist in der Grundstellung für beide Seiten gleich", () => {
    const { white, black } = materialBalance(START_FEN);
    expect(white).toBe(black);
    // 8 Bauern (8) + 2 Springer (6) + 2 Läufer (6) + 2 Türme (10) + 1 Dame (9) = 39
    expect(white).toBe(39);
  });
});

describe("nonPawnMaterial / detectPhase", () => {
  it("erkennt die Eröffnung über die Zugnummer, unabhängig vom Material", () => {
    expect(detectPhase(START_FEN, 3, DEFAULT_THRESHOLDS.openingMoveLimit)).toBe("eroeffnung");
  });

  it("erkennt das Endspiel bei wenig Material nach der Eröffnungsphase", () => {
    const endgameFen = "4k3/8/8/8/8/8/8/4K3 w - - 0 1";
    expect(detectPhase(endgameFen, 40, DEFAULT_THRESHOLDS.openingMoveLimit)).toBe("endspiel");
  });

  it("erkennt das Mittelspiel: genug Material, nach der Eröffnung", () => {
    expect(detectPhase(START_FEN, 20, DEFAULT_THRESHOLDS.openingMoveLimit)).toBe("mittelspiel");
  });

  it("zählt Bauern und Könige nicht mit", () => {
    const onlyPawnsFen = "4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1";
    expect(nonPawnMaterial(onlyPawnsFen)).toBe(0);
  });
});

describe("isCaptureUci", () => {
  it("erkennt einen normalen Schlagzug", () => {
    // Weiß kann auf e5 schlagen
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2";
    expect(isCaptureUci(fen, "d4e5")).toBe(true);
  });

  it("erkennt einen ruhigen Zug nicht als Schlagzug", () => {
    expect(isCaptureUci(START_FEN, "e2e4")).toBe(false);
  });

  it("gibt false bei einem illegalen Zug zurück, statt zu werfen", () => {
    expect(isCaptureUci(START_FEN, "e2e5")).toBe(false);
  });
});

describe("materialAlongLine", () => {
  it("verfolgt die Materialbilanz nach jedem Zug einer Linie", () => {
    const fen = "4k3/8/8/8/3n4/8/8/R3K3 w - - 0 1"; // Turm kann den Springer schlagen
    const line = materialAlongLine(fen, ["a1d1", "e8d8", "d1d4"]);
    expect(line).toHaveLength(3);
    expect(line[0].white).toBe(line[1].white); // noch kein Schlag
    expect(line[2].white - line[2].black).toBe(5); // Turm gewinnt den Springer (+3) ... Turm(5) bleibt
  });
});
