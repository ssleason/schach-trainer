import { route, startRouter } from "./router";
import { renderHome } from "./pages/home";
import { renderImport } from "./pages/import";
import { renderGames } from "./pages/games";
import { renderGameDetail } from "./pages/gameDetail";
import { renderGameReview } from "./pages/gameReview";
import { renderTrain } from "./pages/train";
import { renderLesson } from "./pages/lesson";
import { renderLearn } from "./pages/learn";
import { renderReview } from "./pages/review";
import { renderSettings } from "./pages/settings";
import { renderProgress } from "./pages/progress";
import { renderBlitz } from "./pages/blitz";
import { renderMaia } from "./pages/maia";

/** Die 4 Hauptbereiche: auf dem iPhone als Leiste unten, ab Tablet-Breite als Kopfzeile. */
const TABS: { path: string; label: string; icon: string }[] = [
  { path: "/train", label: "Heute", icon: "tab-icon-today" },
  { path: "/", label: "Bericht", icon: "tab-icon-report" },
  { path: "/learn", label: "Lernen", icon: "tab-icon-learn" },
  { path: "/games", label: "Partien", icon: "tab-icon-games" },
];

const TAB_ICON_HTML: Record<string, string> = {
  "tab-icon-today": `<span class="icon-triangle"></span>`,
  "tab-icon-report": `<span class="icon-bars"><span></span><span></span><span></span></span>`,
  "tab-icon-learn": `<span class="icon-book"><span></span></span>`,
  "tab-icon-games": `<span class="icon-pawn">&#9823;</span>`,
};

function updateActiveNav(): void {
  const hash = window.location.hash.slice(1) || "/";
  document.querySelectorAll<HTMLAnchorElement>(".tabbar a").forEach((a) => {
    a.classList.toggle("active", a.getAttribute("href") === `#${hash}`);
  });
}

export function mountApp(root: HTMLElement): void {
  root.innerHTML = `
    <header class="topbar">
      <span class="topbar-title">Schach-Trainer</span>
      <a href="#/settings" class="gear" aria-label="Einstellungen">&#9881;</a>
    </header>
    <nav class="tabbar">
      ${TABS.map(
        (t) =>
          `<a href="#${t.path}" class="tab"><span class="tab-icon">${TAB_ICON_HTML[t.icon]}</span><span class="tab-label">${t.label}</span></a>`,
      ).join("")}
    </nav>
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
  route("/learn", () => renderLearn(page));
  route("/review", () => renderReview(page));
  route("/progress", () => renderProgress(page));
  route("/blitz", () => renderBlitz(page));
  route("/maia", () => renderMaia(page));
  route("/settings", () => renderSettings(page));

  window.addEventListener("hashchange", updateActiveNav);
  startRouter();
  updateActiveNav();
}
