// Prüft, dass Stockfish (lite, single-threaded) im Web Worker korrekt läuft und
// dass die Zwei-Stufen-Pipeline eine echte Mattstellung richtig bewertet (keine
// falsche "Fehler"-Einstufung für einen mattsetzenden Zug, siehe pipeline.test.ts
// für den reinen Logiktest derselben Korrektur).
import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";

test("Stockfish findet ein einfaches Matt in 1 (Rückenmatt)", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".nav");

  const fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
  const result = await page.evaluate(async (fen) => {
    const { getEngine } = await import("/src/engine/client.ts");
    const engine = getEngine();
    return engine.analyze(fen, { nodes: 150_000, multiPv: 1 });
  }, fen);

  expect(result.bestMoveUci).toBe("a1a8");
  const line = result.lines[0];
  expect(line?.mate).toBe(1);
});

test("Die Analyse-Pipeline bewertet einen mattsetzenden Zug nicht als Fehler", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".nav");

  const fenBefore = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
  const chess = new Chess(fenBefore);
  const move = chess.move({ from: "a1", to: "a8" })!;
  expect(chess.isCheckmate()).toBe(true);
  const fenAfter = chess.fen();

  const analyzed = await page.evaluate(
    async ({ fenBefore, fenAfter, san }) => {
      const { analyzeMovesStandalone } = await import("/src/analysis/pipeline.ts");
      const { getThresholds } = await import("/src/db.ts");
      const thresholds = await getThresholds();
      const moves = [
        {
          gameId: "e2e",
          ply: 40,
          moveNumber: 21,
          mover: "white" as const,
          san,
          uci: "a1a8",
          fenBefore,
          fenAfter,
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
        },
      ];
      const result = await analyzeMovesStandalone(moves, thresholds);
      return result[0];
    },
    { fenBefore, fenAfter, san: move.san },
  );

  expect(analyzed.winProbAfter).toBe(100);
  expect(analyzed.errorType).toBeNull();
});
