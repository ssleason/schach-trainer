import { Chess, type Square } from "chess.js";
import type { StockfishEngine } from "../engine/client";
import { winPercentForSide } from "../analysis/winprob";

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NOMINATIVE: Record<string, string> = { p: "Bauer", n: "Springer", b: "Läufer", r: "Turm", q: "Dame", k: "König" };
const ACCUSATIVE: Record<string, string> = {
  p: "den Bauern",
  n: "den Springer",
  b: "den Läufer",
  r: "den Turm",
  q: "die Dame",
  k: "den König",
};

/** Schlagzüge, die die Figur auf `square` ausführen könnte, unabhängig davon, wer laut FEN am Zug ist. */
function attacksFromSquare(fen: string, square: Square, color: "w" | "b") {
  const parts = fen.split(" ");
  parts[1] = color;
  try {
    return new Chess(parts.join(" "))
      .moves({ square, verbose: true })
      .filter((m) => m.flags.includes("c") || m.flags.includes("e"));
  } catch {
    return [];
  }
}

/** Beschreibt in einem Satz, was ein einzelner Zug an dieser Stellung konkret bewirkt. */
export function describeMove(fenBefore: string, uci: string): string {
  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  const movingPiece = chess.get(from);
  let move;
  try {
    move = chess.move({ from, to, promotion });
  } catch {
    return "Zug nicht auswertbar.";
  }
  if (!move || !movingPiece) return "Zug nicht auswertbar.";

  const parts: string[] = [];
  if (move.captured) {
    parts.push(`schlägt ${ACCUSATIVE[move.captured] ?? "eine Figur"}`);
  }

  // Gabel-Erkennung: greift die gezogene Figur jetzt zwei oder mehr wertvolle Ziele an?
  // Der König selbst ist nie ein legaler Schlagzug (nur "im Schach") und zählt separat.
  // Nach dem Zug ist der Gegner am Zug -> fürs Prüfen der eigenen Angriffe muss das
  // Zugrecht der Stellung künstlich zurückgedreht werden.
  const inCheck = chess.inCheck();
  const forkTargets = attacksFromSquare(chess.fen(), to, movingPiece.color).filter(
    (m) => (VALUES[m.captured ?? "p"] ?? 0) >= 3,
  );
  const isFork = forkTargets.length >= 2 || (forkTargets.length >= 1 && inCheck);
  if (isFork) {
    const names = [...new Set(forkTargets.map((m) => ACCUSATIVE[m.captured!]))].join(" und ");
    parts.push(`greift jetzt gleichzeitig ${names} an (Gabel)`);
  }
  if (inCheck) parts.push("gibt Schach");
  if (chess.isCheckmate()) parts.push("setzt matt");

  if (parts.length === 0) parts.push("verändert die Stellung, ohne direkt Material zu gewinnen");
  return `${NOMINATIVE[movingPiece.type]} ${move.san}: ${parts.join(", ")}.`;
}

function sideToMoveOf(fen: string): "white" | "black" {
  return fen.split(" ")[1] === "w" ? "white" : "black";
}

function terminalWinProb(fen: string): number | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return 100;
  if (chess.isDraw() || chess.isStalemate()) return 50;
  return null;
}

async function evalWinProbForMover(
  engine: StockfishEngine,
  fen: string,
  mover: "white" | "black",
  nodes: number,
): Promise<{ winProb: number; bestMoveUci: string | null }> {
  const terminal = terminalWinProb(fen);
  if (terminal !== null) return { winProb: mover === sideToMoveOf(fen) ? terminal : 100 - terminal, bestMoveUci: null };
  const result = await engine.analyze(fen, { nodes, multiPv: 1 });
  const line = result.lines[0];
  const toMove = sideToMoveOf(fen);
  const sign = toMove === "white" ? 1 : -1;
  const cp = line?.cp !== null && line?.cp !== undefined ? sign * line.cp : null;
  const mate = line?.mate !== null && line?.mate !== undefined ? sign * line.mate : null;
  return { winProb: winPercentForSide(cp, mate, mover), bestMoveUci: result.bestMoveUci };
}

export interface MoveJudgment {
  winProbLoss: number; // positiv = Verschlechterung, aus Sicht von `mover`
  description: string;
  opponentReply: string | null; // was der Gegner danach tun kann, falls relevant
}

/**
 * Bewertet GENAU den Zug, den die Person in der Trainingsaufgabe tatsächlich gespielt
 * hat (nicht nur "richtig/falsch"), mit einer kurzen Engine-Auswertung und einer aus
 * der Stellung abgeleiteten Beschreibung ("was macht dieser Zug konkret").
 */
export async function judgeUserMove(
  engine: StockfishEngine,
  fenBefore: string,
  uci: string,
  mover: "white" | "black",
  nodes: number,
): Promise<MoveJudgment> {
  const chess = new Chess(fenBefore);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
  const fenAfter = chess.fen();

  const [before, after] = await Promise.all([
    evalWinProbForMover(engine, fenBefore, mover, nodes),
    evalWinProbForMover(engine, fenAfter, mover, nodes),
  ]);

  const description = describeMove(fenBefore, uci);
  let opponentReply: string | null = null;
  if (before.winProb - after.winProb >= 5 && after.bestMoveUci) {
    opponentReply = describeMove(fenAfter, after.bestMoveUci);
  }

  return { winProbLoss: before.winProb - after.winProb, description, opponentReply };
}
