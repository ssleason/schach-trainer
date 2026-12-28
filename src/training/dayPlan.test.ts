import { describe, it, expect, beforeEach } from "vitest";
import { resetDbForTests, saveGame, saveMoves, saveTrainingItems } from "../db";
import { buildDayPlan, pickFreshGameForReview, lastTwoGamesLost, markGameReviewed, getReviewedGameIds } from "./dayPlan";
import type { GameRecord, MoveAnalysis, TrainingItem } from "../types";

beforeEach(async () => {
  await resetDbForTests();
});

function game(id: string, result: "win" | "loss" | "draw", endTime: number): GameRecord {
  return {
    id,
    source: "chesscom",
    pgn: "",
    white: "ich",
    black: "gegner",
    myColor: "white",
    result,
    endTime,
    rated: true,
    timeClass: "blitz",
    baseSeconds: 180,
    incrementSeconds: 0,
    lostOnTime: false,
    importedAt: 0,
  };
}

function analyzedMove(gameId: string): MoveAnalysis {
  return {
    gameId,
    ply: 0,
    moveNumber: 1,
    mover: "white",
    san: "e4",
    uci: "e2e4",
    fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    fenAfter: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    clockSecondsLeft: null,
    evalBeforeCp: 0,
    evalBeforeMate: null,
    evalAfterCp: 20,
    evalAfterMate: null,
    bestMoveUci: null,
    bestPv: null,
    multipv: null,
    punishPv: null,
    nodesUsed: 1000,
    analysisDepth: "fast",
    winProbBefore: 50,
    winProbAfter: 52,
    winProbLoss: 0,
    errorType: null,
    tags: [],
  };
}

function errorItem(id: string, errorType: TrainingItem["errorType"]): TrainingItem {
  return {
    id,
    kind: "own_error",
    createdAt: Date.now(),
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    mover: "white",
    acceptableUci: ["e2e4"],
    solutionPv: ["e2e4"],
    errorType,
  };
}

describe("pickFreshGameForReview", () => {
  it("wählt die neueste analysierte, noch nicht rückblickend angesehene Partie", () => {
    const games = [game("g1", "loss", 100), game("g2", "win", 200), game("g3", "draw", 50)];
    const analyzed = new Set(["g1", "g2"]);
    const reviewed = new Set(["g2"]);
    expect(pickFreshGameForReview(games, analyzed, reviewed)?.id).toBe("g1");
  });

  it("liefert null, wenn alle analysierten Partien schon angesehen wurden", () => {
    const games = [game("g1", "loss", 100)];
    expect(pickFreshGameForReview(games, new Set(["g1"]), new Set(["g1"]))).toBeNull();
  });

  it("liefert null, wenn keine Partie analysiert ist", () => {
    const games = [game("g1", "loss", 100)];
    expect(pickFreshGameForReview(games, new Set(), new Set())).toBeNull();
  });
});

describe("lastTwoGamesLost", () => {
  it("erkennt zwei Niederlagen in Folge (nach Zeit sortiert)", () => {
    const games = [game("g1", "loss", 100), game("g2", "loss", 200), game("g3", "win", 50)];
    expect(lastTwoGamesLost(games)).toBe(true);
  });

  it("erkennt KEINE zwei Niederlagen, wenn die neueste Partie gewonnen wurde", () => {
    const games = [game("g1", "loss", 100), game("g2", "win", 200)];
    expect(lastTwoGamesLost(games)).toBe(false);
  });

  it("liefert false bei weniger als 2 Partien", () => {
    expect(lastTwoGamesLost([game("g1", "loss", 100)])).toBe(false);
  });
});

describe("markGameReviewed / getReviewedGameIds", () => {
  it("merkt sich rückblickend angesehene Partien dauerhaft", async () => {
    await markGameReviewed("g1");
    await markGameReviewed("g2");
    const ids = await getReviewedGameIds();
    expect(ids.has("g1")).toBe(true);
    expect(ids.has("g2")).toBe(true);
    expect(ids.has("g3")).toBe(false);
  });
});

describe("buildDayPlan", () => {
  it("überspringt den Rückblick-Baustein, wenn keine frische analysierte Partie vorhanden ist", async () => {
    const steps = await buildDayPlan({ minutes: 10, focusPillar: null, lessonAvailableAndIncomplete: false });
    expect(steps.some((s) => s.kind === "game_review_link")).toBe(false);
    // Der Vorsatz-Baustein kommt immer vor, auch ganz ohne Daten.
    expect(steps[steps.length - 1].kind).toBe("vorsatz");
  });

  it("baut den Rückblick-Baustein ein, wenn eine frische analysierte Partie existiert", async () => {
    await saveGame(game("g1", "loss", 100));
    await saveMoves([analyzedMove("g1")]);
    const steps = await buildDayPlan({ minutes: 20, focusPillar: null, lessonAvailableAndIncomplete: false });
    const reviewStep = steps.find((s) => s.kind === "game_review_link");
    expect(reviewStep).toBeDefined();
    expect((reviewStep as { gameId: string }).gameId).toBe("g1");
  });

  it("zieht den Rückblick nach 2 Niederlagen in Folge an den Anfang", async () => {
    await saveGame(game("g1", "loss", 100));
    await saveGame(game("g2", "loss", 200));
    await saveMoves([analyzedMove("g1"), analyzedMove("g2")]);
    const steps = await buildDayPlan({ minutes: 20, focusPillar: null, lessonAvailableAndIncomplete: false });
    expect(steps[0].kind).toBe("game_review_link");
  });

  it("zeigt den Lektions-Link statt einer Übungs-Queue, wenn eine Lektion zum Fokus noch offen ist", async () => {
    await saveTrainingItems([errorItem("i1", "matt_verpasst")]);
    const steps = await buildDayPlan({ minutes: 20, focusPillar: "matt_und_patt", lessonAvailableAndIncomplete: true });
    const lessonStep = steps.find((s) => s.kind === "lesson_link");
    expect(lessonStep).toBeDefined();
    expect((lessonStep as { pillar: string }).pillar).toBe("matt_und_patt");
  });

  it("baut stattdessen eine gefilterte Übungs-Queue zum Fokus, wenn die Lektion schon abgeschlossen ist", async () => {
    // Genug "Füll"-Aufgaben (anderer Pfeiler), damit der Wiederholungs-Baustein sein Budget
    // (bei 20 Minuten ca. 4 Aufgaben) komplett damit füllt und i1 ("matt_verpasst", nach
    // Primärschlüssel-Reihenfolge zuletzt einsortiert) für den Fokus-Baustein übrig bleibt.
    await saveTrainingItems([
      errorItem("filler1", "eroeffnungsproblem"),
      errorItem("filler2", "eroeffnungsproblem"),
      errorItem("filler3", "eroeffnungsproblem"),
      errorItem("filler4", "eroeffnungsproblem"),
      errorItem("filler5", "eroeffnungsproblem"),
      errorItem("i1", "matt_verpasst"),
    ]);
    const steps = await buildDayPlan({ minutes: 20, focusPillar: "matt_und_patt", lessonAvailableAndIncomplete: false });
    const focusStep = steps.find((s) => s.kind === "queue" && s.label.includes("Fokus"));
    expect(focusStep).toBeDefined();
    const ids = (focusStep as { queue: { item: TrainingItem }[] }).queue.map((e) => e.item.id);
    expect(ids).toContain("i1");
    expect(ids).not.toContain("filler1");
  });

  it("verwendet dieselbe Aufgabe nicht doppelt in Wiederholung und Fokus-Übung", async () => {
    await saveTrainingItems([errorItem("i1", "matt_verpasst")]);
    const steps = await buildDayPlan({ minutes: 30, focusPillar: "matt_und_patt", lessonAvailableAndIncomplete: false });
    const allIds = steps
      .filter((s) => s.kind === "queue")
      .flatMap((s) => (s.kind === "queue" ? s.queue.map((e) => e.item.id) : []));
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});
