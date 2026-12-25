import { describe, it, expect } from "vitest";
import { splitPgnGames, parseSingleGame, toGameRecord, pgnHash } from "./pgn";

const SAMPLE_GAME = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.01.15"]
[Round "-"]
[White "meinGegner"]
[Black "charts1freestlye"]
[Result "0-1"]
[WhiteElo "500"]
[BlackElo "480"]
[TimeControl "180+2"]
[Termination "charts1freestlye won by checkmate"]
[EndDate "2026.01.15"]
[EndTime "14:19:53"]
[Link "https://www.chess.com/game/live/9999999999"]

1. e4 {[%clk 0:02:58.1]} 1... e5 {[%clk 0:02:59.0]} 2. Qh5 {[%clk 0:02:50.0]} 2... Nc6 {[%clk 0:02:55.0]} 3. Bc4 {[%clk 0:02:45.0]} 3... g6 {[%clk 0:02:50.0]} 4. Qxg6 {[%clk 0:02:40.0]} 4... hxg6 {[%clk 0:02:45.0]} 0-1
`;

const TIMEOUT_LOSS_GAME = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.02.01"]
[White "charts1freestlye"]
[Black "andererGegner"]
[Result "0-1"]
[WhiteElo "480"]
[BlackElo "520"]
[TimeControl "180"]
[Termination "andererGegner won on time"]
[EndDate "2026.02.01"]
[EndTime "10:00:00"]

1. e4 {[%clk 0:02:58.0]} 1... e5 {[%clk 0:02:59.0]} 1-0
`;

describe("splitPgnGames", () => {
  it("erkennt eine einzelne Partie", () => {
    expect(splitPgnGames(SAMPLE_GAME)).toHaveLength(1);
  });

  it("trennt mehrere Partien in einer Datei", () => {
    const combined = SAMPLE_GAME + "\n" + TIMEOUT_LOSS_GAME;
    expect(splitPgnGames(combined)).toHaveLength(2);
  });

  it("gibt eine leere Liste bei Text ohne PGN-Header zurück", () => {
    expect(splitPgnGames("kein pgn hier")).toHaveLength(0);
  });
});

describe("parseSingleGame", () => {
  it("liest Züge und %clk-Uhrzeiten in der richtigen Reihenfolge", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    expect(parsed).not.toBeNull();
    expect(parsed.moves).toHaveLength(8);
    expect(parsed.moves[0].san).toBe("e4");
    expect(parsed.moves[0].mover).toBe("white");
    expect(parsed.moves[0].clockSecondsLeft).toBeCloseTo(178.1, 1);
    expect(parsed.moves[1].san).toBe("e5");
    expect(parsed.moves[1].mover).toBe("black");
    expect(parsed.moves[1].clockSecondsLeft).toBeCloseTo(179.0, 1);
  });

  it("setzt fenBefore/fenAfter korrekt fort (Zug n's fenAfter = Zug n+1's fenBefore)", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    expect(parsed.moves[0].fenAfter).toBe(parsed.moves[1].fenBefore);
  });

  it("gibt null bei ungültigem PGN zurück", () => {
    expect(parseSingleGame("[Event \"x\"]\n\n1. Xx9 *")).toBeNull();
  });
});

describe("toGameRecord", () => {
  it("erkennt die eigene Farbe über den Benutzernamen", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    const record = toGameRecord(parsed, SAMPLE_GAME, "charts1freestlye", "chesscom");
    expect(record.myColor).toBe("black");
    expect(record.result).toBe("win"); // Schwarz hat gewonnen (0-1), ich bin Schwarz
  });

  it("parst Bedenkzeit und Inkrement getrennt", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    const record = toGameRecord(parsed, SAMPLE_GAME, "charts1freestlye", "chesscom");
    expect(record.baseSeconds).toBe(180);
    expect(record.incrementSeconds).toBe(2);
  });

  it("verarbeitet das Punkt-Datumsformat (EndDate) ohne NaN zu erzeugen (Regressionstest)", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    const record = toGameRecord(parsed, SAMPLE_GAME, "charts1freestlye", "chesscom");
    expect(Number.isFinite(record.endTime)).toBe(true);
    expect(record.endTime).toBeGreaterThan(0);
  });

  it("erkennt eine Zeitniederlage (lostOnTime)", () => {
    const parsed = parseSingleGame(TIMEOUT_LOSS_GAME)!;
    const record = toGameRecord(parsed, TIMEOUT_LOSS_GAME, "charts1freestlye", "chesscom");
    expect(record.myColor).toBe("white");
    expect(record.result).toBe("loss");
    expect(record.lostOnTime).toBe(true);
  });

  it("markiert eine Partie, die durch Matt endet, nicht als Zeitniederlage", () => {
    const parsed = parseSingleGame(SAMPLE_GAME)!;
    const record = toGameRecord(parsed, SAMPLE_GAME, "charts1freestlye", "chesscom");
    expect(record.lostOnTime).toBe(false);
  });
});

describe("pgnHash", () => {
  it("ist deterministisch für denselben Inhalt", () => {
    expect(pgnHash(SAMPLE_GAME)).toBe(pgnHash(SAMPLE_GAME));
  });

  it("unterscheidet verschiedene Partien", () => {
    expect(pgnHash(SAMPLE_GAME)).not.toBe(pgnHash(TIMEOUT_LOSS_GAME));
  });
});
