import { getMyMoves, listGames } from "../../db";
import { computeHomeFocus, ERROR_LABELS } from "../../stats/homeStats";
import { getBenchmark } from "../../stats/benchmark";
import {
  resolveActiveFocus,
  computeFocusBeforeAfter,
  computeErrorRateTimeSeries,
  getFocusHistory,
} from "../../stats/progress";
import { formatDate, escapeHtml } from "../format";
import type { ErrorType } from "../../types";

export async function renderProgress(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;
  const [moves, games, benchmark] = await Promise.all([getMyMoves(), listGames(), getBenchmark()]);

  if (moves.filter((m) => m.analysisDepth !== null).length === 0) {
    container.innerHTML = `<h1>Fortschritt</h1><p>Noch keine ausgewerteten Züge. Analysiere Partien unter <a href="#/games">Partien</a>.</p>`;
    return;
  }

  const result = computeHomeFocus(moves, games, null, benchmark);
  const decision = await resolveActiveFocus(result.eligibleStats, moves, games);
  const history = await getFocusHistory();

  let focusCardHtml = "";
  if (decision.focusType) {
    const current = history[history.length - 1];
    const ba = current ? computeFocusBeforeAfter(moves, games, decision.focusType, current.startedAtGameCount) : null;
    focusCardHtml = `
      <div class="card">
        <h2>Aktueller Fokus: ${ERROR_LABELS[decision.focusType]}</h2>
        <p class="stat-line">Seit ${decision.gamesSinceStart} analysierten Partien (seit ${current ? formatDate(Math.floor(current.startedAt / 1000)) : "?"}).</p>
        ${
          ba && ba.beforeRate !== null && ba.afterRate !== null
            ? `<p>Fehlerrate vorher: ${ba.beforeRate.toFixed(1)} pro 100 Züge (${ba.beforeMoves} Züge) → seither: ${ba.afterRate.toFixed(1)} pro 100 Züge (${ba.afterMoves} Züge).</p>
               <p>${
                 decision.improved === true
                   ? "Klare Verbesserung erkannt."
                   : decision.improved === false
                     ? "Noch keine klare Verbesserung – Schwankungen zählen nicht als Fortschritt."
                     : "Noch zu wenige neue Partien, um das zu beurteilen."
               }</p>`
            : `<p class="missing">Noch zu wenige Partien vor/seit Fokus-Beginn, um einen Vergleich zu zeigen.</p>`
        }
      </div>`;
  } else {
    focusCardHtml = `<div class="card"><p class="missing">Noch kein Fokus bestimmt.</p></div>`;
  }

  const historyHtml =
    history.length > 0
      ? `<div class="card">
          <h2>Fokus-Verlauf</h2>
          <ul>${history
            .slice()
            .reverse()
            .map((h) => `<li>${formatDate(Math.floor(h.startedAt / 1000))}: ${ERROR_LABELS[h.errorType]}</li>`)
            .join("")}</ul>
        </div>`
      : "";

  const buckets = computeErrorRateTimeSeries(moves, games, 10);
  const typesInBuckets = [...new Set(buckets.flatMap((b) => Object.keys(b.perType) as ErrorType[]))];

  const tableHtml =
    buckets.length > 1 && typesInBuckets.length > 0
      ? `<div class="card">
          <h2>Fehlerrate je Thema über die Zeit (pro 100 Züge, Blöcke à 10 Partien)</h2>
          <div class="table-scroll">
            <table class="progress-table">
              <thead><tr><th>Thema</th>${buckets.map((b) => `<th>bis #${b.gamesUpTo}</th>`).join("")}</tr></thead>
              <tbody>
                ${typesInBuckets
                  .map(
                    (type) => `<tr><td>${escapeHtml(ERROR_LABELS[type])}</td>${buckets
                      .map((b) => `<td>${b.perType[type] !== undefined ? b.perType[type]!.toFixed(1) : "–"}</td>`)
                      .join("")}</tr>`,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>`
      : `<div class="card"><p class="missing">Noch zu wenige Partien für eine Zeitreihe (mindestens 2 Blöcke à 10 Partien nötig).</p></div>`;

  container.innerHTML = `
    <h1>Fortschritt</h1>
    ${focusCardHtml}
    ${tableHtml}
    ${historyHtml}
  `;
}
