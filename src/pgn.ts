import { Chess } from "chess.js";
import type { GameRecord, MoveAnalysis } from "./types";

export interface ParsedGame {
  headers: Record<string, string>;
  moves: MoveAnalysis[]; // ohne Engine-Felder (null), inkl. Uhrzeiten
}

/** Zerlegt eine PGN-Datei mit einer oder mehreren Partien in einzelne PGN-Blöcke. */
export function splitPgnGames(raw: string): string[] {
  const starts: number[] = [];
  const re = /\[Event\s/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) starts.push(m.index);
  if (starts.length === 0) return [];
  const blocks: string[] = [];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i];
    const to = i + 1 < starts.length ? starts[i + 1] : raw.length;
    const block = raw.slice(from, to).trim();
    if (block) blocks.push(block);
  }
  return blocks;
}

function parseHeaders(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const re = /\[(\w+)\s+"([^"]*)"\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn)) !== null) headers[m[1]] = m[2];
  return headers;
}

function clockStringToSeconds(s: string): number | null {
  const m = s.match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const [, h, min, sec] = m;
  return Number(h) * 3600 + Number(min) * 60 + Number(sec);
}

/** Liest alle %clk-Kommentare in Reihenfolge der Züge (ply 0,1,2,...). */
function extractClocks(pgn: string): (number | null)[] {
  const re = /%clk\s+([\d:.]+)/g;
  const out: (number | null)[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn)) !== null) out.push(clockStringToSeconds(m[1]));
  return out;
}

/** Parst einen einzelnen PGN-Block (ein Spiel) vollständig inkl. Zugliste und Uhrzeiten. */
export function parseSingleGame(pgn: string): ParsedGame | null {
  const headers = parseHeaders(pgn);
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return null;
  }
  const history = chess.history({ verbose: true });
  const clocks = extractClocks(pgn);

  const moves: MoveAnalysis[] = history.map((h, ply) => ({
    gameId: "", // wird vom Aufrufer gesetzt
    ply,
    moveNumber: Math.floor(ply / 2) + 1,
    mover: ply % 2 === 0 ? "white" : "black",
    san: h.san,
    uci: `${h.from}${h.to}${h.promotion ?? ""}`,
    fenBefore: h.before,
    fenAfter: h.after,
    clockSecondsLeft: clocks[ply] ?? null,

    evalBeforeCp: null,
    evalBeforeMate: null,
    evalAfterCp: null,
    evalAfterMate: null,
    bestMoveUci: null,
    bestPv: null,
    multipv: null,
    punishPv: null,
    nodesUsed: null,
    analysisDepth: null,

    winProbBefore: null,
    winProbAfter: null,
    winProbLoss: null,

    errorType: null,
    tags: [],
  }));

  return { headers, moves };
}

export function pgnHash(pgn: string): string {
  // Einfacher, stabiler Hash für Duplikat-Erkennung bei PGN-Uploads (kein Crypto nötig).
  let h = 0;
  for (let i = 0; i < pgn.length; i++) {
    h = (Math.imul(31, h) + pgn.charCodeAt(i)) | 0;
  }
  return `pgn_${(h >>> 0).toString(16)}_${pgn.length}`;
}

function parseTimeControl(tc: string | undefined): { base: number; inc: number } {
  if (!tc) return { base: 0, inc: 0 };
  const [base, inc] = tc.split("+");
  return { base: Number(base) || 0, inc: Number(inc) || 0 };
}

export function toGameRecord(
  parsed: ParsedGame,
  pgn: string,
  myUsername: string | null,
  source: "chesscom" | "pgn",
): GameRecord {
  const h = parsed.headers;
  const { base, inc } = parseTimeControl(h.TimeControl);
  const white = h.White ?? "?";
  const black = h.Black ?? "?";
  const isWhite = myUsername
    ? white.toLowerCase() === myUsername.toLowerCase()
    : true;
  const myColor: "white" | "black" = isWhite ? "white" : "black";

  let result: GameRecord["result"] = "draw";
  const r = h.Result ?? "*";
  if (r === "1-0") result = isWhite ? "win" : "loss";
  else if (r === "0-1") result = isWhite ? "loss" : "win";

  const parsedEndTime = h.EndDate && h.EndTime
    ? Math.floor(new Date(`${h.EndDate.replaceAll(".", "-")}T${h.EndTime}Z`).getTime() / 1000)
    : h.Date
      ? Math.floor(new Date(h.Date.replaceAll(".", "-")).getTime() / 1000)
      : Math.floor(Date.now() / 1000);
  // NaN ist kein gültiger IndexedDB-Schlüssel -> die Partie würde aus dem Index "by-endTime" verschwinden.
  const endTime = Number.isFinite(parsedEndTime) ? parsedEndTime : Math.floor(Date.now() / 1000);

  const id = h.Link ? h.Link.split("/").pop()! : pgnHash(pgn);
  const termination = (h.Termination ?? "").toLowerCase();
  const lostOnTime = result === "loss" && termination.includes("time");

  return {
    id,
    source,
    pgn,
    white,
    black,
    myColor,
    result,
    endTime,
    rated: (h.Rated ?? "true").toLowerCase() !== "false",
    timeClass: classifyTimeClass(base),
    baseSeconds: base,
    incrementSeconds: inc,
    lostOnTime,
    myRatingAfter: isWhite ? numOrUndef(h.WhiteElo) : numOrUndef(h.BlackElo),
    opponentRating: isWhite ? numOrUndef(h.BlackElo) : numOrUndef(h.WhiteElo),
    importedAt: Date.now(),
  };
}

function numOrUndef(s: string | undefined): number | undefined {
  const n = Number(s);
  return Number.isFinite(n) && s ? n : undefined;
}

function classifyTimeClass(baseSeconds: number): "blitz" | "other" {
  // Chess.com-Definition: Blitz = 3 bis 10 Minuten Grundbedenkzeit (ohne Inkrement-Bonus).
  return baseSeconds >= 180 && baseSeconds <= 600 ? "blitz" : "other";
}
