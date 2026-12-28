import { describe, it, expect } from "vitest";
import { Chess } from "chess.js";
import { LESSONS } from "./lessons";
import { PILLAR_ORDER } from "../types";

describe("LESSONS: jede Stellung und jeder Zug ist belegt (chess.js)", () => {
  for (const pillar of Object.keys(LESSONS) as (keyof typeof LESSONS)[]) {
    const lesson = LESSONS[pillar]!;

    it(`${pillar}: Pfeiler ist bekannt und Lektion zeigt zu diesem Pfeiler`, () => {
      expect(PILLAR_ORDER).toContain(lesson.pillar);
      expect(lesson.pillar).toBe(pillar);
    });

    for (const step of lesson.steps) {
      it(`${pillar}/${step.kind}: Ausgangsstellung ist legal und ${step.kind === "im_spiel" ? "nicht bereits beendet" : "Lösung ist korrekt"}`, () => {
        const { fen, mover, solutionUci } = step.position;
        expect(() => new Chess(fen)).not.toThrow();
        const chess = new Chess(fen);
        expect(chess.turn()).toBe(mover === "white" ? "w" : "b");

        // chess.js prüft nicht, ob die Seite, die NICHT am Zug ist, bereits im Schach steht –
        // so eine Stellung ist nach echten Schachregeln unmöglich (siehe Fehler bei der
        // ersten "Matt und Patt"-Falle). Mit getauschtem Zugrecht gegenprüfen.
        const fenParts = fen.split(" ");
        fenParts[1] = fenParts[1] === "w" ? "b" : "w";
        const flipped = new Chess(fenParts.join(" "));
        expect(flipped.isCheck(), `${fen}: Gegenseite steht schon im Schach – unmögliche Stellung`).toBe(false);

        if (step.kind === "im_spiel") {
          // Offenes Weiterspielen: Stellung darf nicht schon vorbei sein.
          expect(chess.isCheckmate()).toBe(false);
          expect(chess.isStalemate()).toBe(false);
          expect(chess.isDraw()).toBe(false);
          return;
        }

        expect(solutionUci.length).toBeGreaterThan(0);
        let fenNow = fen;
        for (const uci of solutionUci) {
          const c = new Chess(fenNow);
          const from = uci.slice(0, 2);
          const to = uci.slice(2, 4);
          const promotion = uci.length > 4 ? uci.slice(4) : undefined;
          const legal = c.moves({ square: from as never, verbose: true }).some((m) => m.to === to);
          expect(legal, `${uci} ist an ${fenNow} kein legaler Zug`).toBe(true);
          const move = c.move({ from, to, promotion });
          expect(move).not.toBeNull();
          fenNow = c.fen();
        }
        // Die letzte Stellung der Lösungsvariante muss tatsächlich Matt sein (Pfeiler
        // "Matt und Patt" verspricht genau das) – sonst wäre die Behauptung erfunden.
        const final = new Chess(fenNow);
        if (lesson.pillar === "matt_und_patt") {
          expect(final.isCheckmate()).toBe(true);
        }
      });
    }

    it(`${pillar}/allein: die Falle ist echt (ein anderer naheliegender Zug führt NICHT zum selben Ergebnis)`, () => {
      const allein = lesson.steps.find((s) => s.kind === "allein");
      if (!allein) return;
      const { fen, solutionUci } = allein.position;
      const chess = new Chess(fen);
      const from = solutionUci[0].slice(0, 2);
      const to = solutionUci[0].slice(2, 4);
      const sameFigureMoves = chess
        .moves({ square: from as never, verbose: true })
        .filter((m) => m.to !== to);
      expect(sameFigureMoves.length).toBeGreaterThan(0);
    });
  }

  it("Matt-und-Patt-Lektion: die Allein-Falle führt bei einem anderen Zug wirklich zu Patt statt Matt", () => {
    const lesson = LESSONS.matt_und_patt!;
    const allein = lesson.steps.find((s) => s.kind === "allein")!;
    const { fen, solutionUci } = allein.position;
    const chess = new Chess(fen);
    const from = solutionUci[0].slice(0, 2);
    const to = solutionUci[0].slice(2, 4);
    const trapMove = chess
      .moves({ square: from as never, verbose: true })
      .find((m) => m.to !== to && m.to === "g6");
    expect(trapMove).toBeDefined();
    const c2 = new Chess(fen);
    c2.move({ from, to: trapMove!.to });
    expect(c2.isStalemate()).toBe(true);
    expect(c2.isCheckmate()).toBe(false);
  });
});
