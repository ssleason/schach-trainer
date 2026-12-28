import { describe, it, expect } from "vitest";
import { computeInstantFacts } from "./instantFacts";
import type { GameRecord } from "../types";

function game(pgn: string, myColor: "white" | "black", baseSeconds = 300, incrementSeconds = 0): GameRecord {
  return {
    id: "t",
    source: "pgn",
    pgn,
    white: "me",
    black: "opp",
    myColor,
    result: "draw",
    endTime: 0,
    rated: true,
    timeClass: "blitz",
    baseSeconds,
    incrementSeconds,
    lostOnTime: false,
    importedAt: 0,
  };
}

// Reale Termination-Texte, wie sie chess.com tatsächlich ins PGN schreibt (siehe
// echte Archive von charts1freestlye, Dezember 2026, zur Absicherung abgeglichen).
const SCHOLARS_MATE = `[Event "Live Chess"]
[White "me"]
[Black "opp"]
[Result "1-0"]
[TimeControl "300"]
[Termination "me won by checkmate"]

1. e4 {[%clk 0:04:58]} e5 {[%clk 0:04:57]} 2. Qh5 {[%clk 0:04:55]} Nc6 {[%clk 0:04:50]}
3. Bc4 {[%clk 0:04:53]} Nf6 {[%clk 0:04:45]} 4. Qxf7# {[%clk 0:04:50]} 1-0`;

const STALEMATE_WITH_MATERIAL_LEAD = `[Event "Live Chess"]
[White "me"]
[Black "opp"]
[Result "1/2-1/2"]
[TimeControl "300"]
[Termination "Game drawn by stalemate"]

1. e4 {[%clk 0:04:58]} d5 {[%clk 0:04:57]} 2. exd5 {[%clk 0:04:55]} Qxd5 {[%clk 0:04:50]}
3. Nc3 {[%clk 0:04:53]} Qxd2+ {[%clk 0:04:45]} 4. Bxd2 {[%clk 0:04:50]} Nc6 {[%clk 0:04:40]} 1/2-1/2`;

const TIME_LOSS_WITH_LEAD = `[Event "Live Chess"]
[White "me"]
[Black "opp"]
[Result "0-1"]
[TimeControl "300"]
[Termination "opp won on time"]

1. e4 {[%clk 0:04:58]} d5 {[%clk 0:04:57]} 2. exd5 {[%clk 0:04:40]} Nf6 {[%clk 0:04:50]}
3. c4 {[%clk 0:00:08]} c6 {[%clk 0:04:45]} 4. dxc6 {[%clk 0:00:02]} Nxc6 {[%clk 0:04:40]} 0-1`;

const CASTLES_EARLY = `[Event "Live Chess"]
[White "opp"]
[Black "me"]
[Result "1/2-1/2"]
[TimeControl "300"]
[Termination "Game drawn by agreement"]

1. e4 {[%clk 0:04:58]} e5 {[%clk 0:04:57]} 2. Nf3 {[%clk 0:04:55]} Nf6 {[%clk 0:04:50]}
3. Bc4 {[%clk 0:04:53]} Bc5 {[%clk 0:04:48]} 4. O-O {[%clk 0:04:49]} O-O {[%clk 0:04:40]} 1/2-1/2`;

describe("computeInstantFacts", () => {
  it("liest Matt-Sieg korrekt (Schäfermatt, Weiß gewinnt einen Bauern)", () => {
    const f = computeInstantFacts(game(SCHOLARS_MATE, "white"));
    expect(f?.endMethod).toBe("checkmate");
    expect(f?.myMaterialAtEnd).toBe(1); // Bauer auf f7 geschlagen
    expect(f?.castledBy10).toBe(false);
  });

  it("erkennt Patt rein über den Termination-Header, unabhängig von der Stellung", () => {
    const f = computeInstantFacts(game(STALEMATE_WITH_MATERIAL_LEAD, "white"));
    expect(f?.endMethod).toBe("stalemate");
    expect(f?.myMaterialAtEnd).toBeGreaterThanOrEqual(3); // Weiß gewinnt die Dame für einen Läufer (Bxd2)
  });

  it("erkennt Zeitniederlage bei eigenem Materialvorsprung und niedriger Restzeit", () => {
    const f = computeInstantFacts(game(TIME_LOSS_WITH_LEAD, "white"));
    expect(f?.endMethod).toBe("timeout");
    expect(f?.myMaterialAtEnd).toBeGreaterThan(0); // exd5 + dxc6, davon einen Bauern per Nxc6 zurückerobert
    expect(f?.lastClockLeftMine).toBeLessThan(10);
  });

  it("erkennt Rochade bis Zug 10 für die eigene Farbe (nicht die des Gegners)", () => {
    const f = computeInstantFacts(game(CASTLES_EARLY, "black"));
    expect(f?.castledBy10).toBe(true);
    const fWhiteView = computeInstantFacts({ ...game(CASTLES_EARLY, "black"), myColor: "white" });
    // Auch Weiß rochiert in dieser Partie bis Zug 4, zur Kontrolle derselbe Datensatz andersrum.
    expect(fWhiteView?.castledBy10).toBe(true);
  });

  it("zählt eigene Züge korrekt (nicht die des Gegners)", () => {
    const f = computeInstantFacts(game(TIME_LOSS_WITH_LEAD, "black"));
    expect(f?.myMoveCount).toBe(4); // d5, Nf6, c6, Nxc6
    expect(f?.under3sCount).toBe(0); // schnellster eigener Zug verbrauchte genau 3s, nicht darunter
  });

  it("gibt null für unlesbares PGN zurück, statt einen Fehler zu werfen", () => {
    expect(computeInstantFacts(game("kein gueltiges pgn", "white"))).toBeNull();
  });
});
