import { Chess, type Square } from "chess.js";
import { getEngine } from "../../engine/client";
import {
  getTrainingReview,
  saveTrainingReview,
  listGames,
  getMyMoves,
  getMetaValue,
  setMetaValue,
  getThresholds,
} from "../../db";
import {
  refreshOwnTrainingItems,
  topUpLichessItems,
  findAlternativeItem,
  type QueueEntry,
} from "../../training/queue";
import { buildDayPlan, type DayPlanStep } from "../../training/dayPlan";
import { computeBlitzStages, secondsLimitForStage, type BlitzStage } from "../../training/blitzGate";
import { applySrsAnswer, newSrsState } from "../../training/srs";
import { ChessBoard } from "../chessboard";
import { ERROR_LABELS, computeHomeFocus, pickVorsprungTheme } from "../../stats/homeStats";
import { computeReport, pillarOfErrorType, MIN_GAMES_FOR_FOCUS } from "../../stats/report";
import { resolvePillarFocus } from "../../stats/reportHistory";
import { getBenchmark } from "../../stats/benchmark";
import { hasLessonFor, getLessonProgress } from "./lesson";
import { uciLineToSan, escapeHtml } from "../format";
import { squareFromUci } from "../../analysis/hanging";
import {
  describeLine,
  judgeUserMove,
  explainStructured,
  quizForMove,
  ERZWUNGEN_VS_ZUGZWANG_TEXT,
  type MoveJudgment,
  type StructuredExplanation,
  type MoveQuiz,
} from "../../training/moveExplain";
import { DEFAULT_THRESHOLDS, PILLAR_QUESTIONS, PILLAR_LABELS, PILLAR_ICON, pillarColorVar } from "../../types";
import type { TrainingItem, Pillar } from "../../types";

const TIMED_SECONDS = 15;
const VORSATZ_KEY = "dayPlanVorsatz";

function arrowFor(
  uci: string,
  kind: "own" | "opponent" | "danger",
): { from: Square; to: Square; kind: "own" | "opponent" | "danger" } {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, kind };
}

/** Immer sichtbare Kontextzeile über dem Brett: Pfeiler-Symbol, -Farbe und Merkfrage.
 *  Ohne bekannten Pfeiler fällt es auf eine schlichte Überschrift zurück. */
function contextStripHtml(pillar: Pillar | null, fallbackTitle: string): string {
  if (!pillar) return `<h2>${escapeHtml(fallbackTitle)}</h2>`;
  return `
    <div class="context-strip">
      <span class="pillar-badge" style="background: ${pillarColorVar(pillar)};">${PILLAR_ICON[pillar]}</span>
      <div class="context-text">
        <div class="context-pillar">${escapeHtml(PILLAR_LABELS[pillar])}</div>
        <div class="context-question">${escapeHtml(PILLAR_QUESTIONS[pillar])}</div>
      </div>
    </div>`;
}

/** Hauptfokus-Pfeiler (wie home.ts) + Vorsprung-Thema-Pfeiler, für den Tagesplan und den
 *  "Heute lieber etwas anderes"-Umschalter. Liefert null, wo noch keine Daten reichen. */
async function computeTodayPillars(): Promise<{ main: Pillar | null; alt: Pillar | null }> {
  const [moves, games, rating, benchmark, thresholds] = await Promise.all([
    getMyMoves(),
    listGames(),
    getMetaValue<number>("currentBlitzRating"),
    getBenchmark(),
    getThresholds(),
  ]);
  if (games.length === 0) return { main: null, alt: null };
  const currentRating = rating ?? games[0]?.myRatingAfter ?? null;
  const report = computeReport(games, moves, thresholds, currentRating);
  if (report.analyzedGames < MIN_GAMES_FOR_FOCUS) return { main: null, alt: null };
  const decision = await resolvePillarFocus(report.pillarStats, moves, games);
  const legacy = computeHomeFocus(moves, games, currentRating, benchmark);
  const vt = pickVorsprungTheme(legacy.eligibleStats, legacy.comparisons, null);
  const alt = vt ? pillarOfErrorType(vt.type) : null;
  return { main: decision.pillar, alt: alt && alt !== decision.pillar ? alt : null };
}

export async function renderTrain(container: HTMLElement): Promise<void> {
  const { main, alt } = await computeTodayPillars();
  let chosenFocus: Pillar | null = main;

  const render = (): void => {
    container.innerHTML = `
      <h1>Tagesplan</h1>
      <p>Wie viel Zeit hast du gerade?</p>
      <div class="actions">
        <button class="btn-primary" data-min="10">10 Minuten</button>
        <button class="btn-primary" data-min="20">20 Minuten</button>
        <button class="btn-primary btn-selected" data-min="30">30 Minuten</button>
      </div>
      <p class="stat-line">Eigene Stellungen aus deinen Partien kommen zuerst, danach passende Aufgaben aus der freien Lichess-Datenbank zu deinem aktuellen Fokus.</p>
      ${
        chosenFocus
          ? `<p class="stat-line">Heute im Fokus: <strong>${PILLAR_LABELS[chosenFocus]}</strong>.
             ${alt && chosenFocus === main ? ` <a href="#" id="switch-focus">Heute lieber etwas anderes (${PILLAR_LABELS[alt]})</a>` : ""}
             ${alt && chosenFocus !== main ? ` <a href="#" id="switch-focus">Zurück zu ${PILLAR_LABELS[main!]}</a>` : ""}</p>`
          : ""
      }
    `;
    container.querySelectorAll<HTMLButtonElement>("button[data-min]").forEach((btn) => {
      btn.addEventListener("click", () => startSession(container, Number(btn.dataset.min) as 10 | 20 | 30, chosenFocus));
    });
    container.querySelector("#switch-focus")?.addEventListener("click", (e) => {
      e.preventDefault();
      chosenFocus = chosenFocus === main ? alt : main;
      render();
    });
  };
  render();
}

async function startSession(container: HTMLElement, minutes: 10 | 20 | 30, focusPillar: Pillar | null): Promise<void> {
  container.innerHTML = `<p>Bereite Aufgaben vor...</p>`;
  await refreshOwnTrainingItems();
  try {
    await topUpLichessItems();
  } catch {
    // offline oder Lichess nicht erreichbar -> einfach ohne neue Übertragungsaufgaben weitermachen
  }
  const lessonProgress = await getLessonProgress();
  const lessonAvailableAndIncomplete = !!(focusPillar && hasLessonFor(focusPillar) && !lessonProgress[focusPillar]);
  const steps = await buildDayPlan({ minutes, focusPillar, lessonAvailableAndIncomplete });

  const hasContent = steps.some((s) => s.kind !== "vorsatz");
  if (!hasContent) {
    container.innerHTML = `
      <h1>Tagesplan</h1>
      <p>Gerade ist nichts fällig – entweder hast du schon alles für heute gemacht, oder es gibt noch keine ausgewerteten Partien. Analysiere mehr Partien unter <a href="#/games">Partien</a>.</p>
      <div class="actions"><button id="back-btn" class="btn-secondary">Zurück</button></div>`;
    container.querySelector("#back-btn")!.addEventListener("click", () => renderTrain(container));
    return;
  }
  const blitzStages = await computeBlitzStages();
  runSteps(container, steps, 0, { correctCount: 0, totalGraded: 0, tacticLike: [], blitzStages });
}

interface SessionStats {
  correctCount: number;
  totalGraded: number;
  tacticLike: QueueEntry[];
  blitzStages: Partial<Record<Pillar, BlitzStage>>;
}

function secondsLimitForItem(item: TrainingItem, blitzStages: Partial<Record<Pillar, BlitzStage>>): number | null {
  const pillar = item.errorType ? pillarOfErrorType(item.errorType) : null;
  const stage = pillar ? blitzStages[pillar] : undefined;
  return secondsLimitForStage(stage ?? "none");
}

/** Arbeitet den festen Tagesablauf (dayPlan.ts) Schritt für Schritt ab. */
function runSteps(container: HTMLElement, steps: DayPlanStep[], stepIdx: number, stats: SessionStats): void {
  if (stepIdx >= steps.length) {
    showFinalSummary(container, stats);
    return;
  }
  const step = steps[stepIdx];
  if (step.kind === "queue") {
    const secondsLimitFor = step.useBlitzGate ? (item: TrainingItem) => secondsLimitForItem(item, stats.blitzStages) : () => null;
    // Im gemischten Baustein (useBlitzGate) absichtlich kein Pfeiler-Hinweis vorab - sonst
    // verrät die Kontextzeile selbst schon, um welchen Fehlertyp es geht.
    const hideTopic = step.useBlitzGate === true;
    runQueue(container, step.queue, secondsLimitFor, step.label, hideTopic, (correctCount, completed) => {
      stats.correctCount += correctCount;
      stats.totalGraded += completed.length;
      stats.tacticLike.push(...completed.filter((e) => e.item.kind === "own_error" || e.item.kind === "lichess"));
      runSteps(container, steps, stepIdx + 1, stats);
    });
  } else if (step.kind === "lesson_link") {
    renderWaypoint(
      container,
      step.label,
      "Eine Lektion erklärt dir den Gedanken dahinter in Ruhe, mit Beispielen und einer Falle zum Ausprobieren.",
      `#/lesson/${step.pillar}`,
      "Zur Lektion",
      () => runSteps(container, steps, stepIdx + 1, stats),
    );
  } else if (step.kind === "game_review_link") {
    renderWaypoint(
      container,
      step.label,
      "Du gehst die Partie zuerst selbst durch und markierst, wo sie gekippt ist – erst danach zeigt die App die Auflösung.",
      `#/game-review/${step.gameId}`,
      "Zum Rückblick",
      () => runSteps(container, steps, stepIdx + 1, stats),
    );
  } else {
    renderVorsatzStep(container, () => runSteps(container, steps, stepIdx + 1, stats));
  }
}

/** Baustein, der auf eine andere Seite verweist (Lektion/Rückblick) – mit Überspringen-Option,
 *  da diese Seiten per Routenwechsel geöffnet werden und so den Tagesablauf unterbrechen. */
function renderWaypoint(
  container: HTMLElement,
  title: string,
  explain: string,
  href: string,
  linkLabel: string,
  onSkip: () => void,
): void {
  container.innerHTML = `
    <div class="card card-focus">
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(explain)}</p>
      <div class="actions">
        <a href="${href}" class="btn-primary">${escapeHtml(linkLabel)}</a>
        <button id="skip-btn" class="btn-secondary">Heute überspringen, weiter im Tagesplan</button>
      </div>
    </div>`;
  container.querySelector("#skip-btn")!.addEventListener("click", onSkip);
}

function renderVorsatzStep(container: HTMLElement, onDone: () => void): void {
  void (async () => {
    const previous = await getMetaValue<{ text: string; at: number }>(VORSATZ_KEY);
    container.innerHTML = `
      <div class="card card-focus">
        <h2>Dein Vorsatz</h2>
        ${previous?.text ? `<p class="stat-line">Letztes Mal: "${escapeHtml(previous.text)}"</p>` : ""}
        <p>Ein Satz für deine nächste Partie – was willst du diesmal anders machen?</p>
        <textarea id="vorsatz-input" rows="2" style="width:100%" placeholder="Ein Satz reicht."></textarea>
        <div class="actions"><button id="vorsatz-done-btn" class="btn-primary">Fertig</button></div>
      </div>`;
    container.querySelector("#vorsatz-done-btn")!.addEventListener("click", () => {
      void (async () => {
        const text = (container.querySelector<HTMLTextAreaElement>("#vorsatz-input")!.value ?? "").trim();
        if (text) await setMetaValue(VORSATZ_KEY, { text, at: Date.now() });
        onDone();
      })();
    });
  })();
}

function showFinalSummary(container: HTMLElement, stats: SessionStats): void {
  container.innerHTML = `
    <h1>Geschafft!</h1>
    <p>${stats.correctCount} von ${stats.totalGraded} richtig.</p>
    <div class="actions">
      ${
        stats.tacticLike.length > 0
          ? `<button id="timed-btn" class="btn-primary">Nochmal mit Zeitlimit (${TIMED_SECONDS}s pro Aufgabe)</button>`
          : ""
      }
      <a href="#/" class="btn-secondary">Zur Startseite</a>
    </div>`;
  container.querySelector("#timed-btn")?.addEventListener("click", () => {
    runQueue(container, stats.tacticLike, () => TIMED_SECONDS, "Mit Zeitlimit", false, (correctCount, completed) => {
      showFinalSummary(container, { correctCount, totalGraded: completed.length, tacticLike: [], blitzStages: stats.blitzStages });
    });
  });
}

function runQueue(
  container: HTMLElement,
  queue: QueueEntry[],
  secondsLimitFor: (item: TrainingItem) => number | null,
  blockLabel: string,
  hideTopic: boolean,
  onBlockDone: (correctCount: number, completed: QueueEntry[]) => void,
): void {
  let idx = 0;
  let correctCount = 0;
  const completed: QueueEntry[] = [];

  const next = (): void => {
    if (idx >= queue.length) {
      onBlockDone(correctCount, completed);
      return;
    }
    const entry = queue[idx];
    const reps = entry.review.srs.reps;
    const secondsLimit = secondsLimitFor(entry.item);
    const onDone = async (cleanCorrect: boolean, hadLapse: boolean): Promise<void> => {
      correctCount += cleanCorrect ? 1 : 0;
      completed.push(entry);
      const review = (await getTrainingReview(entry.item.id)) ?? entry.review;
      const newSrs = applySrsAnswer(review.srs, cleanCorrect);
      await saveTrainingReview({
        itemId: entry.item.id,
        srs: newSrs,
        history: [...review.history, { at: Date.now(), correct: cleanCorrect, secondsLimit }],
      });

      // Wiedervorlage: nach einem Fehler kommt dieselbe Aufgabe später in dieser Runde noch
      // einmal, dazu – falls vorhanden – eine ANDERE Aufgabe mit demselben Fehlertyp.
      if (hadLapse) {
        const reinsertAt = Math.min(queue.length, idx + 1 + 4);
        queue.splice(reinsertAt, 0, { item: entry.item, review: { ...review, srs: newSrs } });
        if (entry.item.errorType) {
          const excludeIds = new Set(queue.map((e) => e.item.id));
          const alt = await findAlternativeItem(entry.item.errorType, excludeIds);
          if (alt) {
            const altReview = (await getTrainingReview(alt.id)) ?? { itemId: alt.id, srs: newSrsState(), history: [] };
            queue.push({ item: alt, review: altReview });
          }
        }
      }

      idx++;
      next();
    };
    renderTaskCard(container, entry, idx + 1, queue.length, blockLabel, secondsLimit, hideTopic, reps, onDone);
  };

  next();
}

function renderTaskCard(
  container: HTMLElement,
  entry: QueueEntry,
  position: number,
  total: number,
  blockLabel: string,
  secondsLimit: number | null,
  hideTopic: boolean,
  reps: number,
  onDone: (cleanCorrect: boolean, hadLapse: boolean) => void,
): void {
  container.innerHTML = `
    <p class="day-plan-progress">${escapeHtml(blockLabel)} · Aufgabe ${position} / ${total}</p>
    <div id="task-area"></div>
  `;
  const area = container.querySelector<HTMLElement>("#task-area")!;
  const item = entry.item;
  if (item.kind === "own_threat") {
    renderThreatTask(area, item, secondsLimit, (correct) => onDone(correct, false));
  } else if (item.kind === "own_advantage") {
    renderAdvantageTask(area, item, (correct) => onDone(correct, false));
  } else {
    renderMoveTask(area, item, secondsLimit, hideTopic, reps, onDone);
  }
}

// --- own_error / lichess: besten Zug finden ---
function renderMoveTask(
  area: HTMLElement,
  item: TrainingItem,
  secondsLimit: number | null,
  hideTopic: boolean,
  reps: number,
  onDone: (cleanCorrect: boolean, hadLapse: boolean) => void,
): void {
  const timed = secondsLimit !== null;
  let hintLevel = 0;
  let done = false;
  let timerHandle: number | null = null;
  let secondsLeft = secondsLimit ?? 0;
  let stage: "finding" | "secondAttempt" | "confirmSolution" = "finding";

  const solutionUci = item.solutionPv ?? item.acceptableUci;
  const moverColorChar = item.mover === "white" ? "w" : "b";
  // pillar steuert die Merksatz-/Quiz-Inhalte NACH der Antwort - die stimmen unabhängig
  // davon, ob die Kontextzeile VOR der Antwort das Thema verraten durfte.
  const pillar = item.errorType ? pillarOfErrorType(item.errorType) : null;

  area.innerHTML = `
    <div class="task-card">
      ${contextStripHtml(hideTopic ? null : pillar, "Finde den besten Zug")}
      <p class="stat-line">${item.mover === "white" ? "Weiß" : "Schwarz"} am Zug${timed ? ` · noch <span id="timer">${secondsLeft}</span>s` : ""}</p>
      <div class="board-wrap"><div id="task-board"></div></div>
      <p id="step-label" class="stat-line" hidden></p>
      <div class="actions">
        <button id="hint-btn" class="btn-secondary">Tipp</button>
      </div>
      <div id="hint-box" class="hint-box"></div>
      <div id="feedback-area"></div>
    </div>`;

  const boardEl = area.querySelector<HTMLElement>("#task-board")!;
  const board = new ChessBoard(boardEl, item.fen, {
    interactive: true,
    orientation: item.mover,
    onMove: (move) => {
      if (done) return;
      if (stage === "finding") void handleFirstAttempt(move.uci);
      else if (stage === "secondAttempt") void handleSecondAttempt(move.uci);
      else handleConfirmSolution(move.uci);
    },
  });

  function isAcceptable(uci: string): boolean {
    return (item.acceptableUci ?? []).some((a) => a.slice(0, 4) === uci.slice(0, 4) && a.slice(4) === uci.slice(4));
  }

  function applyUciLocal(fen: string, uci: string): string {
    const chess = new Chess(fen);
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
    return chess.fen();
  }

  /** Wandelt eine Lösungsvariante in anklickbare Brett-Schritte um (Ausgangsstellung + jeder Zug). */
  function buildSteps(uciMoves: string[] | undefined): { fen: string; san: string | null; uci: string | null }[] {
    const steps: { fen: string; san: string | null; uci: string | null }[] = [{ fen: item.fen, san: null, uci: null }];
    if (!uciMoves) return steps;
    const chess = new Chess(item.fen);
    for (const uci of uciMoves.slice(0, 6)) {
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci.slice(4) : undefined,
      });
      if (!m) break;
      steps.push({ fen: chess.fen(), san: m.san, uci });
    }
    return steps;
  }

  function removeHintUi(): void {
    area.querySelector("#hint-btn")!.closest(".actions")?.remove();
    area.querySelector("#hint-box")?.remove();
  }

  async function handleFirstAttempt(uci: string): Promise<void> {
    if (isAcceptable(uci)) {
      finishCorrect(uci, false);
      return;
    }
    done = true; // sperrt weitere Klicks, während die Auswertung läuft
    const feedback = area.querySelector("#feedback-area")!;
    feedback.innerHTML = `<p class="stat-line">Werte deinen Zug aus...</p>`;
    let judgment: MoveJudgment | null = null;
    try {
      judgment = await judgeUserMove(getEngine(), item.fen, uci, item.mover, DEFAULT_THRESHOLDS.fastNodes);
    } catch {
      judgment = null;
    }
    if (timed) {
      // Zeitlimit-Modus: kein zweistufiger Ablauf, direkt auflösen (schon mal gelerntes prüfen).
      finishWrongFinal(judgment, false);
      return;
    }
    showPunishment(uci, judgment);
  }

  /** Stufe 1 bei Fehler: zeigt ZUERST nur, wie der Gegner den Zug bestraft – noch keine Lösung. */
  function showPunishment(uci: string, judgment: MoveJudgment | null): void {
    const feedback = area.querySelector("#feedback-area")!;
    const fenAfterOwn = applyUciLocal(item.fen, uci);
    let finalFen = fenAfterOwn;
    const arrows = [arrowFor(uci, "own" as const)];
    let opponentReplyMove: { from: Square; to: Square } | undefined;
    if (judgment?.opponentReplyUci) {
      finalFen = applyUciLocal(fenAfterOwn, judgment.opponentReplyUci);
      arrows.push(arrowFor(judgment.opponentReplyUci, "opponent"));
      opponentReplyMove = {
        from: judgment.opponentReplyUci.slice(0, 2) as Square,
        to: judgment.opponentReplyUci.slice(2, 4) as Square,
      };
    }
    board.setFen(finalFen, opponentReplyMove, arrows);
    feedback.innerHTML = `
      <div class="task-feedback wrong">
        <p class="feedback-title">Schau, was dann passiert:</p>
        ${judgment ? `<p class="feedback-explain">${escapeHtml(judgment.description)}</p>` : ""}
        ${judgment?.opponentReply ? `<p class="feedback-explain">Der Gegner kann danach antworten: ${escapeHtml(judgment.opponentReply)}</p>` : ""}
      </div>
      <div class="actions"><button id="continue-btn" class="btn-primary">Weiter</button></div>`;
    feedback.querySelector("#continue-btn")!.addEventListener("click", startSecondAttempt);
  }

  /** Stufe 2: zurück auf Anfang, Hinweis als Frage, zweiter Versuch. */
  function startSecondAttempt(): void {
    stage = "secondAttempt";
    done = false;
    board.setFen(item.fen);
    board.setArrows([]);
    board.setInteractive(true);
    area.querySelector("#feedback-area")!.innerHTML = "";
    const box = area.querySelector("#hint-box")!;
    const question = pillar
      ? PILLAR_QUESTIONS[pillar]
      : "Was hat sich durch deinen letzten Zug verändert – und ist das ein Problem?";
    box.textContent = `Zweiter Versuch – Frage: ${question}`;
  }

  async function handleSecondAttempt(uci: string): Promise<void> {
    if (isAcceptable(uci)) {
      finishCorrect(uci, true);
      return;
    }
    done = true;
    const feedback = area.querySelector("#feedback-area")!;
    feedback.innerHTML = `<p class="stat-line">Werte deinen Zug aus...</p>`;
    let judgment: MoveJudgment | null = null;
    try {
      judgment = await judgeUserMove(getEngine(), item.fen, uci, item.mover, DEFAULT_THRESHOLDS.fastNodes);
    } catch {
      judgment = null;
    }
    finishWrongFinal(judgment, true);
  }

  /** Stufe 3 nach dem zweiten Fehler: jetzt erst die Lösung – den ersten Zug selbst ausführen. */
  function finishWrongFinal(judgment: MoveJudgment | null, wasSecondAttempt: boolean): void {
    done = true;
    if (timerHandle !== null) window.clearInterval(timerHandle);
    const feedback = area.querySelector("#feedback-area")!;
    const myMoveHtml = judgment
      ? `<p class="feedback-explain"><strong>Dein Zug:</strong> ${escapeHtml(judgment.description)}</p>
         <p class="stat-line">Das kostet dich etwa ${Math.max(0, Math.round(judgment.winProbLoss))} Prozentpunkte Gewinnwahrscheinlichkeit.</p>
         ${judgment.opponentReply ? `<p class="feedback-explain">Der Gegner kann danach antworten: ${escapeHtml(judgment.opponentReply)}</p>` : ""}`
      : "";
    feedback.innerHTML = `
      <div class="task-feedback wrong">
        <p class="feedback-title">${wasSecondAttempt ? "Auch beim zweiten Versuch nicht ganz." : "Das war nicht der beste Zug."}</p>
        ${item.errorType ? `<p class="stat-line">Thema: ${ERROR_LABELS[item.errorType]}</p>` : ""}
        ${myMoveHtml}
      </div>
      <div id="tail-area"></div>`;

    if (!solutionUci?.length) {
      board.setInteractive(false);
      void resolveWithExplanation(false, false, true);
      return;
    }
    if (timed) {
      // Zeitlimit-Modus: Lösung direkt zeigen, ohne eigene Ausführung zu verlangen.
      board.setInteractive(false);
      void resolveWithExplanation(false, false, true);
      return;
    }
    feedback.querySelector("#tail-area")!.innerHTML = `<p class="feedback-explain">Jetzt spielst du den ersten Lösungszug selbst – die markierte Figur ist der Schlüssel.</p>`;
    board.setFen(item.fen);
    board.setArrows([]);
    board.setInteractive(true);
    board.setHighlights([squareFromUci(solutionUci[0], "from")]);
    done = false;
    stage = "confirmSolution";
  }

  function handleConfirmSolution(uci: string): void {
    const sol = solutionUci![0];
    const matches = uci.slice(0, 4) === sol.slice(0, 4) && (sol.length <= 4 || uci.slice(4) === sol.slice(4));
    if (matches) {
      done = true;
      board.setInteractive(false);
      void resolveWithExplanation(false, false, true);
      return;
    }
    board.setFen(item.fen);
    board.setHighlights([squareFromUci(sol, "from")]);
    const tail = area.querySelector("#tail-area");
    if (tail) tail.innerHTML = `<p class="feedback-explain">Nicht ganz – schau auf das markierte Feld.</p>`;
  }

  function finishCorrect(uci: string, wasSecondAttempt: boolean): void {
    done = true;
    if (timerHandle !== null) window.clearInterval(timerHandle);
    board.setInteractive(false);
    const feedback = area.querySelector("#feedback-area")!;
    feedback.innerHTML = `
      <div class="task-feedback correct">
        <p class="feedback-title">${wasSecondAttempt ? "Richtig! (beim zweiten Versuch)" : "Richtig!"}</p>
        ${item.errorType ? `<p class="stat-line">Thema: ${ERROR_LABELS[item.errorType]}</p>` : ""}
      </div>
      <div id="quiz-area"></div>
      <div id="tail-area"></div>`;

    const quiz = !wasSecondAttempt && reps <= 1 ? quizForMove(item.fen, uci) : null;
    if (quiz) {
      renderQuiz(quiz, () => void resolveWithExplanation(true, !wasSecondAttempt, wasSecondAttempt));
    } else {
      void resolveWithExplanation(true, !wasSecondAttempt, wasSecondAttempt);
    }
  }

  function renderQuiz(quiz: MoveQuiz, onContinue: () => void): void {
    const quizArea = area.querySelector("#quiz-area")!;
    const options = [quiz.distractors[0], quiz.correct, quiz.distractors[1]];
    quizArea.innerHTML = `
      <div class="task-card">
        <p class="feedback-title">Warum funktioniert das?</p>
        <div class="actions">${options.map((opt) => `<button class="btn-secondary quiz-opt">${escapeHtml(opt)}</button>`).join("")}</div>
        <div id="quiz-feedback"></div>
      </div>`;
    quizArea.querySelectorAll<HTMLButtonElement>(".quiz-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        quizArea.querySelectorAll<HTMLButtonElement>(".quiz-opt").forEach((b) => (b.disabled = true));
        const chosenCorrect = btn.textContent === quiz.correct;
        const fb = quizArea.querySelector("#quiz-feedback")!;
        fb.innerHTML = `
          <p class="stat-line">${chosenCorrect ? "Genau." : `Nicht ganz – richtig war: ${escapeHtml(quiz.correct)}`}</p>
          <div class="actions"><button id="quiz-continue" class="btn-primary">Weiter</button></div>`;
        fb.querySelector("#quiz-continue")!.addEventListener("click", onContinue);
      });
    });
  }

  /** Letzter Schritt, egal ob richtig oder falsch: Lösungs-Stepper + 5-teilige Erklärung + Weiter. */
  async function resolveWithExplanation(wasCorrect: boolean, cleanCorrect: boolean, hadLapse: boolean): Promise<void> {
    removeHintUi();
    const tail = area.querySelector<HTMLElement>("#tail-area")!;
    tail.innerHTML = `<p class="stat-line">Werte die Lösung aus...</p>`;

    let structured: StructuredExplanation | null = null;
    if (solutionUci?.length) {
      try {
        structured = await explainStructured(
          getEngine(),
          item.fen,
          solutionUci,
          moverColorChar,
          DEFAULT_THRESHOLDS.fastNodes,
          DEFAULT_THRESHOLDS.blunderPp,
        );
      } catch {
        structured = null;
      }
    }

    const merksatz = pillar ? PILLAR_QUESTIONS[pillar] : null;
    tail.innerHTML = `
      <div id="stepper-controls"></div>
      ${renderStructuredHtml(structured, merksatz, wasCorrect)}
      <div class="actions"><button id="continue-btn" class="btn-primary">Nächste Aufgabe</button></div>`;

    tail.querySelector("#zwang-info-btn")?.addEventListener("click", () => {
      const box = tail.querySelector<HTMLElement>("#zwang-info-box")!;
      box.hidden = !box.hidden;
    });
    tail.querySelector("#falle-btn")?.addEventListener("click", () => {
      if (!structured?.naechsteFalle) return;
      const stepsForFalle = buildSteps(solutionUci);
      const posBeforeFalle = stepsForFalle[2]?.fen;
      if (!posBeforeFalle) return;
      board.setFen(posBeforeFalle);
      board.setArrows([arrowFor(structured.naechsteFalle.uci, "danger")]);
    });
    tail.querySelector("#continue-btn")!.addEventListener("click", () => onDone(cleanCorrect, hadLapse));

    if (solutionUci?.length) {
      showSolutionStepper(tail.querySelector<HTMLElement>("#stepper-controls")!);
    }
  }

  function renderStructuredHtml(structured: StructuredExplanation | null, merksatz: string | null, wasCorrect: boolean): string {
    if (!structured) {
      const fallback = describeLine(item.fen, solutionUci, moverColorChar);
      return `<p class="feedback-explain"><strong>${wasCorrect ? "Der Gedanke dahinter:" : "Besser – der Gedanke dahinter:"}</strong> ${escapeHtml(fallback)}</p>`;
    }
    const zwangHtml = structured.zwang
      ? `<p class="feedback-explain"><strong>Zwang:</strong> ${escapeHtml(structured.zwang.satz)}
           <button id="zwang-info-btn" class="btn-secondary" style="padding:1px 8px;font-size:0.85em;margin-left:4px">?</button></p>
         <div id="zwang-info-box" class="hint-box" hidden>${escapeHtml(ERZWUNGEN_VS_ZUGZWANG_TEXT)}</div>`
      : "";
    const merksatzHtml = merksatz ? `<p class="feedback-explain"><strong>Merksatz:</strong> ${escapeHtml(merksatz)}</p>` : "";
    const tiefeHtml = `
      <details class="more-depth">
        <summary>Mehr Tiefe</summary>
        ${structured.wennAnders ? `<p class="feedback-explain">${escapeHtml(structured.wennAnders)}</p>` : `<p class="stat-line">Keine belegbare, deutlich andere Alternative gefunden.</p>`}
        ${
          structured.naechsteFalle
            ? `<p class="feedback-explain">${escapeHtml(structured.naechsteFalle.text)}
                 <button id="falle-btn" class="btn-secondary" style="padding:1px 8px;font-size:0.85em;margin-left:4px">Falle zeigen</button></p>`
            : ""
        }
      </details>`;
    return `
      <p class="feedback-explain"><strong>Idee:</strong> ${escapeHtml(structured.idee)}</p>
      ${zwangHtml}
      ${merksatzHtml}
      ${tiefeHtml}`;
  }

  function showSolutionStepper(controlsHost: HTMLElement): void {
    board.setFen(item.fen);
    const steps = buildSteps(solutionUci);
    const stepLabel = area.querySelector<HTMLElement>("#step-label")!;
    stepLabel.hidden = false;
    controlsHost.innerHTML = `
      <div class="actions"><button id="sol-prev" class="btn-secondary">← Zurück</button><button id="sol-next" class="btn-secondary">Weiter →</button></div>
      <p class="arrow-legend stat-line">Blau = dein Zug &middot; Orange = Antwort des Gegners &middot; Rot = Gefahr/Falle</p>`;
    let stepIdx = 0;
    let prevStepIdx = 0;
    const renderStep = (): void => {
      // Zeigt von der aktuellen Stellung aus gleich die nächsten bis zu 3 Halbzüge als
      // Pfeile auf einmal – die ganze erzwungene Folge auf einen Blick statt Klick für Klick.
      const upcoming = steps.slice(stepIdx + 1, stepIdx + 4);
      const arrows = upcoming
        .filter((s) => s.uci)
        .map((s, i) => arrowFor(s.uci!, (stepIdx + i) % 2 === 0 ? "own" : "opponent"));
      // Nur beim Vorwärtsklick um genau einen Zug ist der gerade gespielte Zug bekannt
      // und wird animiert gleitend gezeigt - rückwärts oder übersprungen springt es wie bisher.
      const justPlayedUci = stepIdx === prevStepIdx + 1 ? steps[stepIdx].uci : null;
      const lastMove = justPlayedUci
        ? { from: justPlayedUci.slice(0, 2) as Square, to: justPlayedUci.slice(2, 4) as Square }
        : undefined;
      board.setFen(steps[stepIdx].fen, lastMove, arrows);
      stepLabel.textContent = stepIdx === 0 ? "Ausgangsstellung" : `Zug ${stepIdx}: ${steps[stepIdx].san}`;
      (controlsHost.querySelector("#sol-prev") as HTMLButtonElement).disabled = stepIdx === 0;
      (controlsHost.querySelector("#sol-next") as HTMLButtonElement).disabled = stepIdx === steps.length - 1;
      prevStepIdx = stepIdx;
    };
    controlsHost.querySelector("#sol-prev")!.addEventListener("click", () => {
      if (stepIdx > 0) {
        stepIdx--;
        renderStep();
      }
    });
    controlsHost.querySelector("#sol-next")!.addEventListener("click", () => {
      if (stepIdx < steps.length - 1) {
        stepIdx++;
        renderStep();
      }
    });
    renderStep();
  }

  area.querySelector("#hint-btn")!.addEventListener("click", () => {
    hintLevel++;
    const box = area.querySelector("#hint-box")!;
    const bestUci = item.acceptableUci?.[0];
    if (hintLevel === 1) {
      box.textContent = item.errorType
        ? `Es geht um: ${ERROR_LABELS[item.errorType]}`
        : "Schau genau hin, welche Figuren sich gegenseitig angreifen.";
    } else if (hintLevel === 2 && bestUci) {
      const from = squareFromUci(bestUci, "from");
      board.setHighlights([from]);
      box.textContent = `Eine Figur auf ${from} ist der Schlüssel.`;
    } else if (bestUci) {
      box.textContent = `Lösung: ${uciLineToSan(item.fen, [bestUci], 1)}`;
    }
  });

  if (timed) {
    timerHandle = window.setInterval(() => {
      secondsLeft--;
      const el = area.querySelector("#timer");
      if (el) el.textContent = String(secondsLeft);
      if (secondsLeft <= 0 && !done) {
        done = true;
        finishWrongFinal(null, false);
      }
    }, 1000);
  }
}

// --- own_threat: Drohungs-Check ---
function renderThreatTask(
  area: HTMLElement,
  item: TrainingItem,
  _secondsLimit: number | null,
  onDone: (correct: boolean) => void,
): void {
  area.innerHTML = `
    <div class="task-card">
      ${contextStripHtml("drohung_sehen", "Was droht der Gegner?")}
      <p class="stat-line">${item.mover === "white" ? "Weiß" : "Schwarz"} am Zug. Droht hier gerade etwas Konkretes?</p>
      <div class="board-wrap"><div id="task-board"></div></div>
      <div class="actions">
        <button id="yes-btn" class="btn-secondary">Ja, es droht etwas</button>
        <button id="no-btn" class="btn-secondary">Nein, Stellung ist ruhig</button>
      </div>
      <div id="feedback-area"></div>
    </div>`;
  const boardEl = area.querySelector<HTMLElement>("#task-board")!;
  const board = new ChessBoard(boardEl, item.fen, { interactive: false, orientation: item.mover });

  function answer(saysYes: boolean): void {
    const correct = saysYes === item.hasThreat;
    if (item.hasThreat && item.threatUci) {
      board.setArrows([arrowFor(item.threatUci, "opponent")]);
    }
    const feedback = area.querySelector("#feedback-area")!;
    feedback.innerHTML = `
      <div class="task-feedback ${correct ? "correct" : "wrong"}">
        ${correct ? "Richtig!" : "Das stimmt so nicht ganz."}
        ${item.hasThreat ? `<div class="stat-line">Drohung: ${escapeHtml(uciLineToSan(opponentToMoveFen(item.fen), [item.threatUci!], 1))}</div>` : `<div class="stat-line">Hier gab es keine konkrete Drohung.</div>`}
      </div>
      <div class="actions"><button id="continue-btn" class="btn-primary">Weiter</button></div>`;
    feedback.querySelector("#continue-btn")!.addEventListener("click", () => onDone(correct));
    (area.querySelector("#yes-btn") as HTMLButtonElement).disabled = true;
    (area.querySelector("#no-btn") as HTMLButtonElement).disabled = true;
  }

  area.querySelector("#yes-btn")!.addEventListener("click", () => answer(true));
  area.querySelector("#no-btn")!.addEventListener("click", () => answer(false));
}

// --- own_advantage: Vorteil gegen die Engine zu Ende spielen ---
function renderAdvantageTask(area: HTMLElement, item: TrainingItem, onDone: (correct: boolean) => void): void {
  const MAX_PLIES = 40;
  let pliesPlayed = 0;
  let finished = false;

  area.innerHTML = `
    <div class="task-card">
      ${contextStripHtml("vorsprung_heimbringen", "Vorteil verwerten")}
      <p class="stat-line">Du stehst hier gewonnen – spiel die Stellung bis zum Matt oder bis der Gegner aufgibt (hier: deutlicher Materialvorsprung reicht).</p>
      <div class="board-wrap"><div id="task-board"></div></div>
      <p id="status-line" class="stat-line"></p>
      <div class="actions" id="done-actions" hidden>
        <button id="continue-btn" class="btn-primary">Weiter</button>
      </div>
    </div>`;

  const boardEl = area.querySelector<HTMLElement>("#task-board")!;
  const statusLine = area.querySelector<HTMLElement>("#status-line")!;
  const board = new ChessBoard(boardEl, item.fen, {
    interactive: true,
    orientation: item.mover,
    onMove: () => {
      pliesPlayed++;
      void afterUserMove();
    },
  });

  async function afterUserMove(): Promise<void> {
    if (finished) return;
    const fen = board.getFen();
    const outcome = checkOutcome(fen);
    if (outcome) {
      finish(outcome === "win");
      return;
    }
    statusLine.textContent = "Gegner denkt nach...";
    const engine = getEngine();
    const result = await engine.analyze(fen, { nodes: 800 });
    if (!result.bestMoveUci) {
      finish(true);
      return;
    }
    const from = result.bestMoveUci.slice(0, 2);
    const to = result.bestMoveUci.slice(2, 4);
    const promotion = result.bestMoveUci.length > 4 ? result.bestMoveUci.slice(4) : undefined;
    board.setFen(applyUci(fen, from, to, promotion), { from: from as Square, to: to as Square });
    pliesPlayed++;
    const outcome2 = checkOutcome(board.getFen());
    if (outcome2) {
      finish(outcome2 === "win");
    } else if (pliesPlayed >= MAX_PLIES) {
      finish(false);
    } else {
      statusLine.textContent = "Du bist am Zug.";
    }
  }

  function checkOutcome(fen: string): "win" | "lose" | "draw" | null {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      const winnerIsUser = chess.turn() !== item.mover[0];
      return winnerIsUser ? "win" : "lose";
    }
    if (chess.isDraw() || chess.isStalemate()) return "draw";
    return null;
  }

  function finish(success: boolean): void {
    finished = true;
    statusLine.textContent = success
      ? "Geschafft – gut verwertet!"
      : "Nicht ganz geschafft, aber gutes Training. Schau es dir in Ruhe nochmal an.";
    area.querySelector("#done-actions")!.removeAttribute("hidden");
    area.querySelector("#continue-btn")!.addEventListener("click", () => onDone(success));
  }

  statusLine.textContent =
    item.fen.split(" ")[1] === item.mover[0] ? "Du bist am Zug." : "Gegner ist am Zug...";
  if (item.fen.split(" ")[1] !== item.mover[0]) {
    void (async () => {
      const engine = getEngine();
      const result = await engine.analyze(item.fen, { nodes: 800 });
      if (result.bestMoveUci) {
        const from = result.bestMoveUci.slice(0, 2);
        const to = result.bestMoveUci.slice(2, 4);
        const promotion = result.bestMoveUci.length > 4 ? result.bestMoveUci.slice(4) : undefined;
        board.setFen(applyUci(item.fen, from, to, promotion), { from: from as Square, to: to as Square });
        statusLine.textContent = "Du bist am Zug.";
      }
    })();
  }
}

/** threatUci wurde an der Stellung mit dem Gegner am Zug berechnet (siehe generators.ts). */
function opponentToMoveFen(fen: string): string {
  const parts = fen.split(" ");
  parts[1] = parts[1] === "w" ? "b" : "w";
  return parts.join(" ");
}

function applyUci(fen: string, from: string, to: string, promotion?: string): string {
  const chess = new Chess(fen);
  chess.move({ from, to, promotion });
  return chess.fen();
}
