import {
  listTrainingItems,
  getAllTrainingReviews,
  saveTrainingItems,
  saveTrainingReview,
  getTrainingReview,
  deleteTrainingItems,
  getMyMoves,
  listGames,
} from "../db";
import { generateAllOwnTasks } from "./generators";
import { newSrsState, isDue } from "./srs";
import { computeHomeFocus } from "../stats/homeStats";
import { fetchLichessTaskFor } from "./lichess";
import type { TrainingItem, TrainingReview } from "../types";

export const TIME_ESTIMATE_SECONDS: Record<TrainingItem["kind"], number> = {
  own_error: 45,
  own_threat: 25,
  own_advantage: 180,
  lichess: 45,
};

export const KIND_PRIORITY: TrainingItem["kind"][] = ["own_error", "own_threat", "own_advantage", "lichess"];

export interface QueueEntry {
  item: TrainingItem;
  review: TrainingReview;
}

const OWN_KINDS: TrainingItem["kind"][] = ["own_error", "own_threat", "own_advantage"];

/**
 * Erzeugt/aktualisiert Trainingsaufgaben aus den eigenen Partien (idempotent, feste IDs).
 * Aufgaben, die nach einer neuen Analyse/Regelauswertung nicht mehr zutreffen, werden
 * entfernt (samt Lernstand) statt als Karteileichen liegen zu bleiben.
 */
export async function refreshOwnTrainingItems(): Promise<void> {
  const [myMoves, games] = await Promise.all([getMyMoves(), listGames()]);
  const items = generateAllOwnTasks(myMoves, games);
  if (items.length > 0) await saveTrainingItems(items);

  const currentIds = new Set(items.map((it) => it.id));
  const existingOwnItems = (
    await Promise.all(OWN_KINDS.map((k) => listTrainingItems(k)))
  ).flat();
  const staleIds = existingOwnItems.filter((it) => !currentIds.has(it.id)).map((it) => it.id);
  await deleteTrainingItems(staleIds);

  const reviews = await getAllTrainingReviews();
  const haveReview = new Set(reviews.map((r) => r.itemId));
  const newReviews: TrainingReview[] = items
    .filter((it) => !haveReview.has(it.id))
    .map((it) => ({ itemId: it.id, srs: newSrsState(), history: [] }));
  for (const r of newReviews) await saveTrainingReview(r);
}

/** Lädt bei Bedarf ein bis zwei neue Lichess-Aufgaben zum aktuellen Hauptfokus nach. */
export async function topUpLichessItems(): Promise<void> {
  const myMoves = await getMyMoves();
  const focus = computeHomeFocus(myMoves);
  if (!focus.mainFocus) return;
  const existing = (await listTrainingItems("lichess")).filter((it) => it.errorType === focus.mainFocus!.type);
  const reviews = await getAllTrainingReviews();
  const reviewMap = new Map(reviews.map((r) => [r.itemId, r]));
  const unseen = existing.filter((it) => (reviewMap.get(it.id)?.srs.reps ?? 0) === 0);
  if (unseen.length >= 3) return;
  const fetched = await fetchLichessTaskFor(focus.mainFocus.type);
  if (fetched) {
    const already = await getTrainingReview(fetched.id);
    if (!already) await saveTrainingReview({ itemId: fetched.id, srs: newSrsState(), history: [] });
  }
}

/**
 * Sucht eine ANDERE Aufgabe mit demselben Fehlertyp, die noch nicht in der heutigen Runde
 * vorkam (Wiedervorlage nach einem Fehler: "eine andere Stellung mit derselben Idee").
 * Liefert null, wenn es keine passende, noch nicht gesehene Aufgabe gibt – nichts erzwingen.
 */
export async function findAlternativeItem(
  errorType: TrainingItem["errorType"],
  excludeIds: Set<string>,
): Promise<TrainingItem | null> {
  if (!errorType) return null;
  const [ownErrors, lichessItems] = await Promise.all([
    listTrainingItems("own_error"),
    listTrainingItems("lichess"),
  ]);
  const candidates = [...ownErrors, ...lichessItems].filter(
    (it) => it.errorType === errorType && !excludeIds.has(it.id),
  );
  return candidates[0] ?? null;
}

/** Alle fälligen Einträge (über alle Aufgabenarten), unsortiert nach Art gruppierbar. */
export async function dueEntries(): Promise<QueueEntry[]> {
  const [items, reviews] = await Promise.all([listTrainingItems(), getAllTrainingReviews()]);
  const reviewMap = new Map(reviews.map((r) => [r.itemId, r]));
  return items
    .map((item) => ({ item, review: reviewMap.get(item.id) ?? { itemId: item.id, srs: newSrsState(), history: [] } }))
    .filter((e) => isDue(e.review.srs));
}

/**
 * Packt eine Liste fälliger Einträge reihum nach Art (nicht eine Art komplett leerräumen) in
 * ein Zeitbudget, bis es voll ist. Gemeinsamer Kern für buildDayQueue() und dayPlan.ts, damit
 * beide dieselbe Zeitschätzung je Aufgabenart nutzen.
 */
export function packIntoBudget(
  entries: QueueEntry[],
  budgetSeconds: number,
  kindPriority: TrainingItem["kind"][] = KIND_PRIORITY,
): QueueEntry[] {
  const byKind = new Map<TrainingItem["kind"], QueueEntry[]>();
  for (const kind of kindPriority) {
    byKind.set(
      kind,
      entries.filter((e) => e.item.kind === kind).sort((a, b) => a.review.srs.dueAt - b.review.srs.dueAt),
    );
  }

  const queue: QueueEntry[] = [];
  let used = 0;
  let addedInRound = true;
  while (used < budgetSeconds && addedInRound) {
    addedInRound = false;
    for (const kind of kindPriority) {
      const list = byKind.get(kind)!;
      if (list.length === 0) continue;
      const cost = TIME_ESTIMATE_SECONDS[kind];
      if (used + cost > budgetSeconds && queue.length > 0) continue;
      queue.push(list.shift()!);
      used += cost;
      addedInRound = true;
      if (used >= budgetSeconds) break;
    }
  }
  return queue;
}

export async function buildDayQueue(minutes: 10 | 20 | 30): Promise<QueueEntry[]> {
  const entries = await dueEntries();
  return packIntoBudget(entries, minutes * 60);
}
