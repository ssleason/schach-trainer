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

interface MoveFacts {
  san: string;
  fenAfter: string;
  pieceName: string;
  captured: string | null;
  isFork: boolean;
  forkNames: string;
  isCheck: boolean;
  isMate: boolean;
}

/** Ermittelt die rohen Fakten zu einem Zug (Schlagzug, Gabel, Schach, Matt) – ohne Text zu bauen. */
function moveFacts(fenBefore: string, uci: string): MoveFacts | null {
  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  const movingPiece = chess.get(from);
  let move;
  try {
    move = chess.move({ from, to, promotion });
  } catch {
    return null;
  }
  if (!move || !movingPiece) return null;

  // Gabel-Erkennung: greift die gezogene Figur jetzt zwei oder mehr wertvolle Ziele an?
  // Der König selbst ist nie ein legaler Schlagzug (nur "im Schach") und zählt separat.
  // Nach dem Zug ist der Gegner am Zug -> fürs Prüfen der eigenen Angriffe muss das
  // Zugrecht der Stellung künstlich zurückgedreht werden.
  const inCheck = chess.inCheck();
  const forkTargets = attacksFromSquare(chess.fen(), to, movingPiece.color).filter(
    (m) => (VALUES[m.captured ?? "p"] ?? 0) >= 3,
  );
  const isFork = forkTargets.length >= 2 || (forkTargets.length >= 1 && inCheck);

  return {
    san: move.san,
    fenAfter: chess.fen(),
    pieceName: NOMINATIVE[movingPiece.type],
    captured: move.captured ?? null,
    isFork,
    forkNames: [...new Set(forkTargets.map((m) => ACCUSATIVE[m.captured!]))].join(" und "),
    isCheck: inCheck,
    isMate: chess.isCheckmate(),
  };
}

function factsToSentence(f: MoveFacts): string {
  const parts: string[] = [];
  if (f.captured) parts.push(`schlägt ${ACCUSATIVE[f.captured] ?? "eine Figur"}`);
  if (f.isFork) parts.push(`greift gleichzeitig ${f.forkNames} an (Gabel)`);
  if (f.isCheck) parts.push("gibt Schach");
  if (f.isMate) parts.push("setzt matt");
  if (parts.length === 0) parts.push("bereitet die Stellung vor, ohne direkt Material zu gewinnen");
  return `${f.pieceName} ${f.san}: ${parts.join(", ")}.`;
}

/** Beschreibt in einem Satz, was ein einzelner Zug an dieser Stellung konkret bewirkt. */
export function describeMove(fenBefore: string, uci: string): string {
  const facts = moveFacts(fenBefore, uci);
  return facts ? factsToSentence(facts) : "Zug nicht auswertbar.";
}

/**
 * Erzählt den vollständigen Gedanken hinter einer kurzen Zugfolge (bis zu 4 Halbzüge):
 * was der erste Zug bewirkt, wie der Gegner darauf so gut wie gezwungen ist zu
 * antworten, und was der eigene Folgezug danach erreicht.
 */
export function describeLine(fenBefore: string, uciMoves: string[] | undefined, moverColor: "w" | "b"): string {
  if (!uciMoves || uciMoves.length === 0) return "Keine Lösungsvariante verfügbar.";
  const sentences: string[] = [];
  let fen = fenBefore;
  let ownMoveIndex = 0;
  for (let i = 0; i < Math.min(uciMoves.length, 4); i++) {
    const facts = moveFacts(fen, uciMoves[i]);
    if (!facts) break;
    const isOwnMove = fen.split(" ")[1] === moverColor;
    if (isOwnMove) {
      ownMoveIndex++;
      // Im Deutschen werden Substantive immer großgeschrieben, auch mitten im Satz –
      // deshalb hier NICHT wie im Englischen üblich kleinschreiben.
      sentences.push(ownMoveIndex === 1 ? factsToSentence(facts) : `Danach: ${factsToSentence(facts)}`);
    } else {
      sentences.push(`Der Gegner ist praktisch gezwungen, mit ${facts.san} zu antworten.`);
    }
    fen = facts.fenAfter;
    if (facts.isMate) break;
  }
  return sentences.join(" ");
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
