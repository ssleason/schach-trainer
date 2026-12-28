import { route, startRouter } from "./router";
import { getMetaValue } from "../db";
import { renderHome } from "./pages/home";
import { renderImport } from "./pages/import";
import { renderGames } from "./pages/games";
import { renderGameDetail } from "./pages/gameDetail";
import { renderGameReview } from "./pages/gameReview";
import { renderTrain } from "./pages/train";
import { renderLesson } from "./pages/lesson";
import { renderReview } from "./pages/review";
import { renderSettings } from "./pages/settings";
import { renderProgress } from "./pages/progress";
import { renderBlitz } from "./pages/blitz";
import { renderMaia } from "./pages/maia";

const NAV_ITEMS: { path: string; label: string }[] = [
  { path: "/", label: "Start" },
  { path: "/import", label: "Import" },
  { path: "/games", label: "Partien" },
  { path: "/train", label: "Training" },
  { path: "/review", label: "Fehler prüfen" },
  { path: "/progress", label: "Fortschritt" },
  { path: "/blitz", label: "Blitz" },
  { path: "/maia", label: "2000er sehen" },
  { path: "/settings", label: "Einstellungen" },
];

function updateActiveNav(): void {
  const hash = window.location.hash.slice(1) || "/";
  document.querySelectorAll<HTMLAnchorElement>(".nav a").forEach((a) => {
    a.classList.toggle("active", a.getAttribute("href") === `#${hash}`);
  });
}

export function mountApp(root: HTMLElement): void {
  root.innerHTML = `
    <header class="nav">
      ${NAV_ITEMS.map((n) => `<a href="#${n.path}">${n.label}</a>`).join("")}
    </header>
    <main id="page"></main>
  `;
  const page = root.querySelector<HTMLElement>("#page")!;

  route("/", () => renderHome(page));
  route("/import", () => renderImport(page));
  route("/games", () => renderGames(page));
  route("/game/:id", (p) => renderGameDetail(page, p.id));
  route("/game-review/:id", (p) => renderGameReview(page, p.id));
  route("/train", () => renderTrain(page));
  route("/lesson/:pillar", (p) => renderLesson(page, p.pillar));
  route("/review", () => renderReview(page));
  route("/progress", () => renderProgress(page));
  route("/blitz", () => renderBlitz(page));
  route("/maia", () => renderMaia(page));
  route("/settings", () => renderSettings(page));

  window.addEventListener("hashchange", updateActiveNav);
  startRouter();
  updateActiveNav();
  void applyRatingGates(root);
}

/** "2000er sehen" ist erst ab 1200 Wertung sinnvoll - bei unbekannter Wertung lieber zeigen
 *  als fälschlich verstecken. */
async function applyRatingGates(root: HTMLElement): Promise<void> {
  const rating = await getMetaValue<number>("currentBlitzRating");
  if (rating !== undefined && rating < 1200) {
    root.querySelector<HTMLAnchorElement>('.nav a[href="#/maia"]')?.remove();
  }
}
