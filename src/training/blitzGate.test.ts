import { describe, it, expect, beforeEach } from "vitest";
import { resetDbForTests, saveTrainingItems, saveTrainingReview } from "../db";
import { stageForHistory, secondsLimitForStage, computeBlitzStages } from "./blitzGate";
import type { TrainingItem, TrainingReview } from "../types";

beforeEach(async () => {
  await resetDbForTests();
});

function entries(n: number, correct: boolean, secondsLimit: number | null, atBase = 1000): TrainingReview["history"] {
  return Array.from({ length: n }, (_, i) => ({ at: atBase + i, correct, secondsLimit }));
}

describe("stageForHistory", () => {
  it("bleibt bei 'none', wenn noch keine Versuche ohne Zeitlimit vorliegen", () => {
    expect(stageForHistory([])).toBe("none");
  });

  it("bleibt bei 'none', wenn weniger als 5 Versuche ohne Zeitlimit vorliegen (zu wenig Daten)", () => {
    expect(stageForHistory(entries(3, true, null))).toBe("none");
  });

  it("bleibt bei 'none', wenn die Trefferquote ohne Zeitlimit unter 80% liegt", () => {
    const history = [...entries(6, true, null), ...entries(4, false, null, 2000)];
    expect(stageForHistory(history)).toBe("none");
  });

  it("schaltet '15s' frei ab 80% Trefferquote ohne Zeitlimit (und noch keinen 15s-Versuchen)", () => {
    expect(stageForHistory(entries(8, true, null))).toBe("15s");
  });

  it("schaltet '5s' erst frei, wenn AUCH bei 15s mindestens 80% erreicht werden", () => {
    const history = [...entries(8, true, null), ...entries(8, true, 15, 2000)];
    expect(stageForHistory(history)).toBe("5s");
  });

  it("bleibt bei '15s', wenn die 15s-Quote noch unter 80% liegt", () => {
    const history = [...entries(8, true, null), ...entries(5, true, 15, 2000), ...entries(5, false, 15, 3000)];
    expect(stageForHistory(history)).toBe("15s");
  });

  it("nutzt nur die letzten 10 Versuche je Zeitstufe (ältere schlechte Serie zählt nicht mehr mit)", () => {
    // 10 alte Fehlversuche, danach 10 neue Treffer ohne Zeitlimit -> nur die neuen 10 zählen.
    const history = [...entries(10, false, null, 1000), ...entries(10, true, null, 5000)];
    expect(stageForHistory(history)).toBe("15s");
  });
});

describe("secondsLimitForStage", () => {
  it("übersetzt Stufen in Sekundenwerte", () => {
    expect(secondsLimitForStage("none")).toBeNull();
    expect(secondsLimitForStage("15s")).toBe(15);
    expect(secondsLimitForStage("5s")).toBe(5);
  });
});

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

describe("computeBlitzStages", () => {
  it("fasst den Verlauf mehrerer Aufgaben desselben Pfeilers zusammen", async () => {
    await saveTrainingItems([errorItem("i1", "matt_verpasst"), errorItem("i2", "matt_zugelassen")]);
    await saveTrainingReview({ itemId: "i1", srs: { dueAt: 0, intervalDays: 0, ease: 2.3, reps: 0, lapses: 0 }, history: entries(4, true, null) });
    await saveTrainingReview({ itemId: "i2", srs: { dueAt: 0, intervalDays: 0, ease: 2.3, reps: 0, lapses: 0 }, history: entries(4, true, null, 2000) });
    const stages = await computeBlitzStages();
    // Beide Items gehören zum Pfeiler "matt_und_patt" -> zusammen 8 Treffer ohne Zeitlimit.
    expect(stages.matt_und_patt).toBe("15s");
  });

  it("liefert für einen Pfeiler ohne eigenen Verlauf kein Ergebnis", async () => {
    const stages = await computeBlitzStages();
    expect(stages.matt_und_patt).toBeUndefined();
  });
});
