import { describe, it, expect } from "vitest";
import { describeMove, describeLine, explainStructured, quizForMove } from "./moveExplain";
import type { StockfishEngine, MultiPvLine, AnalyzeOptions, AnalyzeResult } from "../engine/client";

describe("describeMove", () => {
  it("beschreibt einen einfachen Schlagzug", () => {
    const fen = "4k3/8/8/8/3n4/8/8/3RK3 w - - 0 1"; // Turm d1 kann den Springer d4 schlagen
    const text = describeMove(fen, "d1d4");
    expect(text).toContain("Turm");
    expect(text).toContain("schlägt den Springer");
  });

  it("erkennt eine Gabel (zwei Figuren gleichzeitig angegriffen)", () => {
    // Weißer Springer auf d5 zieht nach c7+ und gabelt König (e8) und Turm (a8)
    const fen = "r3k3/7p/8/3N4/8/8/8/4K3 w - - 0 1";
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

  it("erkennt eine Gabel auf zwei Figuren OHNE Schach (reine Doppelattacke)", () => {
    // Springer zieht nach b6 und greift gleichzeitig die Türme a8 und c8 an, ohne Schach.
    const fen = "r1r1k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const text = describeMove(fen, "d5b6");
    expect(text).toContain("Gabel");
    expect(text).not.toContain("gibt Schach");
  });

  it("behauptet KEINE Fesselung bei einem Schlagzug, der nur eine Figur trifft (negativ)", () => {
    const fen = "4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1";
    const text = describeMove(fen, "d1d5");
    expect(text).not.toContain("Fesselung");
    expect(text).not.toContain("Spieß");
  });

  it("schlägt eine GEDECKTE Figur, ohne fälschlich 'ungedeckt' zu behaupten (negativ)", () => {
    // Turm schlägt den Springer d4, der von Bauer f6 gedeckt wird.
    const fen = "4k3/8/8/4p3/3n4/8/8/3RK3 w - - 0 1";
    const text = describeMove(fen, "d1d4");
    expect(text).toContain("schlägt den Springer");
    expect(text).not.toContain("ungedeckt");
  });

  it("erkennt ein direktes Schach ohne Abzug korrekt als einfaches Schach", () => {
    const fen = "4k3/8/8/8/8/8/8/3RK3 w - - 0 1";
    const text = describeMove(fen, "d1d8");
    expect(text).toContain("gibt Schach");
    expect(text).not.toContain("Abzugsschach");
  });

  it("erkennt einen Abzug auf eine Figur (kein Schach) korrekt als Abzug, nicht Abzugsschach", () => {
    // Turm zieht von d1 weg, Dame a1 bekommt freie Sicht auf den Springer f1 (kein Schach).
    const fen = "4k3/8/8/8/8/8/8/Q2R1n1K w - - 0 1";
    const text = describeMove(fen, "d1d5");
    expect(text).toContain("Abzug");
    expect(text).not.toContain("Abzugsschach");
  });

  it("beschreibt eine Bauernumwandlung mit Schach korrekt (Schach + kein erfundener Materialgewinn)", () => {
    const fen = "8/4P3/8/8/4k3/8/8/4K3 w - - 0 1";
    const text = describeMove(fen, "e7e8q");
    expect(text).toContain("gibt Schach");
    expect(text).not.toContain("schlägt");
  });

  it("erkennt Patt beim Schlagzug-freien Zug (Grundlage für den Pfeiler Matt und Patt)", () => {
    const fen = "7k/5K2/8/6Q1/8/8/8/8 w - - 0 1";
    const text = describeMove(fen, "g5g6");
    expect(text).toContain("patt");
  });

  it("beschreibt einen weiteren ruhigen Mittelspielzug ohne Motiv (negativ)", () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
    const text = describeMove(fen, "b1c3");
    expect(text).toContain("ohne direkt Material zu gewinnen");
    expect(text).not.toContain("Gabel");
    expect(text).not.toContain("Fesselung");
  });
});

describe("quizForMove: Antworten sind ausschließlich aus Fakten des jeweiligen Zugs gebaut", () => {
  it("Gabel: richtige Antwort nennt die Gabel, Distraktoren sind für diesen Zug falsch", () => {
    const quiz = quizForMove("r1r1k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "d5b6");
    expect(quiz).not.toBeNull();
    expect(quiz!.correct).toContain("Gabel");
    expect(quiz!.distractors).toHaveLength(2);
    expect(quiz!.distractors.join(" ")).not.toContain("Gabel");
  });

  it("Fesselung: richtige Antwort nennt die Fesselung", () => {
    const quiz = quizForMove("k7/8/8/n7/8/8/4K3/7R w - - 0 1", "h1a1");
    expect(quiz!.correct.toLowerCase()).toContain("gefesselt");
  });

  it("ungedeckte Figur: richtige Antwort nennt die fehlende Deckung", () => {
    const quiz = quizForMove("4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1", "d1d5");
    expect(quiz!.correct).toContain("ungedeckt");
  });

  it("Matt hat Vorrang vor allen anderen Merkmalen", () => {
    const quiz = quizForMove("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8");
    expect(quiz!.correct).toContain("matt");
  });

  it("reiner Schachzug ohne weiteres Motiv: richtige Antwort ist 'gibt Schach'", () => {
    const quiz = quizForMove("4k3/8/8/8/8/8/8/3RK3 w - - 0 1", "d1d8");
    expect(quiz!.correct).toContain("Schach");
  });

  it("kein Quiz bei einem ruhigen Zug ohne jedes auffällige Merkmal", () => {
    const quiz = quizForMove("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "a2a3");
    expect(quiz).toBeNull();
  });

  it("gedeckter Schlagzug ohne Motiv: kein 'ungedeckt' als falsche Behauptung, Quiz entfällt mangels Merkmal", () => {
    const quiz = quizForMove("4k3/8/8/4p3/3n4/8/8/3RK3 w - - 0 1", "d1d4");
    // Reiner Schlagzug ohne Motiv und ohne Schach: trueKeys bleibt leer -> kein Quiz.
    expect(quiz).toBeNull();
  });

  it("Spieß: richtige Antwort nennt den Spieß", () => {
    const quiz = quizForMove("3rk3/8/8/3q4/8/8/8/R3K3 w - - 0 1", "a1d1");
    expect(quiz!.correct.toLowerCase()).toContain("spieß");
  });

  it("Abzugsschach: richtige Antwort nennt das Abzugsschach", () => {
    const quiz = quizForMove("3k4/8/8/3N4/8/8/8/3RK3 w - - 0 1", "d5b6");
    expect(quiz!.correct.toLowerCase()).toContain("abzugsschach");
  });

  it("Patt: liefert kein Quiz, da Patt kein einprägsames taktisches Merkmal im Sinn dieses Quiz ist", () => {
    const quiz = quizForMove("7k/5K2/8/6Q1/8/8/8/8 w - - 0 1", "g5g6");
    // isStalemate ist keiner der ClaimKeys -> trueKeys bleibt leer -> kein Quiz, nichts erfunden.
    expect(quiz).toBeNull();
  });
});

describe("describeLine", () => {
  it("erzählt eine erzwungene Zugfolge über mehrere Halbzüge", () => {
    // Springer gabelt König und Turm nach c7+, König muss nach d8, dann Sxa8
    const fen = "r3k3/7p/8/3N4/8/8/8/4K3 w - - 0 1";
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

/**
 * Fake-Engine für explainStructured-Tests: liefert vorab festgelegte Antworten in
 * Aufrufreihenfolge, damit die Schwellenwert-Logik (classifyZwang/findNaechsteFalle) isoliert
 * von echter Engine-Rechenzeit geprüft werden kann. Testet NUR unseren eigenen Code (wie er
 * auf gegebene Werte reagiert), keine Behauptung über echte Stellungen – das bleibt bei den
 * chess.js-geprüften Fakten oben bzw. bei lessons.test.ts/der echten Engine.
 */
class FakeEngine {
  private calls = 0;
  private responses: { cp?: number; mate?: number; pv: string[] }[][];
  constructor(responses: { cp?: number; mate?: number; pv: string[] }[][]) {
    this.responses = responses;
  }
  async analyze(_fen: string, _opts: AnalyzeOptions): Promise<AnalyzeResult> {
    const lines = this.responses[this.calls++] ?? [];
    const multiPvLines: MultiPvLine[] = lines.map((l, i) => ({
      multipv: i + 1,
      cp: l.cp ?? null,
      mate: l.mate ?? null,
      pv: l.pv,
    }));
    return { lines: multiPvLines, bestMoveUci: lines[0]?.pv[0] ?? null, nodes: 0 };
  }
}

function throwingEngine(): StockfishEngine {
  return {
    analyze: async () => {
      throw new Error("analyze() hätte hier nicht aufgerufen werden dürfen");
    },
  } as unknown as StockfishEngine;
}

describe("explainStructured: Zwang-Einstufung, Alternative, nächste Falle", () => {
  it("'einzigLegal', wenn chess.js wirklich nur einen legalen Zug findet – ruft dafür NIE die Engine", async () => {
    // Nf7+ lässt dem schwarzen König (von eigenen Bauern eingeengt) nur Kg8.
    const fen = "7k/6pp/7N/8/8/8/8/K7 w - - 0 1";
    const result = await explainStructured(throwingEngine(), fen, ["h6f7", "h8g8"], "w", 1000, 15);
    expect(result.zwang?.kind).toBe("einzigLegal");
  });

  it("'deutlichBeste', wenn die Engine den zweitbesten Zug deutlich schlechter bewertet", async () => {
    // Nach dem eigenen Zug ist Weiß am Zug (der "Antwortende") – die cp-Werte sind also aus
    // Weiß-Sicht zu lesen, nicht aus Sicht der trainierenden Person.
    const fen = "4k3/8/8/8/8/8/P7/4K3 b - - 0 1";
    const fake = new FakeEngine([
      [
        { cp: 50, pv: ["e1e2"] }, // Weiß' bester Zug: knapp im Vorteil
        { cp: -900, pv: ["e1d1"] }, // jede Alternative wäre für Weiß katastrophal
      ],
    ]) as unknown as StockfishEngine;
    const result = await explainStructured(fake, fen, ["e8d8", "e1e2"], "b", 1000, 15);
    expect(result.zwang?.kind).toBe("deutlichBeste");
    expect(result.wennAnders).toContain("Wenn er stattdessen");
    expect(result.wennAnders).toContain("König");
  });

  it("'nichtErzwungen', wenn Bester und Zweitbester nah beieinander liegen", async () => {
    const fen = "4k3/8/8/8/8/8/P7/4K3 b - - 0 1";
    const fake = new FakeEngine([
      [
        { cp: -50, pv: ["e1e2"] },
        { cp: -45, pv: ["e1d1"] },
      ],
    ]) as unknown as StockfishEngine;
    const result = await explainStructured(fake, fen, ["e8d8", "e1e2"], "b", 1000, 15);
    expect(result.zwang?.kind).toBe("nichtErzwungen");
  });

  it("'wennAnders' bleibt leer, wenn die Engine-Alternative identisch mit dem tatsächlichen Zug ist", async () => {
    const fen = "4k3/8/8/8/8/8/P7/4K3 b - - 0 1";
    const fake = new FakeEngine([
      [
        { cp: -900, pv: ["e1e2"] },
        { cp: 50, pv: ["e1e2"] }, // identisch mit dem Lösungszug -> keine echte Alternative
      ],
    ]) as unknown as StockfishEngine;
    const result = await explainStructured(fake, fen, ["e8d8", "e1e2"], "b", 1000, 15);
    expect(result.wennAnders).toBeNull();
  });

  it("findet eine echte 'nächste Falle', wenn ein naheliegender Folgezug deutlich schlechter ist", async () => {
    // Springer gabelt König und Turm nach c7+, König zieht nach d8, dann Sxa8 (Lösung) vs.
    // eine andere Springer-Alternative, die den Turm NICHT gewinnt.
    const fen = "r3k3/7p/8/3N4/8/8/8/4K3 w - - 0 1";
    const fake = new FakeEngine([
      [
        { cp: -30, pv: ["e8d7"] },
        { cp: -25, pv: ["e8d8"] },
      ],
      [{ cp: -900, pv: [] }], // nach der Lösung (Sxa8): aus Schwarz-Sicht klar verloren
      [{ cp: -50, pv: [] }], // nach der Alternative: aus Schwarz-Sicht nur leicht schlechter
    ]) as unknown as StockfishEngine;
    const result = await explainStructured(fake, fen, ["d5c7", "e8d8", "c7a8"], "w", 1000, 15);
    expect(result.naechsteFalle).not.toBeNull();
    expect(result.naechsteFalle?.text).toContain("Prozentpunkte");
    expect(result.naechsteFalle?.uci).toMatch(/^[a-h][1-8][a-h][1-8]/);
  });

  it("liefert KEINE 'nächste Falle', wenn der naheliegende Folgezug kaum schlechter ist", async () => {
    const fen = "r3k3/7p/8/3N4/8/8/8/4K3 w - - 0 1";
    const fake = new FakeEngine([
      [
        { cp: -30, pv: ["e8d7"] },
        { cp: -25, pv: ["e8d8"] },
      ],
      [{ cp: -50, pv: [] }],
      [{ cp: -50, pv: [] }], // identisch -> kein belegbarer Unterschied
    ]) as unknown as StockfishEngine;
    const result = await explainStructured(fake, fen, ["d5c7", "e8d8", "c7a8"], "w", 1000, 15);
    expect(result.naechsteFalle).toBeNull();
  });

  it("liefert zwang=null, wenn die Lösung nur aus einem einzigen Halbzug besteht", async () => {
    const fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
    const result = await explainStructured(throwingEngine(), fen, ["a1a8"], "w", 1000, 15);
    expect(result.zwang).toBeNull();
    expect(result.idee).toContain("setzt matt");
  });
});
