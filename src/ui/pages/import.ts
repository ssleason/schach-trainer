import { importRecentBlitzGames, getCurrentBlitzRating } from "../../chesscom";
import { getMetaValue, setMetaValue, saveGame, saveMoves, gameExists, exportBackup, importBackup, listGames, getMoves } from "../../db";
import { splitPgnGames, parseSingleGame, toGameRecord } from "../../pgn";
import { requestPersistence } from "../../db";
import { analyzeGame } from "../../analysis/pipeline";
import { escapeHtml } from "../format";

const USERNAME_KEY = "chesscomUsername";
const DEFAULT_USERNAME = "charts1freestlye";

let allAnalyzePaused = false;

export async function renderImport(container: HTMLElement): Promise<void> {
  const username = (await getMetaValue<string>(USERNAME_KEY)) ?? DEFAULT_USERNAME;
  await setMetaValue(USERNAME_KEY, username);

  container.innerHTML = `
    <h1>Import</h1>

    <div class="card card-focus">
      <h2>Alles auf einmal</h2>
      <label>Benutzername
        <input id="username" type="text" value="${escapeHtml(username)}" />
      </label>
      <p class="stat-line">Holt deine aktuelle Wertung, lädt neue Partien und wertet danach automatisch alle noch
      unanalysierten Partien aus (neueste zuerst). Lässt sich jederzeit pausieren und später fortsetzen.</p>
      <div class="actions">
        <button id="all-in-one-btn" class="btn-primary">Neue Partien holen und auswerten</button>
        <button id="all-in-one-pause" class="btn-secondary" hidden>Pause</button>
      </div>
      <div id="all-in-one-out"></div>
    </div>

    <div class="card">
      <h2>Chess.com (einzeln)</h2>
      <div class="actions">
        <button id="fetch-rating" class="btn-secondary">Nur aktuelle Wertung holen</button>
        <button id="import-btn" class="btn-secondary">Nur letzte 100 gewertete Blitzpartien importieren</button>
      </div>
      <div id="rating-out"></div>
      <div id="import-out"></div>
    </div>

    <div class="card">
      <h2>PGN hochladen</h2>
      <p>Eine oder mehrere Partien als PGN-Datei (z. B. Export von Chess.com oder Lichess).</p>
      <input id="pgn-file" type="file" accept=".pgn,text/plain" />
      <div id="pgn-out"></div>
    </div>

    <div class="card">
      <h2>Datensicherung</h2>
      <p>Safari kann Daten selten genutzter Seiten löschen. Lade regelmäßig eine Sicherung herunter.</p>
      <div class="actions">
        <button id="export-btn" class="btn-secondary">Als JSON exportieren</button>
        <button id="persist-btn" class="btn-secondary">Dauerhaften Speicher anfragen</button>
      </div>
      <label>Backup wiederherstellen
        <input id="import-backup-file" type="file" accept="application/json" />
      </label>
      <div id="backup-out"></div>
    </div>
  `;

  const usernameInput = container.querySelector<HTMLInputElement>("#username")!;
  usernameInput.addEventListener("change", () => setMetaValue(USERNAME_KEY, usernameInput.value.trim()));

  container.querySelector("#all-in-one-btn")!.addEventListener("click", async (e) => {
    const trigger = e.currentTarget as HTMLButtonElement;
    const out = container.querySelector("#all-in-one-out")!;
    const pauseBtn = container.querySelector<HTMLButtonElement>("#all-in-one-pause")!;
    allAnalyzePaused = false;
    trigger.disabled = true;
    pauseBtn.hidden = false;
    pauseBtn.onclick = () => {
      allAnalyzePaused = true;
      pauseBtn.disabled = true;
    };

    const uname = usernameInput.value.trim();
    out.textContent = "Hole aktuelle Wertung...";
    try {
      const rating = await getCurrentBlitzRating(uname);
      if (rating !== null) await setMetaValue("currentBlitzRating", rating);
    } catch {
      // Wertung ist nur eine Zusatzinfo – ein Fehler hier soll den Import nicht blockieren.
    }

    out.textContent = "Importiere neue Partien...";
    let imported = 0;
    try {
      const result = await importRecentBlitzGames(uname, {
        limit: 100,
        allowedBaseSeconds: [180, 300],
        onProgress: (p) => {
          out.textContent = `${p.monthsChecked} Monat(e) geprüft, ${p.gamesFound} passende Partien gefunden...`;
        },
      });
      imported = result.imported.length;
    } catch (err) {
      out.textContent = `Fehler beim Import: ${(err as Error).message}`;
      trigger.disabled = false;
      pauseBtn.hidden = true;
      return;
    }

    out.textContent = `${imported} neue Partie(n) importiert. Werte jetzt aus...`;
    const games = await listGames(); // neueste zuerst
    let doneCount = 0;
    for (const g of games) {
      if (allAnalyzePaused) {
        out.textContent = `Pausiert bei Partie ${doneCount + 1} von ${games.length}.`;
        break;
      }
      const existing = await getMoves(g.id);
      if (existing.length > 0 && existing.every((m) => m.analysisDepth !== null)) {
        doneCount++;
        continue;
      }
      await analyzeGame(
        g.id,
        (p) => {
          const pct = p.totalPlies > 0 ? Math.round((p.analyzedPlies / p.totalPlies) * 100) : 0;
          out.textContent = `Partie ${doneCount + 1} von ${games.length}: ${p.stage === "fast" ? `Schnelldurchlauf ${pct}%` : p.stage === "deep" ? `Vertiefung ${pct}%` : "fertig"}`;
        },
        () => allAnalyzePaused,
      );
      doneCount++;
    }
    if (!allAnalyzePaused) {
      out.innerHTML = `<p>${imported} neue Partie(n) importiert, ${doneCount} von ${games.length} Partien ausgewertet.</p><p><a href="#/">Zum Spielbericht →</a></p>`;
    }
    trigger.disabled = false;
    pauseBtn.hidden = true;
    pauseBtn.disabled = false;
  });

  container.querySelector("#fetch-rating")!.addEventListener("click", async () => {
    const out = container.querySelector("#rating-out")!;
    out.textContent = "Lade...";
    try {
      const rating = await getCurrentBlitzRating(usernameInput.value.trim());
      if (rating === null) {
        out.textContent = "Keine Blitz-Wertung gefunden (noch keine gewertete Blitzpartie gespielt?).";
      } else {
        await setMetaValue("currentBlitzRating", rating);
        out.textContent = `Aktuelle Blitz-Wertung: ${rating}`;
      }
    } catch (err) {
      out.textContent = `Fehler: ${(err as Error).message}`;
    }
  });

  container.querySelector("#import-btn")!.addEventListener("click", async () => {
    const out = container.querySelector("#import-out")!;
    out.textContent = "Starte Import...";
    try {
      const result = await importRecentBlitzGames(usernameInput.value.trim(), {
        limit: 100,
        allowedBaseSeconds: [180, 300],
        onProgress: (p) => {
          out.textContent = `${p.monthsChecked} Monat(e) geprüft, ${p.gamesFound} passende Partien gefunden...`;
        },
      });
      out.innerHTML = `
        <p><strong>${result.imported.length}</strong> neue Partien importiert.</p>
        <p>${result.skippedDuplicate} bereits vorhanden (übersprungen), ${result.skippedFilter} passten nicht zum Filter (z. B. Variante, nicht gewertet, andere Bedenkzeit).</p>
        <p><a href="#/games">Zu den Partien →</a></p>
      `;
    } catch (err) {
      out.textContent = `Fehler: ${(err as Error).message}`;
    }
  });

  container.querySelector("#pgn-file")!.addEventListener("change", async (e) => {
    const out = container.querySelector("#pgn-out")!;
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    const blocks = splitPgnGames(text);
    if (blocks.length === 0) {
      out.textContent = "Keine gültige PGN-Partie gefunden.";
      return;
    }
    let imported = 0;
    let duplicates = 0;
    let invalid = 0;
    for (const block of blocks) {
      const parsed = parseSingleGame(block);
      if (!parsed) {
        invalid++;
        continue;
      }
      const record = toGameRecord(parsed, block, usernameInput.value.trim() || null, "pgn");
      if (await gameExists(record.id)) {
        duplicates++;
        continue;
      }
      await saveGame(record);
      await saveMoves(parsed.moves.map((m) => ({ ...m, gameId: record.id })));
      imported++;
    }
    out.innerHTML = `<p>${imported} importiert, ${duplicates} Duplikate übersprungen, ${invalid} ungültig.</p><p><a href="#/games">Zu den Partien →</a></p>`;
    input.value = "";
  });

  container.querySelector("#export-btn")!.addEventListener("click", async () => {
    const backup = await exportBackup();
    const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `schach-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  container.querySelector("#persist-btn")!.addEventListener("click", async () => {
    const out = container.querySelector("#backup-out")!;
    const ok = await requestPersistence();
    out.textContent = ok
      ? "Dauerhafter Speicher ist aktiv."
      : "Safari hat die Anfrage nicht bestätigt – Backups bleiben trotzdem wichtig.";
  });

  container.querySelector("#import-backup-file")!.addEventListener("change", async (e) => {
    const out = container.querySelector("#backup-out")!;
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      await importBackup(data);
      out.textContent = `Backup wiederhergestellt: ${data.games?.length ?? 0} Partien, ${data.moves?.length ?? 0} Züge.`;
    } catch (err) {
      out.textContent = `Fehler beim Wiederherstellen: ${(err as Error).message}`;
    }
    input.value = "";
  });
}
