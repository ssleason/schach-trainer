import { describe, it, expect } from "vitest";
import { describeMove, describeLine } from "./moveExplain";

describe("describeMove", () => {
  it("beschreibt einen einfachen Schlagzug", () => {
    const fen = "4k3/8/8/8/3n4/8/8/3RK3 w - - 0 1"; // Turm d1 kann den Springer d4 schlagen
    const text = describeMove(fen, "d1d4");
    expect(text).toContain("Turm");
    expect(text).toContain("schlägt den Springer");
  });

  it("erkennt eine Gabel (zwei Figuren gleichzeitig angegriffen)", () => {
    // Weißer Springer auf d5 zieht nach c7+ und gabelt König (e8) und Turm (a8)
    const fen = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const text = describeMove(fen, "d5c7");
    expect(text).toContain("Gabel");
    expect(text).toContain("Schach");
  });

  it("beschreibt einen ruhigen Zug ohne Material- oder Schachwirkung", () => {
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const text = describeMove(fen, "a2a3");
    expect(text).toContain("ohne direkt Material zu gewinnen");
  });

  it("beschreibt einen Zug, der mattsetzt", () => {
    const fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
    const text = describeMove(fen, "a1a8");
    expect(text).toContain("setzt matt");
  });
});

describe("describeLine", () => {
  it("erzählt eine erzwungene Zugfolge über mehrere Halbzüge", () => {
    // Springer gabelt König und Turm nach c7+, König muss nach d8, dann Sxa8
    const fen = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const text = describeLine(fen, ["d5c7", "e8d8", "c7a8"], "w");
    expect(text).toContain("Gabel");
    expect(text).toContain("gezwungen");
    expect(text).toContain("Danach");
    expect(text.toLowerCase()).toContain("schlägt den turm");
  });

  it("gibt einen Hinweistext, wenn keine Variante vorliegt", () => {
    expect(describeLine("4k3/8/8/8/8/8/8/4K3 w - - 0 1", undefined, "w")).toContain("Keine Lösungsvariante");
  });
});
