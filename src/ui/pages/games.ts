import { listGames, getMoves } from "../../db";
import { analyzeGame } from "../../analysis/pipeline";
import { formatDate, escapeHtml } from "../format";
import type { GameRecord } from "../../types";

const pauseFlags = new Set<string>();

async function analyzedCount(gameId: string): Promise<{ done: number; total: number }> {
  const moves = await getMoves(gameId);
  return { done: moves.filter((m) => m.analysisDepth !== null).length, total: moves.length };
}

function gameRowHtml(g: GameRecord, done: number, total: number): string {
  const opponent = g.myColor === "white" ? g.black : g.white;
  const resultLabel = g.result === "win" ? "Gewonnen" : g.result === "loss" ? "Verloren" : "Remis";
  const inc = g.incrementSeconds > 0 ? ` +${g.incrementSeconds}` : "";
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const status =
    total > 0 && done === total
      ? "fertig analysiert"
      : done > 0
        ? `pausiert bei ${pct}%`
        : "noch nicht analysiert";
  return `
    <div class="game-row" data-id="${escapeHtml(g.id)}">
      <div class="game-info">
        <strong>vs. ${escapeHtml(opponent)}</strong>
        <span>${formatDate(g.endTime)} · ${g.baseSeconds / 60} Min${inc} · ${resultLabel} · als ${g.myColor === "white" ? "Weiß" : "Schwarz"}</span>
      </div>
      <div class="game-progress">
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
        <span class="progress-label">${status}</span>
      </div>
      <div class="game-actions">
        ${
          done === total && total > 0
            ? `<a href="#/game/${g.id}" class="btn-secondary">Ansehen</a>`
            : `<button class="btn-primary analyze-btn" data-id="${g.id}">${done > 0 ? "Fortsetzen" : "Analysieren"}</button>
               <button class="btn-secondary pause-btn" data-id="${g.id}" hidden>Pause</button>`
        }
      </div>
    </div>`;
}

export async function renderGames(container: HTMLElement): Promise<void> {
  container.innerHTML = `<h1>Partien</h1><div id="game-list">Lade...</div>
    <div class="actions"><button id="analyze-all" class="btn-primary">Alle unanalysierten Partien analysieren</button></div>`;

  const games = await listGames();
  const list = container.querySelector("#game-list")!;

  async function renderList(): Promise<void> {
    const rows = await Promise.all(
      games.map(async (g) => {
        const { done, total } = await analyzedCount(g.id);
        return gameRowHtml(g, done, total);
      }),
    );
    list.innerHTML = rows.join("") || "<p>Keine Partien gefunden.</p>";
    attachHandlers();
  }

  function updateRowProgress(gameId: string, pct: number, stageLabel: string): void {
    const row = list.querySelector(`.game-row[data-id="${gameId}"]`);
    if (!row) return;
    const fill = row.querySelector<HTMLElement>(".progress-fill");
    const label = row.querySelector<HTMLElement>(".progress-label");
    if (fill) fill.style.width = `${pct}%`;
    if (label) label.textContent = stageLabel;
  }

  function attachHandlers(): void {
    list.querySelectorAll<HTMLButtonElement>(".analyze-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id!;
        pauseFlags.delete(id);
        btn.textContent = "Analysiere...";
        btn.disabled = true;
        const pauseBtn = btn.parentElement!.querySelector<HTMLButtonElement>(".pause-btn")!;
        pauseBtn.hidden = false;
        pauseBtn.onclick = () => pauseFlags.add(id);
        await analyzeGame(
          id,
          (p) => {
            const pct = p.totalPlies > 0 ? Math.round((p.analyzedPlies / p.totalPlies) * 100) : 0;
            const stageLabel =
              p.stage === "fast" ? `Schnelldurchlauf ${pct}%` : p.stage === "deep" ? `Vertiefung ${pct}%` : "fertig analysiert";
            updateRowProgress(id, pct, stageLabel);
          },
          () => pauseFlags.has(id),
        );
        await renderList();
      });
    });
  }

  container.querySelector("#analyze-all")!.addEventListener("click", async (e) => {
    const trigger = e.currentTarget as HTMLButtonElement;
    trigger.disabled = true;
    for (const g of games) {
      const { done, total } = await analyzedCount(g.id);
      if (done === total && total > 0) continue;
      await analyzeGame(g.id, (p) => {
        const pct = p.totalPlies > 0 ? Math.round((p.analyzedPlies / p.totalPlies) * 100) : 0;
        const stageLabel = p.stage === "fast" ? `Schnelldurchlauf ${pct}%` : p.stage === "deep" ? `Vertiefung ${pct}%` : "fertig analysiert";
        updateRowProgress(g.id, pct, stageLabel);
      });
    }
    trigger.disabled = false;
    await renderList();
  });

  await renderList();
}
