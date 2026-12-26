import { getMyMoves, listGames, getMetaValue, getGame } from "../../db";
import { computeHomeFocus, pickVorsprungTheme, ERROR_LABELS, type ErrorTypeStat } from "../../stats/homeStats";
import { getBenchmark } from "../../stats/benchmark";
import { resolveActiveFocus } from "../../stats/progress";
import { ERROR_EXPLANATIONS } from "../../content/errorExplanations";
import { escapeHtml, PHASE_LABELS } from "../format";
import type { MaiaFindingsData } from "../../types";

function ratingStages(current: number): number[] {
  const stages: number[] = [];
  let s = Math.floor(current / 200) * 200;
  while (s < 2000) {
    stages.push(s);
    s += 200;
  }
  stages.push(2000);
  return stages;
}

export async function renderHome(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;

  const [moves, games, rating, benchmark, maiaFindings] = await Promise.all([
    getMyMoves(),
    listGames(),
    getMetaValue<number>("currentBlitzRating"),
    getBenchmark(),
    getMetaValue<MaiaFindingsData>("maiaFindings"),
  ]);

  if (games.length === 0) {
    container.innerHTML = `
      <div class="card">
        <h2>Willkommen</h2>
        <p>Noch keine Partien importiert. Gehe zu <a href="#/import">Import</a>, um deine Chess.com-Blitzpartien zu laden.</p>
      </div>`;
    return;
  }

  const currentRating = rating ?? games[0]?.myRatingAfter ?? null;
  const result = computeHomeFocus(moves, games, currentRating, benchmark);
  const stages = currentRating ? ratingStages(currentRating) : [];

  const analyzedGames = games.filter((g) => moves.some((m) => m.gameId === g.id && m.analysisDepth));
  const notYetAnalyzed = games.length - analyzedGames.length;

  const focusDecision = await resolveActiveFocus(result.eligibleStats, moves, games);
  const mf: ErrorTypeStat | undefined = result.stats.find((s) => s.type === focusDecision.focusType);
  const comparison = mf ? result.comparisons.find((c) => c.type === mf.type) : undefined;

  let focusHtml = "";
  if (!mf) {
    focusHtml = `<div class="card"><h2>Hauptfokus</h2><p>Noch nicht genug ausgewertete Fehler (mindestens 5 gleiche Fehler nötig). Analysiere mehr Partien unter <a href="#/games">Partien</a>.</p></div>`;
  } else {
    const expl = ERROR_EXPLANATIONS[mf.type];
    const examples = moves
      .filter((m) => m.errorType === mf.type)
      .sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0))
      .slice(0, 3);
    const exampleRows = await Promise.all(
      examples.map(async (m) => {
        const g = await getGame(m.gameId);
        return `<li><a href="#/game/${m.gameId}">${escapeHtml(g?.white ?? "")} – ${escapeHtml(g?.black ?? "")}, Zug ${m.moveNumber} (${escapeHtml(m.san)})</a></li>`;
      }),
    );
    const compareRow = comparison
      ? `<p class="stat-line">Vergleich pro 100 Züge: ich heute ${comparison.mine.per100Moves.toFixed(1)}${
          comparison.nextStage
            ? ` · nächste Stufe ${comparison.nextStage.per100Moves.toFixed(1)}${comparison.nextStage.lowSample ? " (kleine Stichprobe)" : ""}`
            : " · nächste Stufe: fehlt noch"
        }${
          comparison.stage2000
            ? ` · 2000: ${comparison.stage2000.per100Moves.toFixed(1)}${comparison.stage2000.lowSample ? " (kleine Stichprobe)" : ""}`
            : " · 2000: fehlt noch"
        }</p>`
      : "";
    const gatingNote =
      focusDecision.gamesSinceStart < 20
        ? `<p class="stat-line">Fokus seit ${focusDecision.gamesSinceStart} von mindestens 20 Partien – wird erst danach bei klarer Verbesserung gewechselt.</p>`
        : "";
    const changeNote = focusDecision.suggestChangeTrainingType
      ? `<p class="warning">Seit ${focusDecision.gamesSinceStart} Partien noch keine klare Verbesserung bei diesem Thema. Vielleicht hilft eine andere Übungsart – z.B. mehr Übertragungsaufgaben von Lichess statt eigener Fehler-Aufgaben. Das Thema selbst bleibt trotzdem der Fokus, es wurde nur noch nicht sauber gelöst.</p>`
      : "";
    focusHtml = `
      <div class="card card-focus">
        <h2>Dein Hauptfokus (≈ 80 % deines Trainings)</h2>
        <p class="focus-title">${ERROR_LABELS[mf.type]}</p>
        <p>${expl.wasPassiert}</p>
        <p><strong>Warum es Punkte kostet:</strong> ${expl.warumPunkte}</p>
        <p class="stat-line">Kommt bei ${mf.per100Moves.toFixed(1)} von 100 Zügen vor · durchschnittlicher Verlust ${mf.avgWinProbLoss.toFixed(0)} Prozentpunkte Gewinnwahrscheinlichkeit · ${mf.count} Beispiele in deinen Partien.</p>
        ${compareRow}
        <p><strong>Denkregel für den Blitz:</strong> ${expl.denkregel}</p>
        <p><strong>Beispiele aus deinen Partien:</strong></p>
        <ul>${exampleRows.join("")}</ul>
        ${gatingNote}
        ${changeNote}
      </div>`;
  }

  const vt = pickVorsprungTheme(result.eligibleStats, result.comparisons, focusDecision.focusType);
  const vorsprungHtml = vt
    ? `<div class="card">
        <h2>Vorsprung-Thema (≈ 20 %)</h2>
        <p class="focus-title">${ERROR_LABELS[vt.type]}</p>
        <p>${ERROR_EXPLANATIONS[vt.type].wasPassiert}</p>
        <p class="stat-line">2000er machen das deutlich seltener: ${vt.comparison.stage2000!.per100Moves.toFixed(1)} statt deiner ${vt.per100Moves.toFixed(1)} pro 100 Züge${vt.comparison.stage2000!.lowSample ? " (kleine Stichprobe, mit Vorsicht lesen)" : ""}. Lohnt sich schon jetzt zu üben.</p>
      </div>`
    : maiaFindings && maiaFindings.findings.length > 0
      ? `<div class="card">
          <h2>Vorsprung-Thema (≈ 20 %)</h2>
          <p>Maia-3 hat in deinen Partien Züge gefunden, die 2000er-Spieler oft spielen würden, du aber selten:</p>
          <p class="focus-title">${escapeHtml(maiaFindings.findings[0].san)}</p>
          <p class="stat-line">Auf deinem Niveau selten (${(maiaFindings.findings[0].myProb * 100).toFixed(0)}%), auf 2000 häufig (${(maiaFindings.findings[0].targetProb * 100).toFixed(0)}%).</p>
          <p><a href="#/maia">Alle Fundstellen ansehen →</a></p>
        </div>`
      : `<div class="card">
        <h2>Vorsprung-Thema (≈ 20 %)</h2>
        <p class="missing">Fehlt noch – dafür braucht es Vergleichsdaten von 2000er-Spielern. Lege unter Einstellungen Vergleichsdaten an (Skript <code>scripts/benchmark.mjs</code>) oder probiere <a href="#/maia">Maia (Phase 4)</a>.</p>
      </div>`;

  const strengthHtml = result.strength
    ? `<div class="card">
        <h2>Deine Stärke</h2>
        <p>Im Abschnitt <strong>${PHASE_LABELS[result.strength.phase] ?? result.strength.phase}</strong> machst du die wenigsten groben Fehler: nur ${result.strength.blundersPer100.toFixed(1)} pro 100 Züge (Stichprobe: ${result.strength.sampleSize} Züge).</p>
      </div>`
    : `<div class="card"><p class="missing">Noch nicht genug Daten für eine belegte Stärke.</p></div>`;

  const roadmapHtml = currentRating
    ? `<div class="card">
        <h2>Weg zu 2000 Blitz</h2>
        <p class="stat-line">Aktuell: <strong>${currentRating}</strong></p>
        <div class="roadmap">${stages.map((s) => `<span class="stage ${s === stages[0] ? "current" : ""}">${s}</span>`).join("<span class=\"arrow\">→</span>")}</div>
      </div>`
    : `<div class="card"><p class="missing">Aktuelle Wertung fehlt – bitte unter Import aktualisieren.</p></div>`;

  const warningHtml = result.sampleSizeWarning
    ? `<p class="warning">Noch wenig Datenbasis (${moves.filter((m) => m.analysisDepth).length} ausgewertete Züge) – Einschätzungen können sich noch deutlich ändern.</p>`
    : "";

  container.innerHTML = `
    <h1>Mein nächster Schritt</h1>
    ${roadmapHtml}
    ${focusHtml}
    ${vorsprungHtml}
    ${strengthHtml}
    ${warningHtml}
    <p><a href="#/train" class="btn-primary btn-link">Heute trainieren</a></p>
    <p>
      <a href="#/progress">Fortschritt über Zeit →</a> ·
      <a href="#/blitz">Blitz &amp; Eröffnungen →</a>
    </p>
    ${notYetAnalyzed > 0 ? `<p><a href="#/games">${notYetAnalyzed} Partie(n) noch nicht analysiert →</a></p>` : ""}
  `;
}
