import { getGame, getMoves } from "../../db";
import { ERROR_LABELS } from "../../stats/homeStats";
import { formatEval, formatClock, escapeHtml, uciLineToSan as pvToSan, MOVE_TAG_LABELS } from "../format";
import type { MoveAnalysis } from "../../types";

function moveRow(m: MoveAnalysis): string {
  const lossClass =
    m.winProbLoss !== null && m.winProbLoss >= 15
      ? "loss-blunder"
      : m.winProbLoss !== null && m.winProbLoss >= 10
        ? "loss-mistake"
        : "";
  const errorBadge = m.errorType
    ? `<span class="badge ${lossClass}">${ERROR_LABELS[m.errorType]}</span>`
    : "";
  const tagsHtml = m.tags.length
    ? `<span class="tags">${m.tags.map((t) => escapeHtml(MOVE_TAG_LABELS[t] ?? t)).join(", ")}</span>`
    : "";
  const bestLine = m.errorType && m.bestPv ? `<div class="pv">Besser war: ${escapeHtml(pvToSan(m.fenBefore, m.bestPv))}</div>` : "";
  const punishLine = m.errorType && m.punishPv ? `<div class="pv">Antwort des Gegners: ${escapeHtml(pvToSan(m.fenAfter, m.punishPv))}</div>` : "";

  return `
    <div class="move-row ${m.errorType ? "move-row-error" : ""}">
      <span class="move-num">${m.mover === "white" ? `${m.moveNumber}.` : `${m.moveNumber}...`}</span>
      <span class="move-san">${escapeHtml(m.san)}</span>
      <span class="move-eval">${m.analysisDepth ? formatEval(m.evalAfterCp, m.evalAfterMate) : "–"}</span>
      <span class="move-clock">${formatClock(m.clockSecondsLeft)}</span>
      ${errorBadge}
      ${tagsHtml}
      ${bestLine}
      ${punishLine}
    </div>`;
}

export async function renderGameDetail(container: HTMLElement, gameId: string): Promise<void> {
  const [game, moves] = await Promise.all([getGame(gameId), getMoves(gameId)]);
  if (!game) {
    container.innerHTML = `<p>Partie nicht gefunden. <a href="#/games">Zurück</a></p>`;
    return;
  }

  const analyzed = moves.filter((m) => m.analysisDepth !== null).length;
  const errorCount = moves.filter((m) => m.errorType !== null).length;

  container.innerHTML = `
    <p><a href="#/games">← Zurück zu den Partien</a></p>
    <h1>${escapeHtml(game.white)} – ${escapeHtml(game.black)}</h1>
    <p class="stat-line">${analyzed}/${moves.length} Züge analysiert · ${errorCount} Fehler erkannt</p>
    <p><a href="#/game-review/${escapeHtml(game.id)}" class="btn-secondary btn-link">Partie-Rückblick ohne Engine</a></p>
    <div class="move-list">
      ${moves.map(moveRow).join("")}
    </div>
  `;
}
