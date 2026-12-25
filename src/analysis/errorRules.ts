import type { ErrorType, MoveAnalysis, MoveTag, Thresholds } from "../types";
import { detectPhase, materialAlongLine, isCaptureUci } from "./material";
import { estimateNetLossOnSquare, squareFromUci, pieceValueOn } from "./hanging";

const HANG_THRESHOLD_PAWNS = 2; // ab hier zählt eine Figur als "umsonst verloren"
const TACTIC_GAIN_PAWNS = 2;

export interface ClassificationResult {
  errorType: ErrorType;
  tags: MoveTag[];
}

/**
 * Ordnet einem bereits als Fehler erkannten Zug (winProbLoss >= mistakePp) GENAU EINEN
 * Haupttyp zu. Reihenfolge der Prüfungen = Priorität. Im Zweifel "positionell_unklar"
 * statt einer unsicheren Erklärung (siehe Vorgabe).
 */
export function classifyError(move: MoveAnalysis, thresholds: Thresholds): ClassificationResult {
  const tags: MoveTag[] = [];
  const phase = detectPhase(move.fenBefore, move.moveNumber, thresholds.openingMoveLimit);
  tags.push(phase);

  if (move.clockSecondsLeft !== null && move.clockSecondsLeft < thresholds.lowTimeSeconds) {
    tags.push("unter_30s");
  }
  if (
    move.winProbBefore !== null &&
    move.winProbBefore >= 70 &&
    move.winProbLoss !== null &&
    move.winProbLoss >= thresholds.blunderPp
  ) {
    tags.push("vorteil_verspielt");
  }

  const opponent = move.mover === "white" ? "black" : "white";

  // Mattwerte sind aus Sicht Weiß gespeichert (types.ts) – für die Regeln hier
  // brauchen wir sie aus Sicht des Ziehenden bzw. des Gegners, je nachdem wer am Zug ist.
  const toMoverView = (whiteMate: number | null, side: "white" | "black"): number | null =>
    whiteMate === null ? null : side === "white" ? whiteMate : -whiteMate;

  // 1. Matt verpasst / zugelassen (höchste Priorität, eindeutig aus Mattwerten ablesbar)
  const moverMateBefore = toMoverView(move.evalBeforeMate, move.mover);
  const opponentMateAfter = toMoverView(move.evalAfterMate, opponent);

  const hadForcedMate = moverMateBefore !== null && moverMateBefore > 0;
  const stillMatingAfter = opponentMateAfter !== null && opponentMateAfter < 0;
  if (hadForcedMate && !stillMatingAfter) {
    return { errorType: "matt_verpasst", tags };
  }
  const wasNotAlreadyMated = !(moverMateBefore !== null && moverMateBefore < 0);
  const nowForcedMateAgainst = opponentMateAfter !== null && opponentMateAfter > 0;
  if (wasNotAlreadyMated && nowForcedMateAgainst) {
    return { errorType: "matt_zugelassen", tags };
  }

  // 2. Eigene Figur eingestellt / Drohung übersehen (über die tatsächliche Gegner-Antwort)
  const punishUci = move.punishPv?.[0] ?? null;
  const ownMoveWasCapture = isCaptureUci(move.fenBefore, move.uci);
  if (punishUci && isCaptureUci(move.fenAfter, punishUci)) {
    const targetSquare = squareFromUci(punishUci, "to");
    const rawLoss = estimateNetLossOnSquare(move.fenAfter, targetSquare, move.mover);
    const landedOwnPieceHere = squareFromUci(move.uci, "to") === targetSquare;
    // Wenn der Zug selbst ein Schlagzug war, muss der dabei gewonnene Materialwert
    // gegengerechnet werden – sonst sieht ein fairer Abtausch wie ein Verlust aus.
    const ownGain = landedOwnPieceHere && ownMoveWasCapture ? pieceValueOn(move.fenBefore, targetSquare) : 0;
    const netLoss = rawLoss - ownGain;
    if (netLoss >= HANG_THRESHOLD_PAWNS) {
      const dangerAlreadyBefore =
        !landedOwnPieceHere &&
        squareFromUci(move.uci, "from") !== targetSquare &&
        estimateNetLossOnSquare(move.fenBefore, targetSquare, move.mover) >= HANG_THRESHOLD_PAWNS;
      if (dangerAlreadyBefore) {
        return { errorType: "drohung_uebersehen", tags };
      }
      return { errorType: "eigene_figur_eingestellt", tags };
    }
  }

  // 3. Hängende Figur des Gegners nicht geschlagen
  if (move.bestMoveUci && move.bestMoveUci !== move.uci && isCaptureUci(move.fenBefore, move.bestMoveUci)) {
    const bestTarget = squareFromUci(move.bestMoveUci, "to");
    const opponentHangs = estimateNetLossOnSquare(move.fenBefore, bestTarget, opponent);
    if (opponentHangs >= HANG_THRESHOLD_PAWNS) {
      return { errorType: "haengende_figur_nicht_geschlagen", tags };
    }
  }

  // 4. Taktik verpasst (kurz vs. tief) anhand der Zugtiefe bis zum entscheidenden Materialgewinn
  if (move.bestPv && move.bestPv.length >= 2) {
    const line = materialAlongLine(move.fenBefore, move.bestPv);
    const moverKey = move.mover;
    let decisiveAtPly = -1;
    for (let i = 0; i < line.length; i++) {
      const m = line[i];
      const advantage = moverKey === "white" ? m.white - m.black : m.black - m.white;
      if (advantage >= TACTIC_GAIN_PAWNS) {
        decisiveAtPly = i;
        break;
      }
    }
    if (decisiveAtPly >= 0) {
      const moverMovesNeeded = Math.ceil((decisiveAtPly + 1) / 2);
      if (moverMovesNeeded <= 2) {
        return { errorType: "kurze_taktik_verpasst", tags };
      }
      return { errorType: "tiefere_taktik_verpasst", tags };
    }
  }

  // 5. Schlechter Abtausch: Zug war selbst ein Schlagzug, aber keine der obigen Regeln traf zu
  // (Regel 2 hätte einen echten Materialverlust schon als "eigene Figur eingestellt" erfasst).
  if (ownMoveWasCapture) {
    return { errorType: "schlechter_abtausch", tags };
  }

  // 6. Eröffnungsproblem
  if (phase === "eroeffnung") {
    return { errorType: "eroeffnungsproblem", tags };
  }

  // 7. Endspielfehler
  if (phase === "endspiel") {
    return { errorType: "endspielfehler", tags };
  }

  // 8. Fallback: lieber ehrlich "unklar" als eine falsche Erklärung
  return { errorType: "positionell_unklar", tags };
}
