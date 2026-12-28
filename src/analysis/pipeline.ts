import { Chess } from "chess.js";
import { getEngine } from "../engine/client";
import type { AnalyzeResult } from "../engine/client";
import { getMoves, saveMoves, getThresholds } from "../db";
import type { MoveAnalysis, Thresholds, AnalysisProgress } from "../types";
import { winPercentWhite, winPercentForSide } from "./winprob";
import { classifyError } from "./errorRules";
import { detectPhase } from "./material";

function sideToMoveOf(fen: string): "white" | "black" {
  return fen.split(" ")[1] === "w" ? "white" : "black";
}

/**
 * Nach Matt/Patt gibt es keine Engine-Bewertung der Folgestellung (keine Züge mehr).
 * Ohne diese Korrektur würde das wie eine neutrale 50%-Stellung aussehen und ein
 * mattsetzender Zug fälschlich als Fehler gewertet werden.
 */
export function terminalWinProbOverride(fenAfter: string): number | null {
  const chess = new Chess(fenAfter);
  if (chess.isCheckmate()) return 100; // der Ziehende hat soeben mattgesetzt
  if (chess.isDraw() || chess.isStalemate()) return 50;
  return null;
}

function cpWhiteFrom(result: AnalyzeResult, fen: string): { cp: number | null; mate: number | null } {
  const top = result.lines.find((l) => l.multipv === 1) ?? result.lines[0];
  if (!top) return { cp: null, mate: null };
  const toMove = sideToMoveOf(fen);
  const sign = toMove === "white" ? 1 : -1;
  return {
    cp: top.cp !== null ? sign * top.cp : null,
    mate: top.mate !== null ? sign * top.mate : null,
  };
}

export type ProgressCb = (p: AnalysisProgress) => void;

/** Läuft einmal über eine Partie: schneller Durchlauf, dann vertiefte Prüfung kritischer Züge. */
export async function analyzeGame(
  gameId: string,
  onProgress?: ProgressCb,
  shouldPause?: () => boolean,
): Promise<void> {
  const thresholds = await getThresholds();
  const engine = getEngine();
  await engine.init();

  let moves = await getMoves(gameId);
  if (moves.length === 0) return;

  const alreadyEvaluated = moves.every((m) => m.analysisDepth !== null);

  if (!alreadyEvaluated) {
    // --- Stufe 1: schneller Durchlauf. Eine Auswertung pro Stellung (fenBefore jedes
    // Zugs + fenAfter des letzten Zugs), daraus ergeben sich Vorher-, Nachher- und
    // Bestrafungs-Infos für alle Züge ohne doppelte Engine-Aufrufe.
    const fens: string[] = moves.map((m) => m.fenBefore);
    fens.push(moves[moves.length - 1].fenAfter);

    const posEval = new Map<string, AnalyzeResult>();
    for (let i = 0; i < fens.length; i++) {
      if (shouldPause?.()) return;
      const fen = fens[i];
      if (!posEval.has(fen)) {
        const result = await engine.analyze(fen, { nodes: thresholds.fastNodes, multiPv: 1 });
        posEval.set(fen, result);
      }
      onProgress?.({ gameId, totalPlies: moves.length, analyzedPlies: Math.min(i + 1, moves.length), stage: "fast" });
    }

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const before = posEval.get(m.fenBefore)!;
      const after = posEval.get(m.fenAfter)!;
      const beforeConv = cpWhiteFrom(before, m.fenBefore);
      const afterConv = cpWhiteFrom(after, m.fenAfter);

      m.evalBeforeCp = beforeConv.cp;
      m.evalBeforeMate = beforeConv.mate;
      m.evalAfterCp = afterConv.cp;
      m.evalAfterMate = afterConv.mate;
      m.bestMoveUci = before.bestMoveUci;
      m.bestPv = before.lines.find((l) => l.multipv === 1)?.pv ?? null;
      m.punishPv = after.lines.find((l) => l.multipv === 1)?.pv ?? null;
      m.nodesUsed = before.nodes;
      m.analysisDepth = "fast";

      m.winProbBefore = winPercentForSide(m.evalBeforeCp, m.evalBeforeMate, m.mover);
      m.winProbAfter = terminalWinProbOverride(m.fenAfter) ?? winPercentForSide(m.evalAfterCp, m.evalAfterMate, m.mover);
      m.winProbLoss = m.winProbBefore - m.winProbAfter;
    }
    await saveMoves(moves);
  }

  // --- Stufe 2: kritische Stellungen (Verlust >= Fehler-Schwelle) vertieft mit MultiPV.
  const criticalIndices = moves
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => (m.winProbLoss ?? 0) >= thresholds.mistakePp)
    .map(({ i }) => i);

  for (let idx = 0; idx < criticalIndices.length; idx++) {
    if (shouldPause?.()) return;
    const i = criticalIndices[idx];
    const m = moves[i];
    if (m.analysisDepth === "deep") {
      onProgress?.({ gameId, totalPlies: moves.length, analyzedPlies: idx + 1, stage: "deep" });
      continue;
    }

    const deepBefore = await engine.analyze(m.fenBefore, {
      nodes: thresholds.deepNodes,
      multiPv: thresholds.deepMultiPv,
    });
    const deepAfter = await engine.analyze(m.fenAfter, {
      nodes: thresholds.deepNodes,
      multiPv: 1,
    });

    const beforeConv = cpWhiteFrom(deepBefore, m.fenBefore);
    const afterConv = cpWhiteFrom(deepAfter, m.fenAfter);
    m.evalBeforeCp = beforeConv.cp;
    m.evalBeforeMate = beforeConv.mate;
    m.evalAfterCp = afterConv.cp;
    m.evalAfterMate = afterConv.mate;
    m.bestMoveUci = deepBefore.bestMoveUci;
    m.bestPv = deepBefore.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.punishPv = deepAfter.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.multipv = deepBefore.lines.map((l) => ({ uci: l.pv[0], cp: l.cp, mate: l.mate }));
    m.nodesUsed = deepBefore.nodes;
    m.analysisDepth = "deep";

    m.winProbBefore = winPercentForSide(m.evalBeforeCp, m.evalBeforeMate, m.mover);
    m.winProbAfter = terminalWinProbOverride(m.fenAfter) ?? winPercentForSide(m.evalAfterCp, m.evalAfterMate, m.mover);
    m.winProbLoss = m.winProbBefore - m.winProbAfter;

    if (m.winProbLoss >= thresholds.mistakePp) {
      const { errorType, tags } = classifyError(m, thresholds);
      m.errorType = errorType;
      m.tags = tags;
    } else {
      m.errorType = null;
      m.tags = [];
    }

    await saveMoves([m]);
    onProgress?.({
      gameId,
      totalPlies: moves.length,
      analyzedPlies: idx + 1,
      stage: "deep",
    });
  }

  // Nicht-kritische Züge bekommen trotzdem ihre Phasen-/Zeit-Tags (ohne Fehlertyp).
  moves = await getMoves(gameId);
  await addContextTags(moves, thresholds);
  onProgress?.({ gameId, totalPlies: moves.length, analyzedPlies: moves.length, stage: "done" });
}

/** Zusatz-Tag "zu schnell gezogen": braucht Nachbarzüge derselben Seite, daher getrennt. */
async function addContextTags(moves: MoveAnalysis[], thresholds: Thresholds): Promise<void> {
  const toUpdate: MoveAnalysis[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const phase = detectPhase(m.fenBefore, m.moveNumber, thresholds.openingMoveLimit);
    const tags = new Set(m.tags);
    tags.add(phase);
    if (m.clockSecondsLeft !== null && m.clockSecondsLeft < thresholds.lowTimeSeconds) {
      tags.add("unter_30s");
    }
    const prevSameSide = moves[i - 2];
    if (prevSameSide && prevSameSide.clockSecondsLeft !== null && m.clockSecondsLeft !== null) {
      const timeSpent = prevSameSide.clockSecondsLeft - m.clockSecondsLeft;
      if (timeSpent >= 0 && timeSpent <= 2 && (m.winProbLoss ?? 0) >= thresholds.mistakePp) {
        tags.add("zu_schnell_gezogen");
      }
    }
    const newTags = [...tags] as MoveAnalysis["tags"];
    if (newTags.length !== m.tags.length) {
      m.tags = newTags;
      toUpdate.push(m);
    }
  }
  if (toUpdate.length) await saveMoves(toUpdate);
}

export function winProbDisplay(cp: number | null, mate: number | null): number {
  return winPercentWhite(cp, mate);
}

/**
 * Analysiert eine lose Zugliste (z.B. aus einer fremden Partie fürs Vergleichs-Skript)
 * rein im Arbeitsspeicher, ohne die App-Datenbank zu berühren. Nutzt dieselbe Engine,
 * dieselben Schwellen und dieselben Regeln wie `analyzeGame` – nur ohne Pause/Fortsetzen
 * und ohne Zwischenspeichern, weil das für einen einmaligen Stapel-Lauf nicht nötig ist.
 */
export async function analyzeMovesStandalone(
  moves: MoveAnalysis[],
  thresholds: Thresholds,
): Promise<MoveAnalysis[]> {
  if (moves.length === 0) return moves;
  const engine = getEngine();
  await engine.init();

  const fens: string[] = moves.map((m) => m.fenBefore);
  fens.push(moves[moves.length - 1].fenAfter);
  const posEval = new Map<string, AnalyzeResult>();
  for (const fen of fens) {
    if (!posEval.has(fen)) {
      posEval.set(fen, await engine.analyze(fen, { nodes: thresholds.fastNodes, multiPv: 1 }));
    }
  }

  for (const m of moves) {
    const before = posEval.get(m.fenBefore)!;
    const after = posEval.get(m.fenAfter)!;
    const beforeConv = cpWhiteFrom(before, m.fenBefore);
    const afterConv = cpWhiteFrom(after, m.fenAfter);
    m.evalBeforeCp = beforeConv.cp;
    m.evalBeforeMate = beforeConv.mate;
    m.evalAfterCp = afterConv.cp;
    m.evalAfterMate = afterConv.mate;
    m.bestMoveUci = before.bestMoveUci;
    m.bestPv = before.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.punishPv = after.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.nodesUsed = before.nodes;
    m.analysisDepth = "fast";
    m.winProbBefore = winPercentForSide(m.evalBeforeCp, m.evalBeforeMate, m.mover);
    m.winProbAfter = terminalWinProbOverride(m.fenAfter) ?? winPercentForSide(m.evalAfterCp, m.evalAfterMate, m.mover);
    m.winProbLoss = m.winProbBefore - m.winProbAfter;
  }

  const critical = moves.filter((m) => (m.winProbLoss ?? 0) >= thresholds.mistakePp);
  for (const m of critical) {
    const deepBefore = await engine.analyze(m.fenBefore, { nodes: thresholds.deepNodes, multiPv: thresholds.deepMultiPv });
    const deepAfter = await engine.analyze(m.fenAfter, { nodes: thresholds.deepNodes, multiPv: 1 });
    const beforeConv = cpWhiteFrom(deepBefore, m.fenBefore);
    const afterConv = cpWhiteFrom(deepAfter, m.fenAfter);
    m.evalBeforeCp = beforeConv.cp;
    m.evalBeforeMate = beforeConv.mate;
    m.evalAfterCp = afterConv.cp;
    m.evalAfterMate = afterConv.mate;
    m.bestMoveUci = deepBefore.bestMoveUci;
    m.bestPv = deepBefore.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.punishPv = deepAfter.lines.find((l) => l.multipv === 1)?.pv ?? null;
    m.multipv = deepBefore.lines.map((l) => ({ uci: l.pv[0], cp: l.cp, mate: l.mate }));
    m.nodesUsed = deepBefore.nodes;
    m.analysisDepth = "deep";
    m.winProbBefore = winPercentForSide(m.evalBeforeCp, m.evalBeforeMate, m.mover);
    m.winProbAfter = terminalWinProbOverride(m.fenAfter) ?? winPercentForSide(m.evalAfterCp, m.evalAfterMate, m.mover);
    m.winProbLoss = m.winProbBefore - m.winProbAfter;
    if (m.winProbLoss >= thresholds.mistakePp) {
      const { errorType, tags } = classifyError(m, thresholds);
      m.errorType = errorType;
      m.tags = tags;
    } else {
      m.errorType = null;
      m.tags = [];
    }
  }

  for (const m of moves) {
    const phase = detectPhase(m.fenBefore, m.moveNumber, thresholds.openingMoveLimit);
    const tags = new Set(m.tags);
    tags.add(phase);
    if (m.clockSecondsLeft !== null && m.clockSecondsLeft < thresholds.lowTimeSeconds) tags.add("unter_30s");
    m.tags = [...tags] as MoveAnalysis["tags"];
  }
  return moves;
}
