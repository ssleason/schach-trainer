import { getMyMoves, listGames } from "../../db";
import {
  computeTimePerPhase,
  findLongThinksOnSimpleMoves,
  findTimeLossesInGoodPosition,
  compareTimeControls,
} from "../../stats/blitzStats";
import { findOpeningIssues } from "../../stats/openings";
import { ERROR_LABELS } from "../../stats/homeStats";
import { escapeHtml } from "../format";

const PHASE_LABELS: Record<string, string> = {
  eroeffnung: "Eröffnung",
  mittelspiel: "Mittelspiel",
  endspiel: "Endspiel",
};

export async function renderBlitz(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;
  const [moves, games] = await Promise.all([getMyMoves(), listGames()]);
  const analyzed = moves.filter((m) => m.analysisDepth !== null);

  if (analyzed.length === 0) {
    container.innerHTML = `<h1>Blitz &amp; Eröffnungen</h1><p>Noch keine ausgewerteten Züge. Analysiere Partien unter <a href="#/games">Partien</a>.</p>`;
    return;
  }

  const phaseTimes = computeTimePerPhase(moves);
  const longThinks = findLongThinksOnSimpleMoves(moves);
  const timeLosses = findTimeLossesInGoodPosition(moves, games);
  const tcComparison = compareTimeControls(moves, games);
  const openingIssues = findOpeningIssues(moves, games);

  const phaseTimeHtml = `
    <div class="card">
      <h2>Zeitverbrauch je Phase</h2>
      ${
        phaseTimes.length > 0
          ? `<ul>${phaseTimes
              .map((p) => `<li>${PHASE_LABELS[p.phase] ?? p.phase}: ${p.avgSecondsPerMove.toFixed(1)}s pro Zug im Schnitt (${p.sampleMoves} Züge)</li>`)
              .join("")}</ul>`
          : `<p class="missing">Keine Uhrzeiten in den Partien gefunden.</p>`
      }
      <p class="stat-line">${longThinks.length} Zug/Züge mit auffällig langer Denkzeit bei im Nachhinein einfachen Stellungen.</p>
      ${
        timeLosses.length > 0
          ? `<p class="warning">${timeLosses.length} Partie(n) durch Zeitüberschreitung verloren, obwohl die Stellung gut stand (≥60% Gewinnwahrscheinlichkeit).</p>`
          : `<p class="stat-line">Keine Zeitniederlagen in guter Stellung gefunden.</p>`
      }
    </div>`;

  const tcHtml =
    tcComparison.length >= 2
      ? `<div class="card">
          <h2>3 vs. 5 Minuten</h2>
          <ul>${tcComparison
            .sort((a, b) => a.baseSeconds - b.baseSeconds)
            .map(
              (c) =>
                `<li>${c.baseSeconds / 60} Minuten: ${c.per100Moves.toFixed(1)} Fehler pro 100 Züge (${c.sampleMoves} Züge)${c.topErrorType ? `, am häufigsten: ${ERROR_LABELS[c.topErrorType]}` : ""}</li>`,
            )
            .join("")}</ul>
        </div>`
      : `<div class="card"><p class="missing">Für einen 3-vs-5-Minuten-Vergleich fehlen noch Partien in einer der beiden Bedenkzeiten.</p></div>`;

  const openingsHtml =
    openingIssues.length > 0
      ? `<div class="card">
          <h2>Eröffnungen mit wiederkehrendem Problem</h2>
          ${openingIssues
            .slice(0, 5)
            .map(
              (o) => `
              <div class="task-card">
                <p><strong>${escapeHtml(o.signature)}</strong></p>
                <p class="stat-line">${o.sampleGames} Partien, danach im Schnitt ${o.avgWinProbAfterOpening.toFixed(0)}% Gewinnwahrscheinlichkeit für mich.</p>
                <p>Besserer Zug an der kritischen Stelle: <strong>${escapeHtml(o.betterMoveSan)}</strong> – ${escapeHtml(o.idea)}</p>
              </div>`,
            )
            .join("")}
        </div>`
      : `<div class="card"><p class="missing">Noch keine Eröffnung mit klar wiederkehrendem Problem gefunden (mindestens 3 Partien mit derselben Anfangszugfolge nötig).</p></div>`;

  container.innerHTML = `
    <h1>Blitz &amp; Eröffnungen</h1>
    ${phaseTimeHtml}
    ${tcHtml}
    ${openingsHtml}
  `;
}
