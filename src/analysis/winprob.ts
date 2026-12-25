// Lichess-Formel: https://lichess.org/page/accuracy
// winPercent (aus Sicht Weiß) = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
const K = -0.00368208;

export function winPercentFromCpWhite(cp: number): number {
  const raw = 50 + 50 * (2 / (1 + Math.exp(K * cp)) - 1);
  return clamp(raw, 0, 100);
}

/** cp/mate sind immer aus Sicht Weiß (UCI-Konvention aus Sicht des Ziehenden -> hier bereits umgerechnet). */
export function winPercentWhite(cp: number | null, mate: number | null): number {
  if (mate !== null) {
    // Matt für Weiß -> nahe 100, Matt für Schwarz -> nahe 0. Je kürzer der Weg, desto extremer.
    if (mate === 0) return mate >= 0 ? 100 : 0;
    const extremity = Math.min(1, 1 / Math.abs(mate) + 0.85);
    return mate > 0 ? 100 - (1 - extremity) * 2 : (1 - extremity) * 2;
  }
  if (cp === null) return 50;
  return winPercentFromCpWhite(cp);
}

/** Rechnet auf die Perspektive einer Seite um (100 = sicherer Gewinn für diese Seite). */
export function winPercentForSide(
  cp: number | null,
  mate: number | null,
  side: "white" | "black",
): number {
  const whiteView = winPercentWhite(cp, mate);
  return side === "white" ? whiteView : 100 - whiteView;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
