/**
 * Maia-3 wurde mit Lichess-Partien trainiert und erwartet Lichess-Wertungen.
 * Es gibt keine offizielle, exakte Umrechnung von Chess.com-Blitz zu Lichess-Blitz –
 * das hier ist eine grobe, häufig zitierte Schätzung (Lichess-Wertungen liegen in
 * vergleichbaren Spielstärken meist etwas höher). Wird überall, wo sie verwendet
 * wird, als Schätzung gekennzeichnet (siehe Vorgabe).
 */
const ESTIMATED_OFFSET = 100;

export function estimateLichessRating(chesscomBlitzRating: number): number {
  return Math.round(chesscomBlitzRating + ESTIMATED_OFFSET);
}

export const RATING_CONVERSION_NOTE =
  "Chess.com- und Lichess-Wertungen sind nicht direkt vergleichbar. Hier nur grob geschätzt umgerechnet.";
