import { Chess } from "chess.js";
import { winPercentWhite } from "../analysis/winprob";

/** Wandelt eine UCI-Zugfolge ab einer Stellung in lesbare SAN-Notation um. */
export function uciLineToSan(fen: string, uciMoves: string[] | null | undefined, limit = 6): string {
  if (!uciMoves || uciMoves.length === 0) return "–";
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of uciMoves.slice(0, limit)) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci.slice(4) : undefined;
    try {
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      sans.push(m.san);
    } catch {
      break;
    }
  }
  return sans.join(" ") || "–";
}

export const PHASE_LABELS: Record<string, string> = {
  eroeffnung: "Eröffnung",
  mittelspiel: "Mittelspiel",
  endspiel: "Endspiel",
};

export const MOVE_TAG_LABELS: Record<string, string> = {
  ...PHASE_LABELS,
  unter_30s: "unter 30 Sekunden",
  zu_schnell_gezogen: "zu schnell gezogen",
  vorteil_verspielt: "Vorteil verspielt",
};

export function formatEval(cp: number | null, mate: number | null): string {
  if (mate !== null) return mate > 0 ? `Matt in ${mate}` : `Matt in ${Math.abs(mate)} (Gegner)`;
  if (cp === null) return "–";
  const pawns = cp / 100;
  return (pawns > 0 ? "+" : "") + pawns.toFixed(2);
}

export function formatWinProbWhite(cp: number | null, mate: number | null): string {
  return `${winPercentWhite(cp, mate).toFixed(0)}%`;
}

export function formatDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatClock(seconds: number | null): string {
  if (seconds === null) return "–";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
