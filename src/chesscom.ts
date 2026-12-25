import { getMetaValue, setMetaValue, gameExists, saveGame, saveMoves } from "./db";
import { parseSingleGame, toGameRecord } from "./pgn";
import type { GameRecord } from "./types";

const API_BASE = "https://api.chess.com/pub";

async function fetchJson<T>(url: string, attempt = 0): Promise<T> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 429) {
    if (attempt >= 5) throw new Error("Chess.com API: zu viele Anfragen (429), abgebrochen.");
    const retryAfter = Number(res.headers.get("Retry-After"));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : 1500 * Math.pow(2, attempt);
    await sleep(waitMs);
    return fetchJson<T>(url, attempt + 1);
  }
  if (res.status === 404) {
    throw new Error(`Chess.com: nicht gefunden (${url})`);
  }
  if (!res.ok) {
    throw new Error(`Chess.com API Fehler ${res.status} bei ${url}`);
  }
  return res.json() as Promise<T>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface ChesscomStats {
  chess_blitz?: {
    last?: { rating: number; date: number };
    best?: { rating: number };
  };
}

export async function getCurrentBlitzRating(username: string): Promise<number | null> {
  const stats = await fetchJson<ChesscomStats>(`${API_BASE}/player/${username}/stats`);
  return stats.chess_blitz?.last?.rating ?? null;
}

interface ArchivesResponse {
  archives: string[];
}

interface ChesscomGame {
  url: string;
  pgn: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  uuid: string;
}

interface ArchiveResponse {
  games: ChesscomGame[];
}

function archiveCacheKey(username: string, archiveUrl: string): string {
  return `chesscom:archive:${username}:${archiveUrl}`;
}

function isPastMonth(archiveUrl: string): boolean {
  const m = archiveUrl.match(/(\d{4})\/(\d{2})$/);
  if (!m) return false;
  const [, y, mo] = m;
  const now = new Date();
  return Number(y) < now.getUTCFullYear() ||
    (Number(y) === now.getUTCFullYear() && Number(mo) < now.getUTCMonth() + 1);
}

async function getArchiveGames(username: string, archiveUrl: string): Promise<ChesscomGame[]> {
  const past = isPastMonth(archiveUrl);
  if (past) {
    const cached = await getMetaValue<ChesscomGame[]>(archiveCacheKey(username, archiveUrl));
    if (cached) return cached;
  }
  const data = await fetchJson<ArchiveResponse>(archiveUrl);
  if (past) await setMetaValue(archiveCacheKey(username, archiveUrl), data.games);
  return data.games;
}

export interface ImportOptions {
  limit: number; // Standard 100
  allowedBaseSeconds: number[]; // Standard [180, 300]
  onProgress?: (info: { monthsChecked: number; gamesFound: number }) => void;
}

export interface ImportResult {
  imported: GameRecord[];
  skippedDuplicate: number;
  skippedFilter: number;
}

function parseBaseSeconds(timeControl: string): number {
  return Number(timeControl.split(/[+/]/)[0]) || 0;
}

export interface FilteredBlitzGame {
  uuid: string;
  pgn: string;
  parsed: NonNullable<ReturnType<typeof parseSingleGame>>;
  white: string;
  black: string;
}

/**
 * Holt gefilterte, gewertete Blitzpartien (3 oder 5 Minuten, Standardregeln) eines
 * Spielers direkt von der Chess.com-API – ohne irgendetwas in der App-Datenbank zu
 * speichern. Wird sowohl vom echten Import als auch vom Vergleichs-Skript genutzt,
 * damit beide exakt dieselben Filterregeln verwenden.
 */
export async function fetchFilteredBlitzGames(
  username: string,
  opts: Pick<ImportOptions, "limit" | "allowedBaseSeconds" | "onProgress">,
): Promise<{ games: FilteredBlitzGame[]; totalSeen: number }> {
  const { archives } = await fetchJson<ArchivesResponse>(
    `${API_BASE}/player/${username}/games/archives`,
  );
  const monthsNewestFirst = [...archives].reverse();

  const out: FilteredBlitzGame[] = [];
  let totalSeen = 0;
  let monthsChecked = 0;

  for (const archiveUrl of monthsNewestFirst) {
    if (out.length >= opts.limit) break;
    const games = await getArchiveGames(username, archiveUrl);
    monthsChecked++;
    const sorted = [...games].sort((a, b) => b.end_time - a.end_time);
    for (const g of sorted) {
      if (out.length >= opts.limit) break;
      totalSeen++;
      const base = parseBaseSeconds(g.time_control);
      const isMatch =
        g.rules === "chess" &&
        g.rated === true &&
        g.time_class === "blitz" &&
        opts.allowedBaseSeconds.includes(base);
      if (!isMatch) continue;
      const parsed = parseSingleGame(g.pgn);
      if (!parsed) continue;
      out.push({ uuid: g.uuid, pgn: g.pgn, parsed, white: parsed.headers.White ?? "?", black: parsed.headers.Black ?? "?" });
    }
    opts.onProgress?.({ monthsChecked, gamesFound: out.length });
  }
  return { games: out, totalSeen };
}

export async function importRecentBlitzGames(
  username: string,
  opts: ImportOptions,
): Promise<ImportResult> {
  const { games: filtered, totalSeen } = await fetchFilteredBlitzGames(username, opts);
  const imported: GameRecord[] = [];
  let skippedDuplicate = 0;

  for (const g of filtered) {
    if (await gameExists(g.uuid)) {
      skippedDuplicate++;
      continue;
    }
    const record = toGameRecord(g.parsed, g.pgn, username, "chesscom");
    record.id = g.uuid;
    imported.push(record);
    await saveGame(record);
    await saveMoves(g.parsed.moves.map((m) => ({ ...m, gameId: record.id })));
  }

  const skippedFilter = totalSeen - filtered.length;
  return { imported, skippedDuplicate, skippedFilter };
}
