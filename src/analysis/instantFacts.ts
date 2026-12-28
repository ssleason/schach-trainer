// Sofort-Auswertung ganz ohne Engine: Ergebnis-Art, Material am Partieende, Rochade,
// Zeitverbrauch – direkt aus dem gespeicherten PGN. Läuft für alle Partien in Sekunden,
// noch bevor Stockfish überhaupt startet (siehe Spezifikation "Analyse ohne Handarbeit").
import type { GameRecord } from "../types";
import { parseSingleGame } from "../pgn";
import { materialBalance } from "./material";

export type EndMethod =
  | "checkmate"
  | "resignation"
  | "timeout"
  | "stalemate"
  | "agreement"
  | "insufficient_material_timeout"
  | "abandoned"
  | "other";

export interface InstantGameFacts {
  endMethod: EndMethod;
  /** Signiert aus meiner Sicht, in Bauerneinheiten, Stand nach dem letzten gespielten Zug. */
  myMaterialAtEnd: number;
  castledBy10: boolean;
  myMoveCount: number;
  under3sCount: number;
  under3sShare: number; // 0..1, null-Uhrzeiten werden nicht mitgezählt
  /** Restzeit bei meinem letzten Zug der Partie (null, wenn keine Uhrzeiten vorliegen). */
  lastClockLeftMine: number | null;
}

function classifyEndMethod(terminationRaw: string | undefined, myUsername: string | undefined): EndMethod {
  const t = (terminationRaw ?? "").toLowerCase();
  if (t.includes("stalemate")) return "stalemate";
  if (t.includes("timeout vs insufficient material")) return "insufficient_material_timeout";
  if (t.includes("agreement")) return "agreement";
  if (t.includes("abandoned")) return "abandoned";
  if (t.includes("checkmate")) return "checkmate";
  if (t.includes("resignation")) return "resignation";
  if (t.includes("on time") || (t.includes("time") && !t.includes("insufficient"))) return "timeout";
  void myUsername;
  return "other";
}

/**
 * Rechnet die Sofort-Fakten einer Partie aus ihrem gespeicherten PGN. Gibt `null` zurück,
 * wenn das PGN nicht lesbar ist (z.B. beschädigter Upload) – dann bleibt die Partie ohne
 * diese Zusatzinfos, aber die Stockfish-Analyse läuft trotzdem normal weiter.
 */
export function computeInstantFacts(game: GameRecord): InstantGameFacts | null {
  const parsed = parseSingleGame(game.pgn);
  if (!parsed || parsed.moves.length === 0) return null;

  const endMethod = classifyEndMethod(parsed.headers.Termination, undefined);

  const lastMove = parsed.moves[parsed.moves.length - 1];
  const balance = materialBalance(lastMove.fenAfter);
  const myMaterialAtEnd = game.myColor === "white" ? balance.white - balance.black : balance.black - balance.white;

  let castledBy10 = false;
  let myMoveCount = 0;
  let under3sCount = 0;
  let under3sTotal = 0;
  let lastClockLeftMine: number | null = null;
  let prevMyClock: number | null = null;

  for (const m of parsed.moves) {
    if (m.mover !== game.myColor) continue;
    myMoveCount++;
    if (m.moveNumber <= 10 && m.san.includes("O-O")) castledBy10 = true;

    if (m.clockSecondsLeft !== null) {
      lastClockLeftMine = m.clockSecondsLeft;
      const baseline = prevMyClock ?? game.baseSeconds;
      const spent = baseline - m.clockSecondsLeft + game.incrementSeconds;
      under3sTotal++;
      if (spent >= 0 && spent < 3) under3sCount++;
      prevMyClock = m.clockSecondsLeft;
    }
  }

  return {
    endMethod,
    myMaterialAtEnd,
    castledBy10,
    myMoveCount,
    under3sCount,
    under3sShare: under3sTotal > 0 ? under3sCount / under3sTotal : 0,
    lastClockLeftMine,
  };
}
