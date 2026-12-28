import { getThresholds, saveThresholds, getMetaValue } from "../../db";
import { DEFAULT_THRESHOLDS } from "../../types";
import type { BenchmarkData } from "../../types";
import { getBenchmark, saveBenchmark } from "../../stats/benchmark";
import { formatDate } from "../format";
import { getStoredTheme, setTheme, type ThemeChoice } from "../theme";

export async function renderSettings(container: HTMLElement): Promise<void> {
  const t = await getThresholds();
  const benchmark = await getBenchmark();
  const rating = await getMetaValue<number>("currentBlitzRating");
  const maiaAllowed = rating === undefined || rating >= 1200;
  const theme = getStoredTheme();
  const themeOption = (value: ThemeChoice, label: string): string =>
    `<label class="theme-option"><input type="radio" name="theme" value="${value}" ${theme === value ? "checked" : ""} /> ${label}</label>`;
  container.innerHTML = `
    <h1>Einstellungen</h1>
    <div class="card">
      <h2>Darstellung</h2>
      <div class="theme-picker">
        ${themeOption("system", "Automatisch")}
        ${themeOption("light", "Hell")}
        ${themeOption("dark", "Dunkel")}
      </div>
    </div>

    <div class="card">
      <h2>Weitere Seiten</h2>
      <ul class="settings-links">
        <li><a href="#/import">Import</a></li>
        <li><a href="#/review">Fehler prüfen</a></li>
        <li><a href="#/progress">Fortschritt</a></li>
        <li><a href="#/blitz">Blitz &amp; Eröffnungen</a></li>
        <li>${maiaAllowed ? `<a href="#/maia">2000er sehen</a>` : `<span class="missing">2000er sehen (ab 1200 Wertung)</span>`}</li>
      </ul>
    </div>

    <div class="card">
      <h2>Schwellenwerte</h2>
      <p>Wirken erst auf neu analysierte Züge (bereits ausgewertete Partien bleiben wie sie sind, außer du analysierst sie erneut).</p>
      <label>Fehler ab wie viel Prozentpunkten Verlust?
        <input id="mistakePp" type="number" min="1" max="50" value="${t.mistakePp}" /></label>
      <label>Grober Fehler ab wie viel Prozentpunkten?
        <input id="blunderPp" type="number" min="1" max="50" value="${t.blunderPp}" /></label>
      <label>Knoten Schnelldurchlauf
        <input id="fastNodes" type="number" min="10000" step="10000" value="${t.fastNodes}" /></label>
      <label>Knoten Vertiefung
        <input id="deepNodes" type="number" min="100000" step="100000" value="${t.deepNodes}" /></label>
      <label>Anzahl Varianten bei Vertiefung (MultiPV)
        <input id="deepMultiPv" type="number" min="1" max="5" value="${t.deepMultiPv}" /></label>
      <label>Eröffnung bis Zug
        <input id="openingMoveLimit" type="number" min="1" max="30" value="${t.openingMoveLimit}" /></label>
      <label>"Unter 30 Sekunden" – Schwelle (Sekunden)
        <input id="lowTimeSeconds" type="number" min="5" max="120" value="${t.lowTimeSeconds}" /></label>
      <div class="actions">
        <button id="save-btn" class="btn-primary">Speichern</button>
        <button id="reset-btn" class="btn-secondary">Zurücksetzen auf Standard</button>
      </div>
      <div id="save-out"></div>
    </div>

    <div class="card">
      <h2>Vergleichsdaten bis 2000</h2>
      <p>Einmaliges Skript auf dem Mac (<code>scripts/benchmark.mjs</code>) sammelt öffentliche Chess.com-Partien anderer Spieler je 200er-Stufe und analysiert sie mit denselben Einstellungen wie oben. Die erzeugte JSON-Datei hier importieren – es werden nur zusammengefasste Werte gespeichert, keine Namen oder Partien.</p>
      ${
        benchmark
          ? `<p class="stat-line">Geladen: ${formatDate(Math.floor(benchmark.generatedAt / 1000))}, Stufen: ${benchmark.bands.map((b) => `${b.ratingBand} (${b.samplePlayers} Spieler, ${b.sampleMoves} Züge)`).join(", ")}</p>`
          : `<p class="missing">Noch keine Vergleichsdaten geladen.</p>`
      }
      <input id="benchmark-file" type="file" accept="application/json" />
      <div id="benchmark-out"></div>
    </div>
  `;

  container.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
    input.addEventListener("change", () => setTheme(input.value as ThemeChoice));
  });

  container.querySelector("#save-btn")!.addEventListener("click", async () => {
    const val = (id: string) => Number((container.querySelector(`#${id}`) as HTMLInputElement).value);
    await saveThresholds({
      mistakePp: val("mistakePp"),
      blunderPp: val("blunderPp"),
      fastNodes: val("fastNodes"),
      deepNodes: val("deepNodes"),
      deepMultiPv: val("deepMultiPv"),
      openingMoveLimit: val("openingMoveLimit"),
      lowTimeSeconds: val("lowTimeSeconds"),
    });
    container.querySelector("#save-out")!.textContent = "Gespeichert.";
  });

  container.querySelector("#reset-btn")!.addEventListener("click", async () => {
    await saveThresholds(DEFAULT_THRESHOLDS);
    await renderSettings(container);
  });

  container.querySelector("#benchmark-file")!.addEventListener("change", async (e) => {
    const out = container.querySelector("#benchmark-out")!;
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as BenchmarkData;
      if (!data.bands || !Array.isArray(data.bands)) throw new Error("Datei sieht nicht wie Vergleichsdaten aus.");
      await saveBenchmark(data);
      out.textContent = "Vergleichsdaten importiert.";
      await renderSettings(container);
    } catch (err) {
      out.textContent = `Fehler: ${(err as Error).message}`;
    }
    input.value = "";
  });
}
