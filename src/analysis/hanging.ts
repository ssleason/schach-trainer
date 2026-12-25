import { Chess, type Square } from "chess.js";

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function withTurn(fen: string, turn: "w" | "b"): string {
  const parts = fen.split(" ");
  parts[1] = turn;
  return parts.join(" ");
}

/**
 * Schätzt (ohne volle SEE-Berechnung), wie viel Material `pieceColor` auf `square`
 * verliert, wenn der Gegner dort sofort zuschlägt – betrachtet nur eine
 * Schlagfolge (Angreifer, dann günstigster Rückschlag). Reicht für die
 * typischen Anfänger-Fehler ("Figur eingestellt"), nicht für tiefe SEE-Ketten.
 * Gibt 0 zurück, wenn die Stellung dafür nicht sauber auswertbar ist.
 */
export function estimateNetLossOnSquare(
  fen: string,
  square: Square,
  pieceColor: "white" | "black",
): number {
  const defColor = pieceColor === "white" ? "w" : "b";
  const atkColor = pieceColor === "white" ? "b" : "w";

  const pieceBefore = new Chess(fen).get(square);
  if (!pieceBefore || pieceBefore.color !== defColor) return 0;
  const pieceValue = VALUES[pieceBefore.type] ?? 0;
  if (pieceValue === 0) return 0; // König zählt hier nicht

  let attackerFen: Chess;
  try {
    attackerFen = new Chess(withTurn(fen, atkColor));
  } catch {
    return 0;
  }
  const attackerCaptures = attackerFen
    .moves({ verbose: true })
    .filter((m) => m.to === square && (m.flags.includes("c") || m.flags.includes("e")));
  if (attackerCaptures.length === 0) return 0;

  // Günstigster Angreifer (kleinste eigene Figur) zuerst.
  attackerCaptures.sort((a, b) => (VALUES[a.piece] ?? 0) - (VALUES[b.piece] ?? 0));
  const bestAttack = attackerCaptures[0];
  const attackerValue = VALUES[bestAttack.piece] ?? 0;

  const afterAttack = new Chess(withTurn(fen, atkColor));
  afterAttack.move({ from: bestAttack.from, to: bestAttack.to, promotion: bestAttack.promotion });
  // Zug ist jetzt am Verteidiger (chess.js wechselt automatisch).
  const defenderRecaptures = afterAttack
    .moves({ verbose: true })
    .filter((m) => m.to === square && (m.flags.includes("c") || m.flags.includes("e")));

  if (defenderRecaptures.length === 0) {
    return pieceValue; // Figur ist ersatzlos weg
  }
  defenderRecaptures.sort((a, b) => (VALUES[a.piece] ?? 0) - (VALUES[b.piece] ?? 0));
  // Verteidiger schlägt zurück: Verlust = eigene Figur - gegnerische Angriffsfigur.
  return Math.max(0, pieceValue - attackerValue);
}

export function squareFromUci(uci: string, part: "from" | "to"): Square {
  return (part === "from" ? uci.slice(0, 2) : uci.slice(2, 4)) as Square;
}

/** Materialwert der Figur auf `square` (0 wenn leer oder König). */
export function pieceValueOn(fen: string, square: Square): number {
  const piece = new Chess(fen).get(square);
  return piece ? (VALUES[piece.type] ?? 0) : 0;
}
