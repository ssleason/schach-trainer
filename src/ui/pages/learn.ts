import { getMyMoves, listGames, getThresholds, listTrainingItems, getAllTrainingReviews } from "../../db";
import { computeReport } from "../../stats/report";
import { resolvePillarFocus, pillarStatus, getPillarFocusHistory, type PillarStatusLevel } from "../../stats/reportHistory";
import { hasLessonFor, getLessonProgress } from "./lesson";
import { escapeHtml } from "../format";
import { PILLAR_ORDER, PILLAR_LABELS, PILLAR_ICON, PILLAR_QUESTIONS, pillarColorVar } from "../../types";

const PILLAR_STATUS_LABELS: Record<PillarStatusLevel, string> = {
  neu: "Neu",
  verstanden: "Verstanden",
  geuebt: "Geübt",
  sichtbar_besser: "In Partien sichtbar besser",
};

export async function renderLearn(container: HTMLElement): Promise<void> {
  const [games, moves, thresholds, allItems, allReviews, lessonProgress] = await Promise.all([
    listGames(),
    getMyMoves(),
    getThresholds(),
    listTrainingItems(),
    getAllTrainingReviews(),
    getLessonProgress(),
  ]);
  const currentRating = games[0]?.myRatingAfter ?? null;
  const report = computeReport(games, moves, thresholds, currentRating);
  const pillarDecision = await resolvePillarFocus(report.pillarStats, moves, games);
  const pillarHistory = await getPillarFocusHistory();

  const rows = PILLAR_ORDER.map((pillar) => {
    const status = pillarStatus(
      pillar,
      allItems,
      allReviews,
      !!lessonProgress[pillar],
      hasLessonFor(pillar),
      pillarHistory,
      pillarDecision,
    );
    const lessonLink = hasLessonFor(pillar)
      ? `<a href="#/lesson/${pillar}" class="btn-link">Zur Lektion →</a>`
      : `<span class="missing">Noch keine Lektion</span>`;
    return `
      <div class="card" style="border-left: 4px solid ${pillarColorVar(pillar)};">
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px;">
          <span style="display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; background: ${pillarColorVar(pillar)}; color: #fff; font-weight: 700; font-size: 11px; flex-shrink: 0;">${PILLAR_ICON[pillar]}</span>
          <div>
            <div style="font-weight: 700;">${escapeHtml(PILLAR_LABELS[pillar])}</div>
            <div class="pillar-status">${PILLAR_STATUS_LABELS[status]}</div>
          </div>
        </div>
        <p class="stat-line">${escapeHtml(PILLAR_QUESTIONS[pillar])}</p>
        ${lessonLink}
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <h1>Lernen</h1>
    <p>Die 8 Grundpfeiler und ihr Stand: Neu → Verstanden → Geübt → In Partien sichtbar besser.</p>
    ${rows}
  `;
}
