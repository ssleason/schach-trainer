import { Chess } from "chess.js";

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function materialBalance(fen: string): { white: number; black: number } {
  const board = new Chess(fen).board();
  let white = 0;
  let black = 0;
  for (const row of board) {
    for (const sq of row) {
      if (!sq) continue;
      const v = VALUES[sq.type] ?? 0;
      if (sq.color === "w") white += v;
      else black += v;
    }
  }
  return { white, black };
}

/** Gesamtmaterial ohne Könige/Bauern – grobes Maß für die Spielphase. */
export function nonPawnMaterial(fen: string): number {
  const board = new Chess(fen).board();
  let total = 0;
  for (const row of board) {
    for (const sq of row) {
      if (!sq || sq.type === "p" || sq.type === "k") continue;
      total += VALUES[sq.type] ?? 0;
    }
  }
  return total;
}

export type Phase = "eroeffnung" | "mittelspiel" | "endspiel";

export function detectPhase(fen: string, moveNumber: number, openingMoveLimit: number): Phase {
  if (moveNumber <= openingMoveLimit) return "eroeffnung";
  if (nonPawnMaterial(fen) <= 13) return "endspiel";
  return "mittelspiel";
}

/** Spielt eine UCI-Zugfolge ab einer FEN nach und liefert die Material-Bilanz nach jedem eigenen Zug. */
export function materialAlongLine(
  fen: string,
  uciMoves: string[],
): { white: number; black: number }[] {
  const chess = new Chess(fen);
  const out: { white: number; black: number }[] = [];
  for (const uci of uciMoves) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci.slice(4) : undefined;
    try {
      chess.move({ from, to, promotion });
    } catch {
      break;
    }
    out.push(materialBalance(chess.fen()));
  }
  return out;
}

export function isCaptureUci(fen: string, uci: string): boolean {
  const chess = new Chess(fen);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  try {
    const move = chess.move({ from, to, promotion });
    if (!move) return false;
    return move.flags.includes("c") || move.flags.includes("e");
  } catch {
    return false;
  }
}
