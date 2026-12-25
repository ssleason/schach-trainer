// Prüft die Maia-3-Integration gegen offizielle Referenzwerte (siehe public/maia/).
// Läuft in WebKit, weil die App für Safari/iPhone/iPad/Mac gebaut ist.
import { test, expect } from "@playwright/test";
import { Chess } from "chess.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "fixtures", "maia3-reference.json"), "utf8"),
) as { moves: string[]; elo: number; probs: Record<string, number>; wdl: [number, number, number] }[];

function fensAndLegalMoves(moves: string[]): { fens: string[]; legalUcis: string[] } {
  const chess = new Chess();
  const fens = [chess.fen()];
  for (const uci of moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
    fens.push(chess.fen());
  }
  return {
    fens,
    legalUcis: chess.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ""}`),
  };
}

test("Maia-3: Startstellung passt exakt zu den Referenzwerten", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".nav");

  const case1100 = reference.find((c) => c.moves.length === 0 && c.elo === 1100)!;
  const { fens, legalUcis } = fensAndLegalMoves([]);

  const pred = await page.evaluate(
    async ({ fens, legalUcis, elo }) => {
      const { getMaiaClient } = await import("/src/maia/client.ts");
      const client = getMaiaClient();
      await client.init();
      return client.predict(fens, legalUcis, elo, elo);
    },
    { fens, legalUcis, elo: case1100.elo },
  );

  for (const [uci, expectedProb] of Object.entries(case1100.probs)) {
    expect(pred.probsByUci[uci]).toBeCloseTo(expectedProb, 3);
  }
  for (let i = 0; i < 3; i++) {
    expect(pred.wdl[i]).toBeCloseTo(case1100.wdl[i], 3);
  }
});

test("Maia-3: gespiegelte Stellung (Schwarz am Zug, mit Zughistorie) passt zu den Referenzwerten", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".nav");

  // 13 Halbzüge -> Schwarz am Zug, prüft die Spiegel-Logik in encoding.mjs
  const c = reference.find((entry) => entry.moves.length === 13)!;
  const { fens, legalUcis } = fensAndLegalMoves(c.moves);
  expect(fens[fens.length - 1].split(" ")[1]).toBe("b");

  const pred = await page.evaluate(
    async ({ fens, legalUcis, elo }) => {
      const { getMaiaClient } = await import("/src/maia/client.ts");
      const client = getMaiaClient();
      await client.init();
      return client.predict(fens, legalUcis, elo, elo);
    },
    { fens, legalUcis, elo: c.elo },
  );

  for (const [uci, expectedProb] of Object.entries(c.probs)) {
    expect(pred.probsByUci[uci]).toBeCloseTo(expectedProb, 3);
  }
});
