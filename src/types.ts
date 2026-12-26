// Zentrale Datentypen der App.

export type TimeClass = "blitz";
export type Source = "chesscom" | "pgn";

export interface GameRecord {
  id: string; // chess.com uuid ODER Hash aus PGN-Inhalt (Dedupe-Schlüssel)
  source: Source;
  pgn: string;
  white: string;
  black: string;
  myColor: "white" | "black";
  result: "win" | "loss" | "draw";
  endTime: number; // Unix-Sekunden
  rated: boolean;
  timeClass: TimeClass | "other";
  baseSeconds: number; // z.B. 180 oder 300
  incrementSeconds: number; // 0 = ohne Inkrement
  lostOnTime: boolean;
  myRatingAfter?: number;
  opponentRating?: number;
  importedAt: number;
}

export interface ClockEntry {
  ply: number;
  secondsLeft: number | null; // null wenn %clk fehlt
}

// Ein Halbzug mit allen Analyse-Infos (nach Analyse befüllt)
export interface MoveAnalysis {
  gameId: string;
  ply: number; // 0-basiert, 0 = erster Zug Weiß
  moveNumber: number; // volle Zugnummer (1,1,2,2,...)
  mover: "white" | "black";
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  clockSecondsLeft: number | null;

  // Engine-Ergebnisse (nach Analyse)
  evalBeforeCp: number | null; // aus Sicht Weiß, null falls Matt
  evalBeforeMate: number | null; // Matt in N Zügen, Vorzeichen = wer mattet (positiv = Weiß)
  evalAfterCp: number | null;
  evalAfterMate: number | null;
  bestMoveUci: string | null; // bester Zug an fenBefore
  bestPv: string[] | null; // UCI-Zugfolge der besten Variante
  multipv: { uci: string; cp: number | null; mate: number | null }[] | null; // nur bei kritischen Stellungen
  punishPv: string[] | null; // Gegner-Antwort-PV nach fenAfter (wie bestraft Gegner)
  nodesUsed: number | null;
  analysisDepth: "fast" | "deep" | null;

  winProbBefore: number | null; // 0..100, aus Sicht des Ziehenden
  winProbAfter: number | null; // 0..100, aus Sicht des Ziehenden
  winProbLoss: number | null; // winProbBefore - winProbAfter, >=0 heißt Verschlechterung

  errorType: ErrorType | null;
  tags: MoveTag[];
}

export type ErrorType =
  | "eigene_figur_eingestellt"
  | "drohung_uebersehen"
  | "haengende_figur_nicht_geschlagen"
  | "kurze_taktik_verpasst"
  | "tiefere_taktik_verpasst"
  | "matt_verpasst"
  | "matt_zugelassen"
  | "schlechter_abtausch"
  | "eroeffnungsproblem"
  | "endspielfehler"
  | "positionell_unklar";

export type MoveTag =
  | "eroeffnung"
  | "mittelspiel"
  | "endspiel"
  | "unter_30s"
  | "zu_schnell_gezogen"
  | "vorteil_verspielt";

export type GameTag =
  | "verloren_grober_fehler"
  | "langsam_ueberspielt"
  | "gewinnstellung_verspielt"
  | "zeit_ueberschritten";

export interface AnalysisProgress {
  gameId: string;
  totalPlies: number;
  analyzedPlies: number;
  stage: "fast" | "deep" | "done";
}

export interface Thresholds {
  mistakePp: number; // ab hier "Fehler" (Standard 10)
  blunderPp: number; // ab hier "grober Fehler" (Standard 15)
  fastNodes: number;
  deepNodes: number;
  deepMultiPv: number;
  openingMoveLimit: number; // volle Züge, bis wohin "Eröffnung" zählt
  lowTimeSeconds: number; // "unter 30 Sekunden"
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  mistakePp: 10,
  blunderPp: 15,
  fastNodes: 150_000,
  deepNodes: 1_200_000,
  deepMultiPv: 3,
  openingMoveLimit: 10,
  lowTimeSeconds: 30,
};

// --- Training (Phase 2) ---

export type TrainingKind = "own_error" | "own_threat" | "own_advantage" | "lichess";

export interface SrsState {
  dueAt: number; // Unix-Millisekunden
  intervalDays: number;
  ease: number; // 1.3 .. 2.8, wie bei SM-2
  reps: number;
  lapses: number;
}

export interface TrainingItem {
  id: string;
  kind: TrainingKind;
  createdAt: number;

  // Herkunft (für "eigene Stellungen zuerst" und Verlinkung zur Partie)
  gameId?: string;
  ply?: number;
  lichessPuzzleId?: string;

  fen: string;
  mover: "white" | "black"; // wer am Zug ist (= wer die Aufgabe löst)

  // own_error / lichess: akzeptierte Lösungszüge (UCI) + Erklärung
  acceptableUci?: string[];
  solutionPv?: string[]; // vollständige Lösungsvariante AB `fen` (für die Anzeige "Lösung: ...")
  errorType?: ErrorType;

  // own_threat: existiert an dieser Stellung eine konkrete Drohung des Gegners?
  hasThreat?: boolean;
  threatUci?: string | null;

  // own_advantage: Startstellung zum Weiterspielen gegen die Engine, kein fester Lösungszug
}

export interface TrainingReview {
  itemId: string;
  srs: SrsState;
  history: { at: number; correct: boolean; timed: boolean }[];
}

// --- Vergleichsdaten bis 2000 (Phase 3) ---

export interface BenchmarkErrorStat {
  count: number;
  per100Moves: number;
  avgWinProbLoss: number;
}

export interface BenchmarkBand {
  ratingBand: number;
  samplePlayers: number;
  sampleGames: number;
  sampleMoves: number;
  perType: Partial<Record<ErrorType, BenchmarkErrorStat>>;
}

export interface BenchmarkData {
  version: 1;
  generatedAt: number;
  myUsername: string;
  myRatingAtGeneration: number;
  bands: BenchmarkBand[];
}

// --- "Was 2000er sehen" (Phase 4, Maia-3) ---

export interface MaiaFinding {
  gameId: string;
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  myProb: number; // Wahrscheinlichkeit, dass Maia auf meinem (geschätzten) Niveau diesen Zug spielt
  targetProb: number; // ... auf 2000 (geschätzt)
  gap: number; // targetProb - myProb
  errorType: ErrorType | null;
}

export interface MaiaFindingsData {
  computedAt: number;
  myRatingUsed: number;
  myLichessEstimate: number;
  targetLichessEstimate: number;
  findings: MaiaFinding[];
}

// --- Fortschritt / Fokus-Verlauf (Phase 3) ---

export interface FocusHistoryEntry {
  errorType: ErrorType;
  startedAt: number;
  startedAtGameCount: number; // Anzahl analysierter Partien zu dem Zeitpunkt
}
