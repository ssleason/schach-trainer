import { describe, it, expect } from "vitest";
import { pillarStatus, type PillarFocusDecision } from "./reportHistory";
import type { TrainingItem, TrainingReview } from "../types";

function decision(partial: Partial<PillarFocusDecision> = {}): PillarFocusDecision {
  return { pillar: null, startedAt: null, gamesSinceStart: 0, improved: null, suggestChangeTrainingType: false, ...partial };
}

function item(id: string, errorType: TrainingItem["errorType"]): TrainingItem {
  return {
    id,
    kind: "own_error",
    createdAt: 0,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    mover: "white",
    acceptableUci: ["e2e4"],
    errorType,
  };
}

function review(itemId: string, n: number, correct: boolean): TrainingReview {
  return {
    itemId,
    srs: { dueAt: 0, intervalDays: 0, ease: 2.3, reps: n, lapses: 0 },
    history: Array.from({ length: n }, (_, i) => ({ at: i, correct, secondsLimit: null })),
  };
}

describe("pillarStatus", () => {
  it("'neu': keine Lektion abgeschlossen und keine Aufgabe versucht", () => {
    const status = pillarStatus("matt_und_patt", [], [], false, true, [], decision());
    expect(status).toBe("neu");
  });

  it("'verstanden': Lektion abgeschlossen, auch ohne eigene Versuche", () => {
    const status = pillarStatus("matt_und_patt", [], [], true, true, [], decision());
    expect(status).toBe("verstanden");
  });

  it("'verstanden': keine Lektion vorhanden, aber mindestens 1 Aufgabe versucht", () => {
    const items = [item("i1", "matt_verpasst")];
    const reviews = [review("i1", 1, true)];
    const status = pillarStatus("matt_und_patt", items, reviews, false, false, [], decision());
    expect(status).toBe("verstanden");
  });

  it("'geuebt': mindestens 10 Versuche mit mindestens 70% Trefferquote", () => {
    const items = [item("i1", "matt_verpasst")];
    const reviews = [review("i1", 10, true)];
    const status = pillarStatus("matt_und_patt", items, reviews, false, true, [], decision());
    expect(status).toBe("geuebt");
  });

  it("bleibt unter 'geuebt', wenn die Trefferquote unter 70% liegt", () => {
    const items = [item("i1", "matt_verpasst")];
    // 10 Versuche, nur 5 richtig = 50%.
    const reviews: TrainingReview[] = [
      {
        itemId: "i1",
        srs: { dueAt: 0, intervalDays: 0, ease: 2.3, reps: 10, lapses: 0 },
        history: Array.from({ length: 10 }, (_, i) => ({ at: i, correct: i < 5, secondsLimit: null })),
      },
    ];
    const status = pillarStatus("matt_und_patt", items, reviews, false, true, [], decision());
    // Lektion nicht abgeschlossen, aber vorhanden -> nicht automatisch "verstanden" über Versuche.
    expect(status).toBe("neu");
  });

  it("'sichtbar_besser': ein früherer (nicht der letzte) Verlaufseintrag zu diesem Pfeiler", () => {
    const history = [{ pillar: "matt_und_patt" as const }, { pillar: "sicher_ziehen" as const }];
    const status = pillarStatus("matt_und_patt", [], [], false, true, history, decision({ pillar: "sicher_ziehen" }));
    expect(status).toBe("sichtbar_besser");
  });

  it("'sichtbar_besser': aktueller Fokus mit improved === true", () => {
    const history = [{ pillar: "matt_und_patt" as const }];
    const d = decision({ pillar: "matt_und_patt", improved: true });
    const status = pillarStatus("matt_und_patt", [], [], false, true, history, d);
    expect(status).toBe("sichtbar_besser");
  });

  it("wird NICHT 'sichtbar_besser', solange der aktuelle Fokus noch 'improved: null' ist (zu wenig neue Partien)", () => {
    const history = [{ pillar: "matt_und_patt" as const }];
    const d = decision({ pillar: "matt_und_patt", improved: null });
    const status = pillarStatus("matt_und_patt", [], [], true, true, history, d);
    expect(status).toBe("verstanden");
  });

  it("zählt nur Aufgaben des angefragten Pfeilers (anderer Pfeiler bleibt unberücksichtigt)", () => {
    const items = [item("i1", "eroeffnungsproblem")];
    const reviews = [review("i1", 10, true)];
    const status = pillarStatus("matt_und_patt", items, reviews, false, true, [], decision());
    expect(status).toBe("neu");
  });
});
