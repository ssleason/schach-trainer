import { getMyMoves, listGames, getMetaValue, getGame, getThresholds, listTrainingItems, getAllTrainingReviews } from "../../db";
import { computeHomeFocus, pickVorsprungTheme } from "../../stats/homeStats";
import { computeReport, MIN_GAMES_FOR_FOCUS, type PillarStat } from "../../stats/report";
import { resolvePillarFocus, pillarStatus, getPillarFocusHistory, type PillarStatusLevel } from "../../stats/reportHistory";
import { pillarOfErrorType } from "../../stats/report";
import { getBenchmark } from "../../stats/benchmark";
import { PILLAR_EXPLANATIONS } from "../../content/pillars";
import { hasLessonFor, getLessonProgress } from "./lesson";
import { escapeHtml, PHASE_LABELS } from "../format";
import { PILLAR_LABELS, PILLAR_QUESTIONS, PILLAR_ORDER } from "../../types";
import type { MaiaFindingsData, Pillar } from "../../types";

const PILLAR_STATUS_LABELS: Record<PillarStatusLevel, string> = {
  neu: "Neu",
  verstanden: "Verstanden",
  geuebt: "Geübt",
  sichtbar_besser: "In Partien sichtbar besser",
};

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

const ETAPPEN: { bis: number; titel: string; inhalt: string; hatInhalt: boolean }[] = [
  {
    bis: 800,
    titel: "Bis 800",
    inhalt:
      "Die 8 Grundpfeiler (sicher ziehen, Drohungen sehen, Matt und Patt, ...) und die Grundmatts. Siehe die Lektionen oben.",
    hatInhalt: true,
  },
  {
    bis: 1200,
    titel: "800–1200",
    inhalt: "Einfache Taktik, guter Start in die Partie, Bauernendspiel-Grundlagen.",
    hatInhalt: false,
  },
  {
    bis: 1600,
    titel: "1200–1600",
    inhalt: "Taktik kombinieren, Turmendspiele, Pläne, kleines Eröffnungsrepertoire.",
    hatInhalt: false,
  },
  {
    bis: 2000,
    titel: "1600–2000",
    inhalt: "Rechnen, Stellungsspiel, Endspieltechnik, gezielte Vorbereitung.",
    hatInhalt: false,
  },
];

function etappenHtml(currentRating: number | null): string {
  const currentIdx = currentRating !== null ? ETAPPEN.findIndex((e) => currentRating < e.bis) : -1;
  const cards = ETAPPEN.map((e, i) => {
    const isCurrent = i === currentIdx;
    return `<div class="etappe-card ${isCurrent ? "etappe-current" : ""}">
      <h3>${escapeHtml(e.titel)}${isCurrent ? ` <span class="stat-line">(aktuell)</span>` : ""}</h3>
      <p>${escapeHtml(e.inhalt)}</p>
      ${e.hatInhalt ? "" : `<p class="missing">Noch nicht inhaltlich ausgebaut.</p>`}
    </div>`;
  }).join("");
  return `<div class="etappen-list">${cards}</div>`;
}

function fazitSentences(
  wins: number,
  losses: number,
  draws: number,
  stalemateWithLeadCount: number,
  timeoutWithLeadCount: number,
  mainFocus: PillarStat | null,
): string {
  const parts: string[] = [];
  parts.push(`${wins} Siege, ${losses} Niederlagen, ${draws} Remis in deinen importierten Partien.`);
  const extras: string[] = [];
  if (stalemateWithLeadCount > 0) {
    extras.push(
      `${stalemateWithLeadCount} Remis kamen durch Patt zustande, obwohl du im Material klar vorne warst`,
    );
  }
  if (timeoutWithLeadCount > 0) {
    extras.push(`${timeoutWithLeadCount} Niederlagen gingen durch Zeitüberschreitung verloren, obwohl du vorne lagst`);
  }
  if (extras.length > 0) parts.push(extras.join(", und ") + ".");
  if (mainFocus) {
    parts.push(
      `Dein größter Hebel gerade: ${PILLAR_LABELS[mainFocus.pillar]} (${mainFocus.pointsLost} verschenkte Partiepunkte).`,
    );
  }
  return parts.join(" ");
}

async function exampleRows(stat: PillarStat, outcomesByGame: Map<string, import("../../analysis/gameOutcome").GameOutcome>): Promise<string> {
  const rows = await Promise.all(
    stat.exampleGameIds.slice(0, 3).map(async (gameId) => {
      const g = await getGame(gameId);
      const outcome = outcomesByGame.get(gameId);
      const dm = outcome?.decisiveMove;
      const detail = dm
        ? `, Zug ${dm.moveNumber} (${escapeHtml(dm.san)}, −${(dm.winProbLoss ?? 0).toFixed(0)} Prozentpunkte)`
        : "";
      return `<li><a href="#/game/${gameId}">${escapeHtml(g?.white ?? "")} – ${escapeHtml(g?.black ?? "")}${detail}</a></li>`;
    }),
  );
  return rows.join("");
}

function pillarCardHtml(
  stat: PillarStat,
  title: string,
  share: string,
  examplesHtml: string,
  extraNote: string,
): string {
  const expl = PILLAR_EXPLANATIONS[stat.pillar];
  return `
    <div class="card card-focus">
      <h2>${title} (${share})</h2>
      <p class="focus-title">${PILLAR_LABELS[stat.pillar]}</p>
      <p>${expl.wasPassiert}</p>
      <p><strong>Warum es Punkte kostet:</strong> ${expl.warumPunkte}</p>
      <p class="stat-line">Hat dich ${stat.pointsLost} Partiepunkt(e) in ${stat.gamesCount} Partie(n) gekostet.</p>
      <p><strong>Merkfrage:</strong> ${PILLAR_QUESTIONS[stat.pillar]}</p>
      <p><strong>Denkregel für den Blitz:</strong> ${expl.denkregel}</p>
      ${examplesHtml ? `<p><strong>Beispiele aus deinen Partien:</strong></p><ul>${examplesHtml}</ul>` : ""}
      ${hasLessonFor(stat.pillar) ? `<div class="actions"><a href="#/lesson/${stat.pillar}" class="btn-primary">Das lernen</a></div>` : ""}
      ${extraNote}
    </div>`;
}

export async function renderHome(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;

  const [moves, games, rating, benchmark, maiaFindings, thresholds] = await Promise.all([
    getMyMoves(),
    listGames(),
    getMetaValue<number>("currentBlitzRating"),
    getBenchmark(),
    getMetaValue<MaiaFindingsData>("maiaFindings"),
    getThresholds(),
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
  const report = computeReport(games, moves, thresholds, currentRating);
  const stages = currentRating ? ratingStages(currentRating) : [];

  const pillarDecision = await resolvePillarFocus(report.pillarStats, moves, games);
  const mainStat = report.pillarStats.find((s) => s.pillar === pillarDecision.pillar) ?? report.mainFocus;

  // Für die Pfeiler-Status-Leiter (Neu/Verstanden/Geübt/In Partien sichtbar besser).
  const [allItems, allReviews, lessonProgress, pillarHistory] = await Promise.all([
    listTrainingItems(),
    getAllTrainingReviews(),
    getLessonProgress(),
    getPillarFocusHistory(),
  ]);
  const pillarStatusOf = (p: Pillar): PillarStatusLevel =>
    pillarStatus(p, allItems, allReviews, !!lessonProgress[p], hasLessonFor(p), pillarHistory, pillarDecision);

  // Nur für Stärke + Benchmark-Vergleiche + Vorsprung-Thema weiterhin die bewährte,
  // feingranulare Auswertung nutzen (unverändert – wird auch von progress.ts/queue.ts gebraucht).
  const legacy = computeHomeFocus(moves, games, currentRating, benchmark);

  const fazit = fazitSentences(
    report.wins,
    report.losses,
    report.draws,
    report.stalemateWithLeadCount,
    report.timeoutWithLeadCount,
    mainStat ?? null,
  );

  let focusHtml = "";
  if (report.analyzedGames < MIN_GAMES_FOR_FOCUS) {
    focusHtml = `<div class="card"><h2>Hauptfokus</h2><p class="missing">Noch vorläufig: erst ${report.analyzedGames} von mindestens ${MIN_GAMES_FOR_FOCUS} ausgewerteten Partien. Analysiere mehr Partien unter <a href="#/games">Partien</a>, damit der Fokus verbindlich wird.</p></div>`;
  } else if (!mainStat) {
    focusHtml = `<div class="card"><h2>Hauptfokus</h2><p class="missing">Bisher kein eindeutiger Hauptgrund für nicht gewonnene Partien erkennbar – gute Nachricht, aber noch zu wenig Datenbasis für eine sichere Aussage.</p></div>`;
  } else {
    const examplesHtml = await exampleRows(mainStat, report.outcomesByGame);
    const gatingNote =
      pillarDecision.gamesSinceStart < MIN_GAMES_FOR_FOCUS
        ? `<p class="stat-line">Fokus seit ${pillarDecision.gamesSinceStart} von mindestens ${MIN_GAMES_FOR_FOCUS} Partien – wird erst danach bei klarer Verbesserung gewechselt.</p>`
        : "";
    const changeNote = pillarDecision.suggestChangeTrainingType
      ? `<p class="warning">Seit ${pillarDecision.gamesSinceStart} Partien noch keine klare Verbesserung bei diesem Thema. Vielleicht hilft eine andere Übungsart statt eines Themenwechsels.</p>`
      : "";
    focusHtml = pillarCardHtml(mainStat, "Dein Hauptfokus", "≈ 80 % deines Trainings", examplesHtml, gatingNote + changeNote);
  }

  const vt = pickVorsprungTheme(legacy.eligibleStats, legacy.comparisons, null);
  // Vorsprung-Thema und "2000er sehen" (Maia) sind erst ab 1200 Wertung dran - bis dahin
  // zählen die Grundpfeiler mehr. Bei unbekannter Wertung lieber zeigen als fälschlich
  // verstecken.
  const belowVorsprungGate = currentRating !== null && currentRating < 1200;
  const vorsprungHtml = belowVorsprungGate
    ? `<div class="card">
        <h2>Vorsprung-Thema (≈ 20 %)</h2>
        <p class="missing">Kommt ab 1200 Wertung dazu – bis dahin zählen die Grundpfeiler mehr.</p>
      </div>`
    : vt
      ? (() => {
          const vtPillar: Pillar | null = pillarOfErrorType(vt.type);
          const stat: PillarStat = {
            pillar: vtPillar ?? mainStat?.pillar ?? "zwingende_zuege",
            pointsLost: 0,
            gamesCount: vt.count,
            per100Moves: vt.per100Moves,
            avgWinProbLoss: vt.avgWinProbLoss,
            exampleGameIds: [],
          };
          const base = vtPillar
            ? `<p>${PILLAR_EXPLANATIONS[vtPillar].wasPassiert}</p>`
            : `<p>Kommt in deinen Partien vor und ist schon jetzt lernbar.</p>`;
          return `<div class="card">
            <h2>Vorsprung-Thema (≈ 20 %)</h2>
            <p class="focus-title">${vtPillar ? PILLAR_LABELS[vtPillar] : escapeHtml(vt.type)}</p>
            ${base}
            <p class="stat-line">2000er machen das deutlich seltener: ${vt.comparison.stage2000!.per100Moves.toFixed(1)} statt deiner ${stat.per100Moves.toFixed(1)} pro 100 Züge${vt.comparison.stage2000!.lowSample ? " (kleine Stichprobe, mit Vorsicht lesen)" : ""}. Lohnt sich schon jetzt zu üben.</p>
          </div>`;
        })()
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

  const strengthHtml = legacy.strength
    ? `<div class="card">
        <h2>Deine Stärke</h2>
        <p>Im Abschnitt <strong>${PHASE_LABELS[legacy.strength.phase] ?? legacy.strength.phase}</strong> machst du die wenigsten groben Fehler: nur ${legacy.strength.blundersPer100.toFixed(1)} pro 100 Züge (Stichprobe: ${legacy.strength.sampleSize} Züge).</p>
      </div>`
    : `<div class="card"><p class="missing">Noch nicht genug Daten für eine belegte Stärke.</p></div>`;

  const maxPoints = Math.max(1, ...report.pillarStats.map((s) => s.pointsLost), report.sonstigesPoints);
  const barRows = [
    ...report.pillarStats.map(
      (s) =>
        `<div class="bar-row"><span class="bar-label">${PILLAR_LABELS[s.pillar]} <span class="pillar-status">${PILLAR_STATUS_LABELS[pillarStatusOf(s.pillar)]}</span></span><div class="bar-track"><div class="bar-fill" style="width:${(s.pointsLost / maxPoints) * 100}%"></div></div><span class="bar-value">${s.pointsLost}</span></div>`,
    ),
    report.sonstigesPoints > 0
      ? `<div class="bar-row"><span class="bar-label">Sonstiges / unklar</span><div class="bar-track"><div class="bar-fill bar-fill-muted" style="width:${(report.sonstigesPoints / maxPoints) * 100}%"></div></div><span class="bar-value">${report.sonstigesPoints}</span></div>`
      : "",
  ].join("");
  const diagramHtml = `
    <div class="card">
      <h2>Wo deine Punkte hingehen</h2>
      ${barRows || '<p class="missing">Noch keine ausgewerteten, nicht gewonnenen Partien.</p>'}
      ${report.pendingGames > 0 ? `<p class="stat-line">${report.pendingGames} Partie(n) noch nicht ausgewertet.</p>` : ""}
    </div>`;

  const roadmapHtml = currentRating
    ? `<div class="card">
        <h2>Weg zu 2000 Blitz</h2>
        <p class="stat-line">Aktuell: <strong>${currentRating}</strong></p>
        <div class="roadmap">${stages.map((s) => `<span class="stage ${s === stages[0] ? "current" : ""}">${s}</span>`).join("<span class=\"arrow\">→</span>")}</div>
        ${etappenHtml(currentRating)}
      </div>`
    : `<div class="card"><p class="missing">Aktuelle Wertung fehlt – bitte unter Import aktualisieren.</p></div>`;

  const analyzedGamesTotal = games.filter((g) => moves.some((m) => m.gameId === g.id && m.analysisDepth));
  const notYetAnalyzed = games.length - analyzedGamesTotal.length;

  const availableLessons = PILLAR_ORDER.filter((p) => hasLessonFor(p));
  const lessonsHtml =
    availableLessons.length > 0
      ? `<div class="card">
          <h2>Lektionen</h2>
          <p>Schritt-für-Schritt-Lektionen, unabhängig von deinem aktuellen Fokus:</p>
          <ul>${availableLessons.map((p) => `<li><a href="#/lesson/${p}">${PILLAR_LABELS[p]}</a></li>`).join("")}</ul>
        </div>`
      : "";

  container.innerHTML = `
    <h1>Mein Spielbericht</h1>
    <div class="card card-fazit"><p>${fazit}</p></div>
    ${roadmapHtml}
    ${lessonsHtml}
    ${focusHtml}
    ${vorsprungHtml}
    ${strengthHtml}
    ${diagramHtml}
    <p><a href="#/train" class="btn-primary btn-link">Heute trainieren</a></p>
    <p>
      <a href="#/progress">Fortschritt über Zeit →</a> ·
      <a href="#/blitz">Blitz &amp; Eröffnungen →</a>
    </p>
    ${notYetAnalyzed > 0 ? `<p><a href="#/games">${notYetAnalyzed} Partie(n) noch nicht analysiert →</a></p>` : ""}
  `;
}
