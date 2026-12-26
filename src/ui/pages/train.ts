import { Chess, type Square } from "chess.js";
import { getEngine } from "../../engine/client";
import { getTrainingReview, saveTrainingReview } from "../../db";
import { refreshOwnTrainingItems, topUpLichessItems, buildDayQueue, type QueueEntry } from "../../training/queue";
import { applySrsAnswer } from "../../training/srs";
import { ChessBoard } from "../chessboard";
import { ERROR_LABELS } from "../../stats/homeStats";
import { uciLineToSan, escapeHtml } from "../format";
import { squareFromUci } from "../../analysis/hanging";
import { describeLine, judgeUserMove, type MoveJudgment } from "../../training/moveExplain";
import { DEFAULT_THRESHOLDS } from "../../types";
import type { TrainingItem } from "../../types";

const TIMED_SECONDS = 15;

function arrowFor(uci: string, kind: "own" | "opponent"): { from: Square; to: Square; kind: "own" | "opponent" } {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, kind };
}

export async function renderTrain(container: HTMLElement): Promise<void> {
  container.innerHTML = `
    <h1>Tagesplan</h1>
    <p>Wie viel Zeit hast du gerade?</p>
    <div class="actions">
      <button class="btn-primary" data-min="10">10 Minuten</button>
      <button class="btn-primary" data-min="20">20 Minuten</button>
      <button class="btn-primary" data-min="30">30 Minuten</button>
    </div>
    <p class="stat-line">Eigene Stellungen aus deinen Partien kommen zuerst, danach passende Aufgaben aus der freien Lichess-Datenbank zu deinem aktuellen Fokus.</p>
  `;
  container.querySelectorAll<HTMLButtonElement>("button[data-min]").forEach((btn) => {
    btn.addEventListener("click", () => startSession(container, Number(btn.dataset.min) as 10 | 20 | 30));
  });
}

async function startSession(container: HTMLElement, minutes: 10 | 20 | 30): Promise<void> {
  container.innerHTML = `<p>Bereite Aufgaben vor...</p>`;
  await refreshOwnTrainingItems();
  try {
    await topUpLichessItems();
  } catch {
    // offline oder Lichess nicht erreichbar -> einfach ohne neue Übertragungsaufgaben weitermachen
  }
  const queue = await buildDayQueue(minutes);
  if (queue.length === 0) {
    container.innerHTML = `
      <h1>Tagesplan</h1>
      <p>Gerade ist nichts fällig – entweder hast du schon alles für heute gemacht, oder es gibt noch keine ausgewerteten Partien. Analysiere mehr Partien unter <a href="#/games">Partien</a>.</p>
      <div class="actions"><button id="back-btn" class="btn-secondary">Zurück</button></div>`;
    container.querySelector("#back-btn")!.addEventListener("click", () => renderTrain(container));
    return;
  }
  runQueue(container, queue, false);
}

function runQueue(container: HTMLElement, queue: QueueEntry[], timed: boolean): void {
  let idx = 0;
  let correctCount = 0;
  const completed: QueueEntry[] = [];

  const next = (): void => {
    if (idx >= queue.length) {
      showSummary();
      return;
    }
    const entry = queue[idx];
    const onDone = async (correct: boolean): Promise<void> => {
      correctCount += correct ? 1 : 0;
      completed.push(entry);
      const review = (await getTrainingReview(entry.item.id)) ?? entry.review;
      const newSrs = applySrsAnswer(review.srs, correct);
      await saveTrainingReview({
        itemId: entry.item.id,
        srs: newSrs,
        history: [...review.history, { at: Date.now(), correct, timed }],
      });
      idx++;
      next();
    };
    renderTaskCard(container, entry, idx + 1, queue.length, timed, onDone);
  };

  const showSummary = (): void => {
    const tacticLike = completed.filter((e) => e.item.kind === "own_error" || e.item.kind === "lichess");
    container.innerHTML = `
      <h1>Geschafft!</h1>
      <p>${correctCount} von ${queue.length} richtig.</p>
      <div class="actions">
        ${
          !timed && tacticLike.length > 0
            ? `<button id="timed-btn" class="btn-primary">Nochmal mit Zeitlimit (${TIMED_SECONDS}s pro Aufgabe)</button>`
            : ""
        }
        <a href="#/" class="btn-secondary">Zur Startseite</a>
      </div>`;
    container.querySelector("#timed-btn")?.addEventListener("click", () => {
      runQueue(container, tacticLike, true);
    });
  };

  next();
}

function renderTaskCard(
  container: HTMLElement,
  entry: QueueEntry,
  position: number,
  total: number,
  timed: boolean,
  onDone: (correct: boolean) => void,
): void {
  container.innerHTML = `
    <p class="day-plan-progress">Aufgabe ${position} / ${total}</p>
    <div id="task-area"></div>
  `;
  const area = container.querySelector<HTMLElement>("#task-area")!;
  const item = entry.item;
  if (item.kind === "own_threat") {
    renderThreatTask(area, item, timed, onDone);
  } else if (item.kind === "own_advantage") {
    renderAdvantageTask(area, item, onDone);
  } else {
    renderMoveTask(area, item, timed, onDone);
  }
}

// --- own_error / lichess: besten Zug finden ---
function renderMoveTask(
  area: HTMLElement,
  item: TrainingItem,
  timed: boolean,
  onDone: (correct: boolean) => void,
): void {
  let hintLevel = 0;
  let done = false;
  let timerHandle: number | null = null;
  let secondsLeft = TIMED_SECONDS;

  area.innerHTML = `
    <div class="task-card">
      <h2>Finde den besten Zug</h2>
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
  let board = new ChessBoard(boardEl, item.fen, {
    interactive: true,
    orientation: item.mover,
    onMove: (move) => {
      if (done) return;
      void handleMove(move.uci);
    },
  });

  async function handleMove(uci: string): Promise<void> {
    const correct = isAcceptable(uci);
    if (correct) {
      finish(true, null, uci);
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
    finish(false, judgment, uci);
  }

  function isAcceptable(uci: string): boolean {
    return (item.acceptableUci ?? []).some((a) => a.slice(0, 4) === uci.slice(0, 4) && a.slice(4) === uci.slice(4));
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

  function finish(correct: boolean, userJudgment: MoveJudgment | null, playedUci: string): void {
    done = true;
    if (timerHandle !== null) window.clearInterval(timerHandle);
    const feedback = area.querySelector("#feedback-area")!;
    const solutionUci = item.solutionPv ?? item.acceptableUci;
    const moverColorChar = item.mover === "white" ? "w" : "b";
    const lineNarrative = describeLine(item.fen, solutionUci, moverColorChar);

    const myMoveHtml =
      !correct && userJudgment
        ? `<p class="feedback-explain"><strong>Dein Zug:</strong> ${escapeHtml(userJudgment.description)}</p>
           <p class="stat-line">Das kostet dich etwa ${Math.max(0, Math.round(userJudgment.winProbLoss))} Prozentpunkte Gewinnwahrscheinlichkeit.</p>
           ${
             userJudgment.opponentReply
               ? `<p class="feedback-explain">Der Gegner kann danach antworten: ${escapeHtml(userJudgment.opponentReply)}</p>`
               : ""
           }`
        : "";

    const canShowSolution = !!solutionUci?.length;

    feedback.innerHTML = `
      <div class="task-feedback ${correct ? "correct" : "wrong"}">
        <p class="feedback-title">${correct ? "Richtig!" : "Das war nicht der beste Zug."}</p>
        ${item.errorType ? `<p class="stat-line">Thema: ${ERROR_LABELS[item.errorType]}</p>` : ""}
        ${myMoveHtml}
        <p class="feedback-explain"><strong>${correct ? "Der Gedanke dahinter:" : "Besser – der Gedanke dahinter:"}</strong> ${escapeHtml(lineNarrative)}</p>
      </div>
      ${canShowSolution ? `<div class="actions"><button id="show-solution-btn" class="btn-secondary">Lösung am Brett ansehen</button></div>` : ""}
      <div class="actions"><button id="continue-btn" class="btn-primary">Nächste Aufgabe</button></div>`;
    feedback.querySelector("#continue-btn")!.addEventListener("click", () => onDone(correct));

    // Brett bleibt erstmal auf der eigenen gespielten Stellung stehen (nur nicht mehr
    // interaktiv) – die Lösung wird nur auf Wunsch eingeblendet, damit der eigene Zug
    // nicht sofort vom Zurücksetzen überdeckt wird.
    board.setInteractive(false);
    if (playedUci) board.setArrows([arrowFor(playedUci, correct ? "own" : "opponent")]);
    area.querySelector("#hint-btn")!.closest(".actions")?.remove();
    area.querySelector("#hint-box")?.remove();

    feedback.querySelector("#show-solution-btn")?.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).closest(".actions")!.remove();
      showSolutionStepper();
    });
  }

  function showSolutionStepper(): void {
    const feedback = area.querySelector("#feedback-area")!;
    board.setFen(item.fen);
    const steps = buildSteps(item.solutionPv ?? item.acceptableUci);
    const stepLabel = area.querySelector<HTMLElement>("#step-label")!;
    stepLabel.hidden = false;
    const controls = document.createElement("div");
    controls.className = "actions";
    controls.innerHTML = `<button id="sol-prev" class="btn-secondary">← Zurück</button><button id="sol-next" class="btn-secondary">Weiter →</button>`;
    feedback.insertBefore(controls, feedback.querySelector("#continue-btn")!.closest(".actions"));
    let stepIdx = 0;
    const renderStep = (): void => {
      board.setFen(steps[stepIdx].fen);
      // Zeigt von der aktuellen Stellung aus gleich die nächsten bis zu 3 Halbzüge als
      // Pfeile auf einmal – die ganze erzwungene Folge auf einen Blick statt Klick für Klick.
      const upcoming = steps.slice(stepIdx + 1, stepIdx + 4);
      board.setArrows(
        upcoming
          .filter((s) => s.uci)
          .map((s, i) => arrowFor(s.uci!, (stepIdx + i) % 2 === 0 ? "own" : "opponent")),
      );
      stepLabel.textContent = stepIdx === 0 ? "Ausgangsstellung" : `Zug ${stepIdx}: ${steps[stepIdx].san}`;
      (controls.querySelector("#sol-prev") as HTMLButtonElement).disabled = stepIdx === 0;
      (controls.querySelector("#sol-next") as HTMLButtonElement).disabled = stepIdx === steps.length - 1;
    };
    controls.querySelector("#sol-prev")!.addEventListener("click", () => {
      if (stepIdx > 0) {
        stepIdx--;
        renderStep();
      }
    });
    controls.querySelector("#sol-next")!.addEventListener("click", () => {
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
        finish(false, null, "");
      }
    }, 1000);
  }
}

// --- own_threat: Drohungs-Check ---
function renderThreatTask(
  area: HTMLElement,
  item: TrainingItem,
  _timed: boolean,
  onDone: (correct: boolean) => void,
): void {
  area.innerHTML = `
    <div class="task-card">
      <h2>Was droht der Gegner?</h2>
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
      <h2>Vorteil verwerten</h2>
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
    board.setFen(applyUci(fen, from, to, promotion));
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
        board.setFen(applyUci(item.fen, from, to, promotion));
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
