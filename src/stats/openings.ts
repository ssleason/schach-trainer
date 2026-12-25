import { Chess } from "chess.js";
import type { GameRecord, MoveAnalysis } from "../types";

const SIGNATURE_PLIES = 6; // erste 3 volle Züge

export interface OpeningIssue {
  signature: string;
  sampleGames: number;
  avgWinProbAfterOpening: number; // aus meiner Sicht, niedriger = schlechter
  problemPly: number;
  betterMoveSan: string;
  idea: string;
}

/** Kurzer, aus den Zugeigenschaften abgeleiteter Hinweis statt langer Theorie. */
function ideaForMove(fenBefore: string, uci: string): string {
  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  const move = chess.move({ from, to, promotion });
  if (!move) return "Genauer Zug statt Theorie – schau dir die Stellung in Ruhe an.";
  if (move.flags.includes("k") || move.flags.includes("q")) return "Bringt den König in Sicherheit (Rochade).";
  if (move.flags.includes("c") || move.flags.includes("e")) return "Schlägt eine Figur oder einen Bauern.";
  if (move.san.includes("+")) return "Gibt Schach und gewinnt Zeit.";
  if (move.piece === "n" || move.piece === "b") return "Entwickelt eine Figur auf ein aktives Feld.";
  if (move.piece === "p" && ["d4", "d5", "e4", "e5"].includes(to)) return "Besetzt das Zentrum.";
  return "Verbessert die Stellung an dieser Stelle spürbar.";
}

/**
 * Findet Eröffnungen, in denen regelmäßig ein Nachteil entsteht, und zeigt EINEN
 * konkreten besseren Zug mit kurzer Idee (keine lange Theorie).
 */
export function findOpeningIssues(myMoves: MoveAnalysis[], games: GameRecord[]): OpeningIssue[] {
  const movesByGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    if (m.analysisDepth === null) continue;
    const list = movesByGame.get(m.gameId) ?? [];
    list.push(m);
    movesByGame.set(m.gameId, list);
  }
  for (const list of movesByGame.values()) list.sort((a, b) => a.ply - b.ply);

  const bySignature = new Map<string, { gameId: string; myMoves: MoveAnalysis[] }[]>();
  for (const g of games) {
    const mine = movesByGame.get(g.id);
    if (!mine || mine.length === 0) continue;
    // Ply-Index + eigener Zug als stabiler Fingerabdruck für "dieselbe Eröffnung".
    const sig = mine
      .filter((m) => m.ply < SIGNATURE_PLIES)
      .map((m) => `${m.ply}:${m.san}`)
      .join(" ");
    if (!sig) continue;
    const list = bySignature.get(sig) ?? [];
    list.push({ gameId: g.id, myMoves: mine });
    bySignature.set(sig, list);
  }

  const issues: OpeningIssue[] = [];
  for (const [sig, group] of bySignature) {
    if (group.length < 3) continue;

    // Durchschnittliche Gewinnwahrscheinlichkeit (meine Sicht) am Ende der Eröffnungsphase.
    const openingEndEvals = group
      .map(({ myMoves: mm }) => {
        const inOpening = mm.filter((m) => m.tags.includes("eroeffnung"));
        return inOpening.length > 0 ? inOpening[inOpening.length - 1].winProbAfter : null;
      })
      .filter((v): v is number => v !== null);
    if (openingEndEvals.length === 0) continue;
    const avgWinProbAfterOpening = openingEndEvals.reduce((a, b) => a + b, 0) / openingEndEvals.length;
    if (avgWinProbAfterOpening >= 45) continue; // kein wiederkehrendes Problem

    // Häufigsten Ply mit Fehler in dieser Gruppe finden.
    const plyErrorCount = new Map<number, number>();
    const plyExample = new Map<number, MoveAnalysis>();
    for (const { myMoves: mm } of group) {
      for (const m of mm) {
        if (!m.tags.includes("eroeffnung") || !m.errorType) continue;
        plyErrorCount.set(m.ply, (plyErrorCount.get(m.ply) ?? 0) + 1);
        if (!plyExample.has(m.ply)) plyExample.set(m.ply, m);
      }
    }
    let bestPly = -1;
    let bestCount = 0;
    for (const [ply, count] of plyErrorCount) {
      if (count > bestCount) {
        bestCount = count;
        bestPly = ply;
      }
    }
    if (bestPly < 0 || bestCount < 2) continue;

    const example = plyExample.get(bestPly)!;
    if (!example.bestMoveUci) continue;
    const chess = new Chess(example.fenBefore);
    const m2 = chess.move({
      from: example.bestMoveUci.slice(0, 2),
      to: example.bestMoveUci.slice(2, 4),
      promotion: example.bestMoveUci.length > 4 ? example.bestMoveUci.slice(4) : undefined,
    });
    if (!m2) continue;

    issues.push({
      signature: sig
        .split(" ")
        .map((p) => p.split(":")[1])
        .join(" "),
      sampleGames: group.length,
      avgWinProbAfterOpening,
      problemPly: bestPly,
      betterMoveSan: m2.san,
      idea: ideaForMove(example.fenBefore, example.bestMoveUci),
    });
  }

  issues.sort((a, b) => b.sampleGames - a.sampleGames);
  return issues;
}
