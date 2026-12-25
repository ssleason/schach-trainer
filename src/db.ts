import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { GameRecord, MoveAnalysis, Thresholds, GameTag, TrainingItem, TrainingReview } from "./types";
import { DEFAULT_THRESHOLDS } from "./types";

interface SchachTrainerDB extends DBSchema {
  games: {
    key: string;
    value: GameRecord & { gameTags?: GameTag[] };
    indexes: { "by-endTime": number };
  };
  moves: {
    key: [string, number]; // [gameId, ply]
    value: MoveAnalysis;
    indexes: { "by-game": string };
  };
  meta: {
    key: string;
    value: unknown;
  };
  trainingItems: {
    key: string;
    value: TrainingItem;
    indexes: { "by-kind": string };
  };
  trainingReviews: {
    key: string; // = itemId
    value: TrainingReview;
    indexes: { "by-dueAt": number };
  };
}

const DB_NAME = "schach-trainer";
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<SchachTrainerDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<SchachTrainerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<SchachTrainerDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const games = db.createObjectStore("games", { keyPath: "id" });
          games.createIndex("by-endTime", "endTime");

          const moves = db.createObjectStore("moves", { keyPath: ["gameId", "ply"] });
          moves.createIndex("by-game", "gameId");

          db.createObjectStore("meta");
        }
        if (oldVersion < 2) {
          const items = db.createObjectStore("trainingItems", { keyPath: "id" });
          items.createIndex("by-kind", "kind");

          const reviews = db.createObjectStore("trainingReviews", { keyPath: "itemId" });
          reviews.createIndex("by-dueAt", "srs.dueAt");
        }
      },
    });
  }
  return dbPromise;
}

/** Nur für Tests: schließt die Verbindung und löscht die Datenbank komplett. */
export async function resetDbForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
  }
  dbPromise = null;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  const already = await navigator.storage.persisted?.();
  if (already) return true;
  return navigator.storage.persist();
}

export async function saveGame(game: GameRecord): Promise<void> {
  const db = await getDb();
  await db.put("games", game);
}

export async function getGame(id: string): Promise<GameRecord | undefined> {
  const db = await getDb();
  return db.get("games", id);
}

export async function listGames(): Promise<GameRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("games", "by-endTime");
  return all.reverse();
}

export async function gameExists(id: string): Promise<boolean> {
  const db = await getDb();
  return (await db.getKey("games", id)) !== undefined;
}

export async function saveMoves(moves: MoveAnalysis[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("moves", "readwrite");
  for (const m of moves) await tx.store.put(m);
  await tx.done;
}

export async function getMoves(gameId: string): Promise<MoveAnalysis[]> {
  const db = await getDb();
  const moves = await db.getAllFromIndex("moves", "by-game", gameId);
  return moves.sort((a, b) => a.ply - b.ply);
}

export async function getAllMoves(): Promise<MoveAnalysis[]> {
  const db = await getDb();
  return db.getAll("moves");
}

/** Nur die eigenen Züge (nicht die des Gegners) – Grundlage für alle "Mein Fehler"-Auswertungen. */
export async function getMyMoves(): Promise<MoveAnalysis[]> {
  const [games, moves] = await Promise.all([listGames(), getAllMoves()]);
  const myColorByGame = new Map(games.map((g) => [g.id, g.myColor]));
  return moves.filter((m) => myColorByGame.get(m.gameId) === m.mover);
}

const THRESHOLDS_KEY = "thresholds";

export async function getThresholds(): Promise<Thresholds> {
  const db = await getDb();
  const stored = (await db.get("meta", THRESHOLDS_KEY)) as Thresholds | undefined;
  return { ...DEFAULT_THRESHOLDS, ...stored };
}

export async function saveThresholds(t: Thresholds): Promise<void> {
  const db = await getDb();
  await db.put("meta", t, THRESHOLDS_KEY);
}

export async function getMetaValue<T>(key: string): Promise<T | undefined> {
  const db = await getDb();
  return db.get("meta", key) as Promise<T | undefined>;
}

export async function setMetaValue(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.put("meta", value, key);
}

// --- Export / Import als JSON-Backup ---
// Enthält alles (Partien, Züge, Trainingsstand, sämtliche Einstellungen/Vergleichs-
// /Maia-Daten), damit z.B. ein auf dem Mac erzeugter Maia- oder Vergleichs-Datensatz
// per Backup auf das iPhone übernommen werden kann.

export interface BackupFileV1 {
  version: 1;
  exportedAt: number;
  games: GameRecord[];
  moves: MoveAnalysis[];
  thresholds: Thresholds;
}

export interface BackupFileV2 {
  version: 2;
  exportedAt: number;
  games: GameRecord[];
  moves: MoveAnalysis[];
  meta: Record<string, unknown>; // kompletter "meta"-Store (Schwellenwerte, Vergleichsdaten, Maia-Funde, ...)
  trainingItems: TrainingItem[];
  trainingReviews: TrainingReview[];
}

export type BackupFile = BackupFileV1 | BackupFileV2;

export async function exportBackup(): Promise<BackupFileV2> {
  const db = await getDb();
  const [games, moves, metaKeys, metaValues, trainingItems, trainingReviews] = await Promise.all([
    listGames(),
    getAllMoves(),
    db.getAllKeys("meta"),
    db.getAll("meta"),
    db.getAll("trainingItems"),
    db.getAll("trainingReviews"),
  ]);
  const meta: Record<string, unknown> = {};
  metaKeys.forEach((key, i) => {
    meta[String(key)] = metaValues[i];
  });
  return { version: 2, exportedAt: Date.now(), games, moves, meta, trainingItems, trainingReviews };
}

export async function importBackup(backup: BackupFile): Promise<void> {
  const db = await getDb();
  const stores: ("games" | "moves" | "meta" | "trainingItems" | "trainingReviews")[] =
    backup.version === 2 ? ["games", "moves", "meta", "trainingItems", "trainingReviews"] : ["games", "moves", "meta"];
  const tx = db.transaction(stores, "readwrite");
  for (const g of backup.games) await tx.objectStore("games").put(g);
  for (const m of backup.moves) await tx.objectStore("moves").put(m);
  if (backup.version === 2) {
    for (const [key, value] of Object.entries(backup.meta)) await tx.objectStore("meta").put(value, key);
    for (const it of backup.trainingItems) await tx.objectStore("trainingItems").put(it);
    for (const r of backup.trainingReviews) await tx.objectStore("trainingReviews").put(r);
  } else {
    await tx.objectStore("meta").put(backup.thresholds, THRESHOLDS_KEY);
  }
  await tx.done;
}

// --- Training (Phase 2) ---

export async function saveTrainingItems(items: TrainingItem[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("trainingItems", "readwrite");
  for (const it of items) await tx.store.put(it);
  await tx.done;
}

export async function getTrainingItem(id: string): Promise<TrainingItem | undefined> {
  const db = await getDb();
  return db.get("trainingItems", id);
}

export async function listTrainingItems(kind?: TrainingItem["kind"]): Promise<TrainingItem[]> {
  const db = await getDb();
  if (kind) return db.getAllFromIndex("trainingItems", "by-kind", kind);
  return db.getAll("trainingItems");
}

export async function trainingItemExists(id: string): Promise<boolean> {
  const db = await getDb();
  return (await db.getKey("trainingItems", id)) !== undefined;
}

export async function getTrainingReview(itemId: string): Promise<TrainingReview | undefined> {
  const db = await getDb();
  return db.get("trainingReviews", itemId);
}

export async function saveTrainingReview(review: TrainingReview): Promise<void> {
  const db = await getDb();
  await db.put("trainingReviews", review);
}

export async function getAllTrainingReviews(): Promise<TrainingReview[]> {
  const db = await getDb();
  return db.getAll("trainingReviews");
}

export async function deleteTrainingItems(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(["trainingItems", "trainingReviews"], "readwrite");
  for (const id of ids) {
    await tx.objectStore("trainingItems").delete(id);
    await tx.objectStore("trainingReviews").delete(id);
  }
  await tx.done;
}
