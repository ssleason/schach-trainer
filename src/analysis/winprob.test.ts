import { describe, it, expect } from "vitest";
import { winPercentWhite, winPercentForSide } from "./winprob";

describe("winPercentWhite", () => {
  it("gibt 50% bei ausgeglichener Stellung (0 cp)", () => {
    expect(winPercentWhite(0, null)).toBeCloseTo(50, 5);
  });

  it("steigt mit positivem cp (gut für Weiß)", () => {
    expect(winPercentWhite(200, null)).toBeGreaterThan(50);
    expect(winPercentWhite(-200, null)).toBeLessThan(50);
  });

  it("ist symmetrisch um 50%", () => {
    const up = winPercentWhite(150, null);
    const down = winPercentWhite(-150, null);
    expect(up + down).toBeCloseTo(100, 5);
  });

  it("bleibt im Bereich [0, 100]", () => {
    expect(winPercentWhite(100000, null)).toBeLessThanOrEqual(100);
    expect(winPercentWhite(-100000, null)).toBeGreaterThanOrEqual(0);
  });

  it("Matt für Weiß -> nahe 100%, für Schwarz -> nahe 0%", () => {
    expect(winPercentWhite(null, 1)).toBeGreaterThan(90);
    expect(winPercentWhite(null, -1)).toBeLessThan(10);
  });

  it("ein kürzeres Matt ist extremer als ein längeres", () => {
    const mateIn1 = winPercentWhite(null, 1);
    const mateIn10 = winPercentWhite(null, 10);
    expect(mateIn1).toBeGreaterThanOrEqual(mateIn10);
  });
});

describe("winPercentForSide", () => {
  it("negiert die Sicht für Schwarz", () => {
    const white = winPercentForSide(300, null, "white");
    const black = winPercentForSide(300, null, "black");
    expect(white + black).toBeCloseTo(100, 5);
  });

  it("aus Sicht Schwarz ist ein negativer cp-Wert gut", () => {
    expect(winPercentForSide(-300, null, "black")).toBeGreaterThan(50);
  });
});
