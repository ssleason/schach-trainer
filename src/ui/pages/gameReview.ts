import type { Square } from "chess.js";
import { getGame, getMoves } from "../../db";
import { ChessBoard } from "../chessboard";
import { ERROR_LABELS } from "../../stats/homeStats";
import { ERROR_EXPLANATIONS } from "../../content/errorExplanations";
import { markGameReviewed } from "../../training/dayPlan";
import { pillarOfErrorType } from "../../stats/report";
import { PILLAR_LABELS } from "../../types";
import { formatEval, escapeHtml } from "../format";
import type { MoveAnalysis } from "../../types";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const GUESS_OPTIONS: { label: string; hint: string }[] = [
  { label: "Figur eingestellt/verloren", hint: "eigene_figur_eingestellt" },
  { label: "Drohung übersehen", hint: "drohung_uebersehen" },
  { label: "Taktik verpasst", hint: "kurze_taktik_verpasst" },
  { label: "Matt verpasst/zugelassen", hint: "matt" },
  { label: "Nicht sicher", hint: "unklar" },
];

export async function renderGameReview(container: HTMLElement, gameId: string): Promise<void> {
  const [game, moves] = await Promise.all([getGame(gameId), getMoves(gameId)]);
  if (!game || moves.length === 0) {
    container.innerHTML = `<p>Partie nicht gefunden. <a href="#/games">Zurück</a></p>`;
    return;
  }
  const analyzed = moves.every((m) => m.analysisDepth !== null);

  let currentPly = -1; // -1 = Startstellung
  const marked: { ply: number; guess: string }[] = [];
  let revealed = false;

  container.innerHTML = `
    <p><a href="#/game/${gameId}">← Zur Zug-für-Zug-Ansicht</a></p>
    <h1>Partie-Rückblick</h1>
    <p>${escapeHtml(game.white)} – ${escapeHtml(game.black)}. Geh die Partie durch und markiere bis zu 3 Stellen, an denen sie deiner Meinung nach gekippt ist – ohne Hilfe der Engine. Erst danach zeigt dir die App die Auflösung.</p>
    <div class="board-wrap"><div id="review-board"></div></div>
    <div class="actions">
      <button id="prev-btn" class="btn-secondary">← Zurück</button>
      <button id="next-btn" class="btn-secondary">Weiter →</button>
    </div>
    <p id="ply-label" class="stat-line"></p>
    <div id="mark-area"></div>
    <div id="marked-list"></div>
    <div class="actions">
      <button id="reveal-btn" class="btn-primary" ${analyzed ? "" : "disabled"}>Auflösung zeigen</button>
    </div>
    ${analyzed ? "" : `<p class="missing">Diese Partie ist noch nicht vollständig analysiert, die Auflösung fehlt deshalb noch.</p>`}
    <div id="reveal-area"></div>
  `;

  const boardEl = container.querySelector<HTMLElement>("#review-board")!;
  const board = new ChessBoard(boardEl, START_FEN, { interactive: false });

  let prevPly = -1;

  function fenAt(ply: number): string {
    return ply < 0 ? START_FEN : moves[ply].fenAfter;
  }

  function renderStep(): void {
    // Nur beim Vorwärtsklick um genau einen Halbzug ist der gerade gespielte Zug bekannt
    // und wird animiert gleitend gezeigt - rückwärts springt es wie bisher.
    const justPlayedUci = currentPly === prevPly + 1 && currentPly >= 0 ? moves[currentPly].uci : null;
    const lastMove = justPlayedUci
      ? { from: justPlayedUci.slice(0, 2) as Square, to: justPlayedUci.slice(2, 4) as Square }
      : undefined;
    board.setFen(fenAt(currentPly), lastMove);
    prevPly = currentPly;
    const label = container.querySelector("#ply-label")!;
    if (currentPly < 0) {
      label.textContent = "Startstellung";
    } else {
      const m = moves[currentPly];
      label.textContent = `${m.mover === "white" ? `${m.moveNumber}.` : `${m.moveNumber}...`} ${m.san}`;
    }
    (container.querySelector("#prev-btn") as HTMLButtonElement).disabled = currentPly < 0;
    (container.querySelector("#next-btn") as HTMLButtonElement).disabled = currentPly >= moves.length - 1;

    const markArea = container.querySelector("#mark-area")!;
    if (currentPly < 0 || revealed) {
      markArea.innerHTML = "";
    } else if (marked.some((x) => x.ply === currentPly)) {
      markArea.innerHTML = `<p class="stat-line">Dieser Zug ist bereits markiert.</p>`;
    } else if (marked.length >= 3) {
      markArea.innerHTML = `<p class="stat-line">Du hast schon 3 Stellen markiert.</p>`;
    } else {
      markArea.innerHTML = `
        <p><strong>Hier markieren:</strong> was ist hier passiert?</p>
        <div class="actions">
          ${GUESS_OPTIONS.map((o) => `<button type="button" class="btn-secondary guess-btn" data-hint="${o.hint}">${o.label}</button>`).join("")}
        </div>`;
      markArea.querySelectorAll<HTMLButtonElement>(".guess-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          marked.push({ ply: currentPly, guess: btn.dataset.hint! });
          renderStep();
          renderMarkedList();
        });
      });
    }
  }

  function renderMarkedList(): void {
    const list = container.querySelector("#marked-list")!;
    if (marked.length === 0) {
      list.innerHTML = "";
      return;
    }
    list.innerHTML = `<p><strong>Deine Markierungen (${marked.length}/3):</strong></p><ul>${marked
      .map((x) => {
        const m = moves[x.ply];
        const label = GUESS_OPTIONS.find((o) => o.hint === x.guess)?.label ?? x.guess;
        return `<li>${m.mover === "white" ? `${m.moveNumber}.` : `${m.moveNumber}...`} ${escapeHtml(m.san)} – ${escapeHtml(label)}</li>`;
      })
      .join("")}</ul>`;
  }

  container.querySelector("#prev-btn")!.addEventListener("click", () => {
    if (currentPly >= 0) {
      currentPly--;
      renderStep();
    }
  });
  container.querySelector("#next-btn")!.addEventListener("click", () => {
    if (currentPly < moves.length - 1) {
      currentPly++;
      renderStep();
    }
  });

  container.querySelector("#reveal-btn")!.addEventListener("click", () => {
    revealed = true;
    renderStep();
    renderReveal(container, moves, marked);
    void markGameReviewed(gameId);
  });

  renderStep();
  renderMarkedList();
}

function actualTurningPoints(moves: MoveAnalysis[]): MoveAnalysis[] {
  return [...moves]
    .filter((m) => m.winProbLoss !== null)
    .sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0))
    .slice(0, 3)
    .sort((a, b) => a.ply - b.ply);
}

function renderReveal(container: HTMLElement, moves: MoveAnalysis[], marked: { ply: number; guess: string }[]): void {
  const actual = actualTurningPoints(moves);
  const markedPlies = new Set(marked.map((x) => x.ply));
  const matches = actual.filter((m) => markedPlies.has(m.ply)).length;

  const area = container.querySelector("#reveal-area")!;
  area.innerHTML = `
    <div class="card card-focus">
      <h2>Auflösung</h2>
      <p>Du hast ${matches} von ${actual.length} echten Wendepunkten markiert.</p>
      ${actual
        .map((m, i) => {
          const pillar = m.errorType ? pillarOfErrorType(m.errorType) : null;
          const errorInfo = m.errorType
            ? `<p><strong>${ERROR_LABELS[m.errorType]}:</strong> ${ERROR_EXPLANATIONS[m.errorType].wasPassiert}${pillar ? ` <span class="stat-line">(Pfeiler: ${PILLAR_LABELS[pillar]})</span>` : ""}</p>`
            : `<p class="missing">Kein eindeutiger Fehlertyp zugeordnet (Verlust unter der Fehler-Schwelle oder nicht eindeutig).</p>`;
          return `
          <div class="task-card">
            <h3>Wendepunkt ${i + 1}: ${m.mover === "white" ? `${m.moveNumber}.` : `${m.moveNumber}...`} ${escapeHtml(m.san)} (${m.mover === "white" ? "Weiß" : "Schwarz"})</h3>
            <p class="stat-line">Bewertung ${formatEval(m.evalBeforeCp, m.evalBeforeMate)} → ${formatEval(m.evalAfterCp, m.evalAfterMate)} · Verlust ${m.winProbLoss?.toFixed(0)} Prozentpunkte (aus Sicht ${m.mover === "white" ? "Weiß" : "Schwarz"})</p>
            ${errorInfo}
          </div>`;
        })
        .join("")}
    </div>
    <p><a href="#/train" class="btn-primary btn-link">Weiter im Tagesplan →</a></p>`;
}
