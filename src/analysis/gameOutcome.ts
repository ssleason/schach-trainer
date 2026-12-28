// Ordnet jeder nicht gewonnenen Partie GENAU EINEN Pfeiler als Hauptgrund zu (oder keinen,
// dann "Sonstiges"). Das ist die Grundlage für "verschenkte Partiepunkte" (homeStats/report.ts):
// eine Partie darf dabei nur einmal zählen, nie für mehrere Pfeiler gleichzeitig.
import type { GameRecord, GameTag, MoveAnalysis, Pillar, Thresholds } from "../types";
import { computeInstantFacts, type InstantGameFacts } from "./instantFacts";
import { pillarForErrorType } from "./pillars";

const MATERIAL_LEAD_PAWNS = 3;

export interface GameOutcome {
  gameId: string;
  /** 1 = Niederlage, 0.5 = Remis, 0 = Sieg (verschenkt nichts, wird nie einem Pfeiler zugeordnet). */
  pointsLost: 0 | 0.5 | 1;
  tags: GameTag[];
  /** Hauptgrund, warum kein Sieg – null heißt "Sonstiges" (uneindeutig) ODER noch nicht analysiert. */
  pillar: Pillar | null;
  /** true, solange für diese Partie noch keine einzige Engine-Auswertung vorliegt. */
  pending: boolean;
  instant: InstantGameFacts | null;
  /** Bei verloren_grober_fehler/zu identifizierender Zug, fürs Beispiel im Bericht. */
  decisiveMove: MoveAnalysis | null;
}

/**
 * `moves` muss bereits auf die eigenen Züge dieser einen Partie gefiltert sein
 * (siehe `getMyMoves` in db.ts), sortiert ist nicht nötig.
 */
export function computeGameOutcome(game: GameRecord, myMoves: MoveAnalysis[], thresholds: Thresholds): GameOutcome {
  const instant = computeInstantFacts(game);
  const pointsLost: 0 | 0.5 | 1 = game.result === "loss" ? 1 : game.result === "draw" ? 0.5 : 0;

  if (pointsLost === 0) {
    return { gameId: game.id, pointsLost, tags: [], pillar: null, pending: false, instant, decisiveMove: null };
  }

  const analyzed = myMoves.filter((m) => m.analysisDepth !== null);
  const pending = analyzed.length === 0;
  const hasLead = (instant?.myMaterialAtEnd ?? 0) >= MATERIAL_LEAD_PAWNS;

  // 1. Patt (geht vor allem anderen: ein verschenkter Punkt durch Patt ist immer "Matt und Patt",
  // unabhängig davon, ob zusätzlich ein Materialvorsprung verspielt wurde).
  if (instant?.endMethod === "stalemate") {
    const realTags: GameTag[] = [];
    if (hasLead) realTags.push("patt_mit_vorsprung");
    return { gameId: game.id, pointsLost, tags: realTags, pillar: "matt_und_patt", pending: false, instant, decisiveMove: null };
  }

  // 2. Zeitüberschreitung
  if (instant?.endMethod === "timeout" && game.result === "loss") {
    const realTags: GameTag[] = ["zeit_ueberschritten"];
    if (hasLead) realTags.push("zeit_verloren_mit_vorsprung");
    return { gameId: game.id, pointsLost, tags: realTags, pillar: "uhr", pending: false, instant, decisiveMove: null };
  }

  if (pending) {
    return { gameId: game.id, pointsLost, tags: [], pillar: null, pending: true, instant, decisiveMove: null };
  }

  // 3. Matt zugelassen (eigener Zug hat das Matt direkt zugelassen)
  const matLost = analyzed.find((m) => m.errorType === "matt_zugelassen");
  if (matLost) {
    return {
      gameId: game.id,
      pointsLost,
      tags: ["verloren_grober_fehler"],
      pillar: "matt_und_patt",
      pending: false,
      instant,
      decisiveMove: matLost,
    };
  }

  // 4. Vorsprung verspielt (hatte zwischendurch >=70% Gewinnwahrscheinlichkeit, dann grob verschlechtert)
  const squandered = analyzed
    .filter((m) => m.tags.includes("vorteil_verspielt"))
    .sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0))[0];
  if (squandered) {
    return {
      gameId: game.id,
      pointsLost,
      tags: ["gewinnstellung_verspielt"],
      pillar: "vorsprung_heimbringen",
      pending: false,
      instant,
      decisiveMove: squandered,
    };
  }

  // 5. Größter einzelner grober Fehler (>= Blunder-Schwelle), Pfeiler über dessen ErrorType
  const worstBlunder = analyzed
    .filter((m) => (m.winProbLoss ?? 0) >= thresholds.blunderPp && m.errorType !== null)
    .sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0))[0];
  if (worstBlunder?.errorType) {
    const pillar = pillarForErrorType(worstBlunder.errorType);
    return {
      gameId: game.id,
      pointsLost,
      tags: ["verloren_grober_fehler"],
      pillar,
      pending: false,
      instant,
      decisiveMove: worstBlunder,
    };
  }

  // 6. Kein einzelner Fehler erkennbar, aber trotzdem nicht gewonnen: langsam überspielt / unklar
  return {
    gameId: game.id,
    pointsLost,
    tags: ["langsam_ueberspielt"],
    pillar: null,
    pending: false,
    instant,
    decisiveMove: null,
  };
}
