import { Chess, type Square } from "chess.js";
import type { GameRecord, MoveAnalysis, TrainingItem } from "../types";
import { winPercentFromCpWhite } from "../analysis/winprob";
import { newSrsState } from "./srs";

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ACCEPT_TOLERANCE_PP = 5;
const HANG_THRESHOLD_PAWNS = 2;

function moverWinProb(cp: number | null, mate: number | null): number {
  if (mate !== null) return mate > 0 ? 100 : 0;
  if (cp === null) return 50;
  return winPercentFromCpWhite(cp);
}

/** Aufgaben aus eigenen Fehlern: Lösungszug = alle annähernd gleich guten Züge aus MultiPV. */
export function generateOwnErrorTasks(myErrorMoves: MoveAnalysis[]): TrainingItem[] {
  const out: TrainingItem[] = [];
  for (const m of myErrorMoves) {
    if (!m.errorType || !m.multipv || m.multipv.length === 0) continue;
    const bestWinProb = Math.max(...m.multipv.map((l) => moverWinProb(l.cp, l.mate)));
    const acceptable = m.multipv
      .filter((l) => moverWinProb(l.cp, l.mate) >= bestWinProb - ACCEPT_TOLERANCE_PP)
      .map((l) => l.uci);
    if (m.bestMoveUci && !acceptable.includes(m.bestMoveUci)) acceptable.push(m.bestMoveUci);
    if (acceptable.length === 0) continue;
    out.push({
      id: `own_error_${m.gameId}_${m.ply}`,
      kind: "own_error",
      createdAt: Date.now(),
      gameId: m.gameId,
      ply: m.ply,
      fen: m.fenBefore,
      mover: m.mover,
      acceptableUci: acceptable,
      refutationPv: m.punishPv ?? undefined,
      errorType: m.errorType,
    });
  }
  return out;
}

/** Sucht die günstigste gegnerische Schlagmöglichkeit auf eine Figur von `color`. */
function findThreat(fen: string, color: "white" | "black"): { square: Square; uci: string } | null {
  const atk = color === "white" ? "b" : "w";
  const parts = fen.split(" ");
  parts[1] = atk;
  let chess: Chess;
  try {
    chess = new Chess(parts.join(" "));
  } catch {
    return null;
  }
  // Nur spürbare Drohungen zählen (mind. eine leichte Figur) – ein einfacher Bauerntausch
  // ist keine "konkrete Drohung" im Sinn der Übung.
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.flags.includes("c") || m.flags.includes("e"))
    .map((m) => ({ ...m, victimValue: VALUES[m.captured ?? "p"] ?? 0, attackerValue: VALUES[m.piece] ?? 0 }))
    .filter((m) => m.victimValue >= HANG_THRESHOLD_PAWNS && m.victimValue >= m.attackerValue - 1);
  if (captures.length === 0) return null;
  captures.sort((a, b) => b.victimValue - a.victimValue);
  const best = captures[0];
  return { square: best.to as Square, uci: `${best.from}${best.to}` };
}

/**
 * Drohungs-Check: gemischte Stellungen MIT und OHNE echte Drohung des Gegners,
 * jeweils direkt vor einem eigenen Zug aus echten Partien.
 */
export function generateThreatChecks(myMoves: MoveAnalysis[]): TrainingItem[] {
  const threatItems: TrainingItem[] = [];
  const noThreatItems: TrainingItem[] = [];
  const seen = new Set<string>();
  for (const m of myMoves) {
    if (m.analysisDepth === null) continue; // nur wirklich ausgewertete Stellungen verwenden
    const key = `${m.gameId}_${m.ply}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const threat = findThreat(m.fenBefore, m.mover);
    // Eine Drohung ist unabhängig davon, ob ich sie in der Partie erkannt habe – beide
    // Fälle (erkannt und nicht erkannt) sind gültige "Ja, es droht etwas"-Beispiele.
    if (!threat && m.errorType !== null) continue; // uneindeutige Stellung ohne erkannte Drohung ausblenden
    const item: TrainingItem = {
      id: `own_threat_${m.gameId}_${m.ply}`,
      kind: "own_threat",
      createdAt: Date.now(),
      gameId: m.gameId,
      ply: m.ply,
      fen: m.fenBefore,
      mover: m.mover,
      hasThreat: !!threat,
      threatUci: threat?.uci ?? null,
    };
    (threat ? threatItems : noThreatItems).push(item);
  }
  // Gemischt halten statt überwiegend "keine Drohung", sonst kann man einfach immer "Nein" raten.
  return [...threatItems, ...noThreatItems.slice(0, Math.max(threatItems.length * 2, 3))];
}

/** Vorteil verwerten: je Partie die früheste Stellung, in der ich klar gewonnen stand. */
export function generateAdvantageDrills(myMoves: MoveAnalysis[]): TrainingItem[] {
  const byGame = new Map<string, MoveAnalysis[]>();
  for (const m of myMoves) {
    const list = byGame.get(m.gameId) ?? [];
    list.push(m);
    byGame.set(m.gameId, list);
  }
  const out: TrainingItem[] = [];
  for (const [gameId, list] of byGame) {
    list.sort((a, b) => a.ply - b.ply);
    const winning = list.find(
      (m, i) => (m.winProbAfter ?? 0) >= 80 && i < list.length - 4, // noch genug Partie übrig zum Üben
    );
    if (!winning) continue;
    out.push({
      id: `own_advantage_${gameId}_${winning.ply}`,
      kind: "own_advantage",
      createdAt: Date.now(),
      gameId,
      ply: winning.ply,
      fen: winning.fenAfter,
      mover: winning.mover,
    });
  }
  return out;
}

export function generateAllOwnTasks(myMoves: MoveAnalysis[], _games: GameRecord[]): TrainingItem[] {
  const errorMoves = myMoves.filter((m) => m.errorType !== null);
  return [
    ...generateOwnErrorTasks(errorMoves),
    ...generateThreatChecks(myMoves),
    ...generateAdvantageDrills(myMoves),
  ];
}

export function initialSrsFor(items: TrainingItem[]): { itemId: string; srs: ReturnType<typeof newSrsState> }[] {
  return items.map((it) => ({ itemId: it.id, srs: newSrsState() }));
}
