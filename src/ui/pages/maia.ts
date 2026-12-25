import { getMyMoves, listGames, getMetaValue, setMetaValue } from "../../db";
import { findMaiaGaps } from "../../maia/vorsprungFinder";
import { estimateLichessRating, RATING_CONVERSION_NOTE } from "../../maia/ratingConversion";
import { ERROR_LABELS } from "../../stats/homeStats";
import { formatDate, escapeHtml } from "../format";
import type { MaiaFindingsData } from "../../types";

const FINDINGS_KEY = "maiaFindings";

export async function renderMaia(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;
  const [games, rating, existing] = await Promise.all([
    listGames(),
    getMetaValue<number>("currentBlitzRating"),
    getMetaValue<MaiaFindingsData>(FINDINGS_KEY),
  ]);
  const currentRating = rating ?? games[0]?.myRatingAfter ?? null;

  renderShell(container, currentRating, existing);
}

function renderShell(container: HTMLElement, currentRating: number | null, data: MaiaFindingsData | undefined): void {
  container.innerHTML = `
    <h1>Was 2000er sehen</h1>
    <div class="card">
      <p>Lädt ein kleines KI-Modell (Maia-3, ~21 MB, einmalig), das vorhersagt, welche Züge Menschen auf einem bestimmten Niveau wahrscheinlich spielen würden – kein Schach-Engine-Urteil, sondern ein Modell menschlichen Spielverhaltens.</p>
      <p>Damit vergleiche ich für deine kritischen Stellungen: Welchen Zug würde jemand auf deinem Niveau wahrscheinlich NICHT finden, den sich ein 2000er-Spieler aber häufig zutrauen würde?</p>
      <p class="stat-line">${RATING_CONVERSION_NOTE}</p>
      <p class="missing">Diese Seite ist optional – die App funktioniert vollständig auch ohne sie. Läuft bei dir nichts (z.B. iPhone zu langsam, kein Netz für den ersten Download), ist das kein Problem.</p>
      <div class="actions">
        <button id="run-btn" class="btn-primary">${data ? "Neu berechnen" : "Maia laden und analysieren"}</button>
      </div>
      <div id="status-out"></div>
    </div>
    <div id="findings-area"></div>
  `;

  if (data) renderFindings(container, data);

  container.querySelector("#run-btn")!.addEventListener("click", async () => {
    const statusOut = container.querySelector("#status-out")!;
    const btn = container.querySelector("#run-btn") as HTMLButtonElement;
    btn.disabled = true;
    if (currentRating === null) {
      statusOut.innerHTML = `<p class="warning">Aktuelle Wertung fehlt – bitte zuerst unter Import aktualisieren.</p>`;
      btn.disabled = false;
      return;
    }
    statusOut.textContent = "Lade Modell...";
    try {
      const myMoves = await getMyMoves();
      const errorMoves = myMoves.filter((m) => m.errorType !== null);
      if (errorMoves.length === 0) {
        statusOut.innerHTML = `<p class="missing">Noch keine eingeordneten Fehler – analysiere zuerst Partien unter <a href="#/games">Partien</a>.</p>`;
        btn.disabled = false;
        return;
      }
      const findings = await findMaiaGaps(errorMoves, currentRating, (p) => {
        statusOut.textContent = `Werte Stellungen aus: ${p.done} / ${p.total}`;
      });
      const result: MaiaFindingsData = {
        computedAt: Date.now(),
        myRatingUsed: currentRating,
        myLichessEstimate: estimateLichessRating(currentRating),
        targetLichessEstimate: estimateLichessRating(2000),
        findings,
      };
      await setMetaValue(FINDINGS_KEY, result);
      statusOut.textContent = `Fertig: ${findings.length} Fundstellen.`;
      renderFindings(container, result);
    } catch (err) {
      statusOut.innerHTML = `<p class="warning">Konnte Maia nicht laden oder ausführen: ${escapeHtml((err as Error).message)}. Die restliche App funktioniert trotzdem normal weiter.</p>`;
    }
    btn.disabled = false;
  });
}

function renderFindings(container: HTMLElement, data: MaiaFindingsData): void {
  const area = container.querySelector("#findings-area")!;
  if (data.findings.length === 0) {
    area.innerHTML = `<div class="card"><p class="missing">Keine auffälligen Unterschiede gefunden (Stand: ${formatDate(Math.floor(data.computedAt / 1000))}).</p></div>`;
    return;
  }
  area.innerHTML = `
    <div class="card">
      <h2>Gefunden am ${formatDate(Math.floor(data.computedAt / 1000))}</h2>
      <p class="stat-line">Geschätzte Lichess-Wertung: ich ~${data.myLichessEstimate}, Ziel ~${data.targetLichessEstimate}.</p>
      ${data.findings
        .slice(0, 10)
        .map(
          (f) => `
        <div class="task-card">
          <p><strong>${escapeHtml(f.san)}</strong>${f.errorType ? ` (bei: ${ERROR_LABELS[f.errorType]})` : ""}</p>
          <p class="stat-line">Auf deinem Niveau würde dieser Zug selten gespielt (${(f.myProb * 100).toFixed(0)}%), auf 2000 häufig (${(f.targetProb * 100).toFixed(0)}%).</p>
          <p><a href="#/game/${f.gameId}">Partie ansehen →</a></p>
        </div>`,
        )
        .join("")}
    </div>`;
}
