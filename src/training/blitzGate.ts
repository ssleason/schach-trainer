// Blitztaugliche Stufen je Pfeiler: ohne Uhr -> ~15s -> ~5s. Die nächste Stufe wird erst
// freigeschaltet, wenn die vorherige mit mindestens 80% Trefferquote sitzt – sonst bleibt es
// bei "ohne Zeitlimit", nichts wird erzwungen.
import { getAllTrainingReviews, listTrainingItems } from "../db";
import { pillarOfErrorType } from "../stats/report";
import type { Pillar, TrainingReview } from "../types";

export type BlitzStage = "none" | "15s" | "5s";

const WINDOW_SIZE = 10;
const MIN_ATTEMPTS = 5; // unter dieser Anzahl ist die Quote noch nicht aussagekräftig
const UNLOCK_RATE = 0.8;

function rateOfLastN(
  history: TrainingReview["history"],
  secondsLimit: number | null,
  n: number,
): number | null {
  const matching = history
    .filter((h) => h.secondsLimit === secondsLimit)
    .sort((a, b) => b.at - a.at)
    .slice(0, n);
  if (matching.length < MIN_ATTEMPTS) return null;
  return matching.filter((h) => h.correct).length / matching.length;
}

/** Reine Funktion über eine (ggf. aus mehreren Aufgaben zusammengeführte) Verlaufsliste –
 *  getrennt testbar ohne echte Datenbank. */
export function stageForHistory(history: TrainingReview["history"]): BlitzStage {
  const noTimerRate = rateOfLastN(history, null, WINDOW_SIZE);
  if (noTimerRate === null || noTimerRate < UNLOCK_RATE) return "none";
  const fifteenRate = rateOfLastN(history, 15, WINDOW_SIZE);
  if (fifteenRate === null || fifteenRate < UNLOCK_RATE) return "15s";
  return "5s";
}

export function secondsLimitForStage(stage: BlitzStage): number | null {
  if (stage === "15s") return 15;
  if (stage === "5s") return 5;
  return null;
}

/** Fasst je Pfeiler den Verlauf aller eigenen/Lichess-Aufgaben mit diesem Fehlertyp zusammen
 *  und berechnet daraus die aktuell freigeschaltete Stufe. Pfeiler ohne eigenen Verlauf
 *  fehlen im Ergebnis (nicht "none" erfinden, wo es schlicht noch keine Daten gibt – der
 *  Aufrufer behandelt ein fehlendes Mapping-Ergebnis ohnehin wie "none"/kein Zeitlimit).
 */
export async function computeBlitzStages(): Promise<Partial<Record<Pillar, BlitzStage>>> {
  const [items, reviews] = await Promise.all([listTrainingItems(), getAllTrainingReviews()]);
  const itemPillar = new Map<string, Pillar>();
  for (const it of items) {
    if (!it.errorType) continue;
    const p = pillarOfErrorType(it.errorType);
    if (p) itemPillar.set(it.id, p);
  }

  const historyByPillar = new Map<Pillar, TrainingReview["history"]>();
  for (const r of reviews) {
    const pillar = itemPillar.get(r.itemId);
    if (!pillar) continue;
    const list = historyByPillar.get(pillar) ?? [];
    list.push(...r.history);
    historyByPillar.set(pillar, list);
  }

  const result: Partial<Record<Pillar, BlitzStage>> = {};
  for (const [pillar, history] of historyByPillar) {
    result[pillar] = stageForHistory(history);
  }
  return result;
}
