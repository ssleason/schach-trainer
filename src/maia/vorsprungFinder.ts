import { Chess } from "chess.js";
import { getMaiaClient } from "./client";
import { estimateLichessRating } from "./ratingConversion";
import { getMoves } from "../db";
import type { MoveAnalysis, MaiaFinding } from "../types";

const MIN_GAP = 0.15; // ab hier zählt es als "spürbarer" Unterschied
const MAX_POSITIONS = 40; // Obergrenze pro Lauf (zwei Maia-Aufrufe je Stellung)

/** fenBefore-Folge bis einschließlich `ply` (älteste zuerst) – Maia nutzt höchstens 8 davon. */
function fensUpTo(allGameMoves: MoveAnalysis[], ply: number): string[] {
  const fens = allGameMoves
    .filter((m) => m.ply <= ply)
    .sort((a, b) => a.ply - b.ply)
    .map((m) => m.fenBefore);
  return fens.slice(-8);
}

function legalUcisAt(fen: string): string[] {
  const chess = new Chess(fen);
  return chess.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ""}`);
}

export interface FindProgress {
  done: number;
  total: number;
}

/**
 * Vergleicht Maias Vorhersage auf meinem (geschätzten) Niveau mit der auf 2000 für
 * meine eigenen kritischen Stellungen. Züge, die 2000er häufig spielen würden, ich
 * aber selten, liefern Material für das Vorsprung-Thema (siehe Vorgabe 9).
 */
export async function findMaiaGaps(
  errorMoves: MoveAnalysis[],
  myRatingChesscom: number,
  onProgress?: (p: FindProgress) => void,
): Promise<MaiaFinding[]> {
  const client = getMaiaClient();
  await client.init();

  const myElo = estimateLichessRating(myRatingChesscom);
  const targetElo = estimateLichessRating(2000);

  const gameMovesCache = new Map<string, MoveAnalysis[]>();

  const selected = errorMoves
    .slice()
    .sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0))
    .slice(0, MAX_POSITIONS);

  const findings: MaiaFinding[] = [];
  for (let i = 0; i < selected.length; i++) {
    const m = selected[i];
    if (!gameMovesCache.has(m.gameId)) gameMovesCache.set(m.gameId, await getMoves(m.gameId));
    const gameMoves = gameMovesCache.get(m.gameId)!;
    const fens = fensUpTo(gameMoves, m.ply);
    const legalUcis = legalUcisAt(m.fenBefore);
    if (legalUcis.length === 0) {
      onProgress?.({ done: i + 1, total: selected.length });
      continue;
    }
    try {
      const [mine, target] = await Promise.all([
        client.predict(fens, legalUcis, myElo, myElo),
        client.predict(fens, legalUcis, targetElo, targetElo),
      ]);
      let bestUci: string | null = null;
      let bestGap = -Infinity;
      for (const uci of legalUcis) {
        const gap = (target.probsByUci[uci] ?? 0) - (mine.probsByUci[uci] ?? 0);
        if (gap > bestGap) {
          bestGap = gap;
          bestUci = uci;
        }
      }
      if (bestUci && bestGap >= MIN_GAP) {
        const chess = new Chess(m.fenBefore);
        const move = chess.move({
          from: bestUci.slice(0, 2),
          to: bestUci.slice(2, 4),
          promotion: bestUci.length > 4 ? bestUci.slice(4) : undefined,
        });
        findings.push({
          gameId: m.gameId,
          ply: m.ply,
          san: move?.san ?? bestUci,
          uci: bestUci,
          fenBefore: m.fenBefore,
          myProb: mine.probsByUci[bestUci] ?? 0,
          targetProb: target.probsByUci[bestUci] ?? 0,
          gap: bestGap,
          errorType: m.errorType,
        });
      }
    } catch {
      // einzelne Stellung überspringen, Rest weiterlaufen lassen
    }
    onProgress?.({ done: i + 1, total: selected.length });
  }

  findings.sort((a, b) => b.gap - a.gap);
  return findings;
}
