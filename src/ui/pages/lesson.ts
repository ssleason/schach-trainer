import { Chess, type Square } from "chess.js";
import { getEngine } from "../../engine/client";
import { getMetaValue, setMetaValue } from "../../db";
import { ChessBoard } from "../chessboard";
import { describeLine, judgeUserMove, type MoveJudgment } from "../../training/moveExplain";
import { escapeHtml } from "../format";
import { LESSONS } from "../../content/lessons";
import { PILLAR_EXPLANATIONS } from "../../content/pillars";
import { PILLAR_LABELS, PILLAR_QUESTIONS, DEFAULT_THRESHOLDS } from "../../types";
import type { Lesson, LessonProgressEntry, LessonStep, Pillar } from "../../types";

const LESSON_PROGRESS_KEY = "lessonProgress";

function arrowFor(uci: string, kind: "own" | "opponent"): { from: Square; to: Square; kind: "own" | "opponent" } {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, kind };
}

/** Wandelt eine UCI-Zugfolge in anklickbare Brett-Schritte um (Ausgangsstellung + jeder Zug). */
function buildSteps(fen: string, uciMoves: string[]): { fen: string; san: string | null; uci: string | null }[] {
  const steps: { fen: string; san: string | null; uci: string | null }[] = [{ fen, san: null, uci: null }];
  const chess = new Chess(fen);
  for (const uci of uciMoves) {
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
    if (!m) break;
    steps.push({ fen: chess.fen(), san: m.san, uci });
  }
  return steps;
}

function applyUci(fen: string, uci: string): string {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
  return chess.fen();
}

export async function renderLesson(container: HTMLElement, pillarParam: string): Promise<void> {
  const pillar = pillarParam as Pillar;
  const lesson = LESSONS[pillar];
  if (!lesson) {
    container.innerHTML = `<p>Für "${escapeHtml(PILLAR_LABELS[pillar] ?? pillarParam)}" gibt es noch keine Lektion. <a href="#/">Zurück zur Startseite</a></p>`;
    return;
  }

  // Kapitel 1 und 2 sind reiner Text, danach folgen die Schritte aus der Lektion, zuletzt
  // "Mein Vorsatz". Ein Index hält fest, wo man gerade ist.
  const totalChapters = 2 + lesson.steps.length + 1;
  let chapter = 0;

  function renderChapter(): void {
    if (chapter === 0) renderDasPassiertDir();
    else if (chapter === 1) renderDieIdee();
    else if (chapter < 2 + lesson!.steps.length) renderStep(lesson!.steps[chapter - 2]);
    else renderVorsatz();
  }

  function shell(title: string, bodyHtml: string): void {
    container.innerHTML = `
      <p><a href="#/">← Zur Startseite</a></p>
      <p class="day-plan-progress">Lektion "${escapeHtml(lesson!.title)}" · Kapitel ${chapter + 1} / ${totalChapters}</p>
      <h1>${escapeHtml(title)}</h1>
      ${bodyHtml}
    `;
  }

  function nextButton(label = "Weiter"): string {
    return `<div class="actions"><button id="chapter-next" class="btn-primary">${escapeHtml(label)}</button></div>`;
  }

  function wireNext(onClick?: () => boolean | void): void {
    container.querySelector("#chapter-next")?.addEventListener("click", () => {
      if (onClick && onClick() === false) return;
      chapter++;
      renderChapter();
    });
  }

  function renderDasPassiertDir(): void {
    const expl = PILLAR_EXPLANATIONS[pillar];
    shell(
      "Das passiert dir",
      `<p>${escapeHtml(expl.wasPassiert)}</p><p class="stat-line">${escapeHtml(expl.warumPunkte)}</p>${nextButton()}`,
    );
    wireNext();
  }

  function renderDieIdee(): void {
    shell("Die Idee", `<p>${escapeHtml(lesson!.dieIdee)}</p>${nextButton()}`);
    wireNext();
  }

  function renderStep(step: LessonStep): void {
    if (step.kind === "vorgemacht") renderVorgemacht(step);
    else if (step.kind === "im_spiel") renderImSpiel(step);
    else renderUebung(step, step.kind === "gemeinsam");
  }

  // --- Vorgemacht: Brett spielt die Lösung automatisch vor, mit Pfeilen + Erzählung ---
  function renderVorgemacht(step: LessonStep): void {
    shell(
      "Vorgemacht",
      `<p>${escapeHtml(step.intro)}</p>
       <div class="board-wrap"><div id="lesson-board"></div></div>
       <p id="step-label" class="stat-line"></p>
       <div class="actions"><button id="sol-prev" class="btn-secondary">← Zurück</button><button id="sol-next" class="btn-secondary">Weiter →</button></div>
       <p class="feedback-explain" id="vorgemacht-text"></p>
       ${nextButton("Verstanden, weiter")}`,
    );
    const boardEl = container.querySelector<HTMLElement>("#lesson-board")!;
    const board = new ChessBoard(boardEl, step.position.fen, { interactive: false, orientation: step.position.mover });
    const steps = buildSteps(step.position.fen, step.position.solutionUci);
    const moverChar = step.position.mover === "white" ? "w" : "b";
    const narrative = describeLine(step.position.fen, step.position.solutionUci, moverChar);
    let idx = 0;
    let prevIdx = 0;
    const update = (): void => {
      const upcoming = steps.slice(idx + 1, idx + 4);
      const arrows = upcoming.filter((s) => s.uci).map((s, i) => arrowFor(s.uci!, (idx + i) % 2 === 0 ? "own" : "opponent"));
      const justPlayedUci = idx === prevIdx + 1 ? steps[idx].uci : null;
      const lastMove = justPlayedUci
        ? { from: justPlayedUci.slice(0, 2) as Square, to: justPlayedUci.slice(2, 4) as Square }
        : undefined;
      board.setFen(steps[idx].fen, lastMove, arrows);
      container.querySelector("#step-label")!.textContent = idx === 0 ? "Ausgangsstellung" : `Zug ${idx}: ${steps[idx].san}`;
      (container.querySelector("#sol-prev") as HTMLButtonElement).disabled = idx === 0;
      (container.querySelector("#sol-next") as HTMLButtonElement).disabled = idx === steps.length - 1;
      container.querySelector("#vorgemacht-text")!.textContent = idx === steps.length - 1 ? narrative : "";
      prevIdx = idx;
    };
    container.querySelector("#sol-prev")!.addEventListener("click", () => { if (idx > 0) { idx--; update(); } });
    container.querySelector("#sol-next")!.addEventListener("click", () => { if (idx < steps.length - 1) { idx++; update(); } });
    update();
    wireNext();
  }

  // --- Gemeinsam/Allein: Zug finden, bei "Gemeinsam" ist die Merkfrage von Anfang an sichtbar ---
  function renderUebung(step: LessonStep, showHintUpfront: boolean): void {
    let hintLevel = showHintUpfront ? 1 : 0;
    let done = false;
    shell(
      step.kind === "gemeinsam" ? "Gemeinsam" : "Allein",
      `<p>${escapeHtml(step.intro)}</p>
       <p class="stat-line">${step.position.mover === "white" ? "Weiß" : "Schwarz"} am Zug</p>
       <div class="board-wrap"><div id="lesson-board"></div></div>
       <div class="actions"><button id="hint-btn" class="btn-secondary">Tipp</button></div>
       <div id="hint-box" class="hint-box"></div>
       <div id="feedback-area"></div>`,
    );
    const boardEl = container.querySelector<HTMLElement>("#lesson-board")!;
    const board = new ChessBoard(boardEl, step.position.fen, {
      interactive: true,
      orientation: step.position.mover,
      onMove: (move) => {
        if (done) return;
        void handleMove(move.uci);
      },
    });

    function isAcceptable(uci: string): boolean {
      const accepted = step.position.acceptableUci ?? [step.position.solutionUci[0]];
      return accepted.some((a) => a.slice(0, 4) === uci.slice(0, 4) && a.slice(4) === uci.slice(4));
    }

    function renderHintBox(): void {
      const box = container.querySelector("#hint-box")!;
      if (hintLevel >= 1) box.textContent = `Merkfrage: ${PILLAR_QUESTIONS[pillar]}`;
      if (hintLevel >= 2) {
        const from = step.position.solutionUci[0].slice(0, 2) as Square;
        board.setHighlights([from]);
        box.textContent = `Merkfrage: ${PILLAR_QUESTIONS[pillar]} · Schau auf das Feld ${from}.`;
      }
    }
    renderHintBox();

    container.querySelector("#hint-btn")!.addEventListener("click", () => {
      hintLevel++;
      renderHintBox();
    });

    async function handleMove(uci: string): Promise<void> {
      const correct = isAcceptable(uci);
      if (correct) {
        finish(true, null);
        return;
      }
      done = true;
      const feedback = container.querySelector("#feedback-area")!;
      feedback.innerHTML = `<p class="stat-line">Werte deinen Zug aus...</p>`;
      let judgment: MoveJudgment | null = null;
      try {
        judgment = await judgeUserMove(getEngine(), step.position.fen, uci, step.position.mover, DEFAULT_THRESHOLDS.fastNodes);
      } catch {
        judgment = null;
      }
      finish(false, judgment);
    }

    function finish(correct: boolean, judgment: MoveJudgment | null): void {
      done = true;
      board.setInteractive(false);
      container.querySelector("#hint-btn")!.closest(".actions")?.remove();
      container.querySelector("#hint-box")?.remove();
      const narrative = describeLine(step.position.fen, step.position.solutionUci, step.position.mover === "white" ? "w" : "b");
      const myMoveHtml =
        !correct && judgment
          ? `<p class="feedback-explain"><strong>Dein Zug:</strong> ${escapeHtml(judgment.description)}</p>
             <p class="stat-line">Das kostet etwa ${Math.max(0, Math.round(judgment.winProbLoss))} Prozentpunkte Gewinnwahrscheinlichkeit.</p>
             ${judgment.opponentReply ? `<p class="feedback-explain">Danach kann der Gegner: ${escapeHtml(judgment.opponentReply)}</p>` : ""}`
          : "";
      const feedback = container.querySelector("#feedback-area")!;
      feedback.innerHTML = `
        <div class="task-feedback ${correct ? "correct" : "wrong"}">
          <p class="feedback-title">${correct ? "Richtig!" : "Das war nicht der gesuchte Zug."}</p>
          ${myMoveHtml}
          <p class="feedback-explain"><strong>${correct ? "Der Gedanke dahinter:" : "Besser – der Gedanke dahinter:"}</strong> ${escapeHtml(narrative)}</p>
        </div>
        ${nextButton()}`;
      const sol = buildSteps(step.position.fen, step.position.solutionUci);
      board.setFen(step.position.fen);
      board.setArrows(sol.slice(1, 4).filter((s) => s.uci).map((s, i) => arrowFor(s.uci!, i % 2 === 0 ? "own" : "opponent")));
      wireNext();
    }
  }

  // --- Im Spiel: freies Weiterspielen gegen die Engine bis Matt/Patt/Abbruch ---
  function renderImSpiel(step: LessonStep): void {
    const MAX_PLIES = 40;
    let pliesPlayed = 0;
    let finished = false;
    shell(
      "Im Spiel",
      `<p>${escapeHtml(step.intro)}</p>
       <div class="board-wrap"><div id="lesson-board"></div></div>
       <p id="status-line" class="stat-line"></p>
       <div id="done-actions" hidden></div>`,
    );
    const boardEl = container.querySelector<HTMLElement>("#lesson-board")!;
    const statusLine = container.querySelector<HTMLElement>("#status-line")!;
    const board = new ChessBoard(boardEl, step.position.fen, {
      interactive: true,
      orientation: step.position.mover,
      onMove: () => {
        pliesPlayed++;
        void afterUserMove();
      },
    });

    function outcome(fen: string): "win" | "lose" | "stalemate" | null {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) return chess.turn() !== step.position.mover[0] ? "win" : "lose";
      if (chess.isStalemate()) return "stalemate";
      if (chess.isDraw()) return "stalemate";
      return null;
    }

    async function afterUserMove(): Promise<void> {
      if (finished) return;
      const fen = board.getFen();
      const result = outcome(fen);
      if (result) return finish(result);
      statusLine.textContent = "Gegner denkt nach...";
      const engine = getEngine();
      const res = await engine.analyze(fen, { nodes: 800, multiPv: 1 });
      if (!res.bestMoveUci) return finish("win");
      board.setFen(applyUci(fen, res.bestMoveUci), {
        from: res.bestMoveUci.slice(0, 2) as Square,
        to: res.bestMoveUci.slice(2, 4) as Square,
      });
      pliesPlayed++;
      const result2 = outcome(board.getFen());
      if (result2) return finish(result2);
      if (pliesPlayed >= MAX_PLIES) return finish("lose");
      statusLine.textContent = "Du bist am Zug.";
    }

    function finish(result: "win" | "lose" | "stalemate"): void {
      finished = true;
      board.setInteractive(false);
      statusLine.textContent =
        result === "win"
          ? "Matt gesetzt – sauber verwertet!"
          : result === "stalemate"
            ? "Patt! Aus deinem sicheren Sieg wurde ein Remis – genau das soll diese Lektion verhindern. Schau dir die Stellung nochmal in Ruhe an."
            : "Nicht geschafft diesmal – kein Problem, das braucht Übung.";
      container.querySelector("#done-actions")!.removeAttribute("hidden");
      container.querySelector("#done-actions")!.innerHTML = nextButton();
      wireNext();
    }

    statusLine.textContent = "Du bist am Zug.";
  }

  // --- Mein Vorsatz: ein Satz, gespeichert, Lektion abgeschlossen ---
  function renderVorsatz(): void {
    shell(
      "Mein Vorsatz",
      `<p>${escapeHtml(lesson!.vorsatzFrage)}</p>
       <textarea id="vorsatz-input" rows="3" style="width:100%" placeholder="Ein Satz reicht."></textarea>
       <div class="actions"><button id="finish-btn" class="btn-primary">Lektion abschließen</button></div>`,
    );
    container.querySelector("#finish-btn")!.addEventListener("click", () => {
      void (async () => {
        const vorsatz = (container.querySelector<HTMLTextAreaElement>("#vorsatz-input")!.value ?? "").trim();
        const progress = (await getMetaValue<Record<string, LessonProgressEntry>>(LESSON_PROGRESS_KEY)) ?? {};
        progress[pillar] = { completedAt: Date.now(), vorsatz };
        await setMetaValue(LESSON_PROGRESS_KEY, progress);
        container.innerHTML = `
          <h1>Lektion abgeschlossen</h1>
          <p>"${escapeHtml(lesson!.title)}" ist geschafft. Dein Vorsatz: ${vorsatz ? escapeHtml(vorsatz) : "(kein Vorsatz eingetragen)"}</p>
          <div class="actions">
            <a href="#/train" class="btn-primary">Weiter im Tagesplan →</a>
            <a href="#/" class="btn-secondary">Zur Startseite</a>
          </div>`;
      })();
    });
  }

  renderChapter();
}

export async function getLessonProgress(): Promise<Record<string, LessonProgressEntry>> {
  return (await getMetaValue<Record<string, LessonProgressEntry>>(LESSON_PROGRESS_KEY)) ?? {};
}

export function hasLessonFor(pillar: Pillar): boolean {
  return !!LESSONS[pillar];
}

export type { Lesson };
