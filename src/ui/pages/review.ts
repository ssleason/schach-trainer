import { getMyMoves, getGame, getMetaValue, setMetaValue } from "../../db";
import { ERROR_LABELS } from "../../stats/homeStats";
import { formatEval, escapeHtml, uciLineToSan as pvToSan } from "../format";
import type { ErrorType, MoveAnalysis } from "../../types";

const FEEDBACK_KEY = "errorReviewFeedback";

interface FeedbackEntry {
  gameId: string;
  ply: number;
  correct: boolean;
  note?: string;
}

/** Wählt bis zu 20 Fehler aus, möglichst gleichmäßig über die Fehlertypen verteilt. */
function pickSample(moves: MoveAnalysis[], n: number): MoveAnalysis[] {
  const byType = new Map<ErrorType, MoveAnalysis[]>();
  for (const m of moves) {
    if (!m.errorType) continue;
    const list = byType.get(m.errorType) ?? [];
    list.push(m);
    byType.set(m.errorType, list);
  }
  for (const list of byType.values()) {
    list.sort((a, b) => (b.winProbLoss ?? 0) - (a.winProbLoss ?? 0));
  }
  const types = [...byType.keys()];
  const picked: MoveAnalysis[] = [];
  let round = 0;
  while (picked.length < n && types.some((t) => (byType.get(t)?.length ?? 0) > round)) {
    for (const t of types) {
      const list = byType.get(t)!;
      if (list[round]) picked.push(list[round]);
      if (picked.length >= n) break;
    }
    round++;
  }
  return picked;
}

export async function renderReview(container: HTMLElement): Promise<void> {
  container.innerHTML = `<p>Lade...</p>`;
  const myMoves = await getMyMoves();
  const errorMoves = myMoves.filter((m) => m.errorType !== null);

  if (errorMoves.length === 0) {
    container.innerHTML = `<h1>Fehler prüfen</h1><p>Noch keine eingeordneten Fehler vorhanden. Analysiere zuerst Partien unter <a href="#/games">Partien</a>.</p>`;
    return;
  }

  const sample = pickSample(errorMoves, 20);
  const feedback = (await getMetaValue<FeedbackEntry[]>(FEEDBACK_KEY)) ?? [];
  const feedbackMap = new Map(feedback.map((f) => [`${f.gameId}:${f.ply}`, f]));

  const rowsHtml = await Promise.all(
    sample.map(async (m, i) => {
      const game = await getGame(m.gameId);
      const key = `${m.gameId}:${m.ply}`;
      const existing = feedbackMap.get(key);
      return `
      <div class="review-card" data-key="${key}">
        <h3>#${i + 1} · ${m.mover === "white" ? `${m.moveNumber}.` : `${m.moveNumber}...`} ${escapeHtml(m.san)}
          <a href="#/game/${m.gameId}" class="link-small">Partie ansehen</a>
        </h3>
        <p class="stat-line">${escapeHtml(game?.white ?? "")} – ${escapeHtml(game?.black ?? "")} · du spielst ${m.mover === "white" ? "Weiß" : "Schwarz"}</p>
        <p><strong>Einordnung: ${ERROR_LABELS[m.errorType!]}</strong></p>
        <p class="stat-line">Bewertung vorher ${formatEval(m.evalBeforeCp, m.evalBeforeMate)} → nachher ${formatEval(m.evalAfterCp, m.evalAfterMate)} · Verlust Gewinnwahrscheinlichkeit: ${m.winProbLoss?.toFixed(0)} Prozentpunkte</p>
        <p class="pv">Besser war: ${escapeHtml(pvToSan(m.fenBefore, m.bestPv))}</p>
        <p class="pv">Antwort des Gegners auf den gespielten Zug: ${escapeHtml(pvToSan(m.fenAfter, m.punishPv))}</p>
        <div class="actions">
          <button class="btn-secondary fb-btn ${existing?.correct === true ? "fb-active" : ""}" data-correct="true">Passt</button>
          <button class="btn-secondary fb-btn ${existing?.correct === false ? "fb-active" : ""}" data-correct="false">Passt nicht</button>
        </div>
      </div>`;
    }),
  );

  container.innerHTML = `
    <h1>Fehler prüfen</h1>
    <p>Hier sind ${sample.length} eingeordnete Fehler aus deinen Partien, möglichst breit über die Fehlertypen verteilt. Prüfe, ob die Einordnung stimmt – das hilft, die Regeln zu verbessern, bevor es weitergeht.</p>
    <div id="review-list">${rowsHtml.join("")}</div>
  `;

  container.querySelectorAll<HTMLButtonElement>(".fb-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const card = btn.closest(".review-card") as HTMLElement;
      const key = card.dataset.key!;
      const [gameId, plyStr] = key.split(":");
      const correct = btn.dataset.correct === "true";
      const current = (await getMetaValue<FeedbackEntry[]>(FEEDBACK_KEY)) ?? [];
      const idx = current.findIndex((f) => f.gameId === gameId && f.ply === Number(plyStr));
      const entry: FeedbackEntry = { gameId, ply: Number(plyStr), correct };
      if (idx >= 0) current[idx] = entry;
      else current.push(entry);
      await setMetaValue(FEEDBACK_KEY, current);
      card.querySelectorAll(".fb-btn").forEach((b) => b.classList.remove("fb-active"));
      btn.classList.add("fb-active");
    });
  });
}
