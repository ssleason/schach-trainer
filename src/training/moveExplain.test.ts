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

  it("erkennt eine Fesselung (Figur vor dem eigenen König auf einer Linie)", () => {
    // Weißer Turm zieht nach a1 und fesselt den schwarzen Springer a5 an den König a8.
    const fen = "k7/8/8/n7/8/8/4K3/7R w - - 0 1";
    const text = describeMove(fen, "h1a1");
    expect(text).toContain("Fesselung");
    expect(text).toContain("Grundregel");
  });

  it("erkennt einen Spieß (wertvollere Figur vorne wird direkt angegriffen)", () => {
    // Weißer Turm zieht nach d1 und greift die Dame d5 an, dahinter steht der Turm d8.
    const fen = "3rk3/8/8/3q4/8/8/8/R3K3 w - - 0 1";
    const text = describeMove(fen, "a1d1");
    expect(text).toContain("Spieß");
  });

  it("erkennt ein Abzugsschach (andere Figur deckt nach dem Zug den König auf)", () => {
    // Springer zieht von d5 weg und gibt dem Turm d1 freie Sicht auf den König d8.
    const fen = "3k4/8/8/3N4/8/8/8/3RK3 w - - 0 1";
    const text = describeMove(fen, "d5b6");
    expect(text).toContain("Abzugsschach");
  });

  it("erkennt eine ungedeckte (hängende) Figur beim Schlagen", () => {
    const fen = "4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1";
    const text = describeMove(fen, "d1d5");
    expect(text).toContain("ungedeckt");
    expect(text).toContain("Grundregel");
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
