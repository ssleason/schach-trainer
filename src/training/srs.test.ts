import { describe, it, expect } from "vitest";
import { newSrsState, applySrsAnswer, isDue } from "./srs";

describe("SRS (vereinfachtes SM-2)", () => {
  it("neuer Stand ist sofort fällig", () => {
    expect(isDue(newSrsState())).toBe(true);
  });

  it("bei richtig wachsen die Abstände: 1 Tag, dann 3 Tage, dann länger", () => {
    let s = newSrsState();
    s = applySrsAnswer(s, true);
    expect(s.intervalDays).toBe(1);
    s = applySrsAnswer(s, true);
    expect(s.intervalDays).toBe(3);
    const third = applySrsAnswer(s, true);
    expect(third.intervalDays).toBeGreaterThan(3);
  });

  it("bei falsch kommt die Aufgabe bald wieder (gleiche Sitzung) und reps wird zurückgesetzt", () => {
    let s = newSrsState();
    s = applySrsAnswer(s, true);
    s = applySrsAnswer(s, true);
    expect(s.reps).toBe(2);
    const afterWrong = applySrsAnswer(s, false);
    expect(afterWrong.reps).toBe(0);
    expect(afterWrong.lapses).toBe(1);
    expect(afterWrong.intervalDays).toBe(0);
    expect(afterWrong.dueAt).toBeLessThan(Date.now() + 11 * 60 * 1000);
    expect(afterWrong.dueAt).toBeGreaterThan(Date.now() + 9 * 60 * 1000);
  });

  it("ease sinkt bei falsch und steigt bei richtig, bleibt aber in Grenzen", () => {
    let s = newSrsState();
    s = applySrsAnswer(s, false);
    expect(s.ease).toBeCloseTo(2.1, 5);
    for (let i = 0; i < 20; i++) s = applySrsAnswer(s, true);
    expect(s.ease).toBeLessThanOrEqual(2.8);
    let s2 = newSrsState();
    for (let i = 0; i < 20; i++) s2 = applySrsAnswer(s2, false);
    expect(s2.ease).toBeGreaterThanOrEqual(1.3);
  });
});
