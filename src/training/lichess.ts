import type { ErrorType, TrainingItem } from "../types";
import { getTrainingItem, saveTrainingItems } from "../db";

// Zuordnung unserer Fehlertypen zu Lichess-Puzzle-Themen (angle-Parameter der API).
// Bei "kurze_taktik_verpasst" wechseln wir zwischen den vier genannten Mustern durch.
const THEME_MAP: Record<ErrorType, string[]> = {
  eigene_figur_eingestellt: ["hangingPiece"],
  haengende_figur_nicht_geschlagen: ["hangingPiece"],
  drohung_uebersehen: ["defensiveMove"],
  kurze_taktik_verpasst: ["fork", "pin", "skewer", "discoveredAttack"],
  tiefere_taktik_verpasst: ["long", "sacrifice"],
  matt_verpasst: ["mateIn1", "mateIn2"],
  matt_zugelassen: ["mateIn1"],
  schlechter_abtausch: ["advantage"],
  eroeffnungsproblem: ["opening"],
  endspielfehler: ["endgame"],
  positionell_unklar: ["advantage"],
};

interface LichessPuzzleResponse {
  game: { pgn: string };
  puzzle: {
    id: string;
    rating: number;
    solution: string[];
    themes: string[];
    fen: string;
    initialPly: number;
  };
}

async function fetchOnePuzzle(theme: string): Promise<LichessPuzzleResponse | null> {
  try {
    const res = await fetch(
      `https://lichess.org/api/puzzle/next?angle=${encodeURIComponent(theme)}&difficulty=easier`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) return null;
    return (await res.json()) as LichessPuzzleResponse;
  } catch {
    return null;
  }
}

/**
 * Holt EIN neues Lichess-Puzzle zum gewählten Fehlertyp (nach Thema gefiltert, möglichst
 * niedrige Schwierigkeit). Die Lichess-Wertung bleibt die Original-Lichess-Skala, die mit
 * Chess.com-Blitz nicht direkt vergleichbar ist – wir zeigen sie so, wie sie ist.
 * Ergebnis wird als TrainingItem in IndexedDB zwischengespeichert (einmal geladen, offline nutzbar).
 */
export async function fetchLichessTaskFor(errorType: ErrorType): Promise<TrainingItem | null> {
  const themes = THEME_MAP[errorType];
  const theme = themes[Math.floor(Math.random() * themes.length)];
  const data = await fetchOnePuzzle(theme);
  if (!data) return null;

  const id = `lichess_${data.puzzle.id}`;
  const existing = await getTrainingItem(id);
  if (existing) return existing;

  const item: TrainingItem = {
    id,
    kind: "lichess",
    createdAt: Date.now(),
    lichessPuzzleId: data.puzzle.id,
    fen: data.puzzle.fen,
    mover: data.puzzle.fen.split(" ")[1] === "w" ? "white" : "black",
    acceptableUci: [data.puzzle.solution[0]],
    refutationPv: data.puzzle.solution,
    errorType,
  };
  await saveTrainingItems([item]);
  return item;
}

export function lichessPuzzleUrl(item: TrainingItem): string | null {
  return item.lichessPuzzleId ? `https://lichess.org/training/${item.lichessPuzzleId}` : null;
}
