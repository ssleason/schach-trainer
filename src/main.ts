import "./style.css";
import { mountApp } from "./ui/app";
import { requestPersistence } from "./db";
import { applyTheme } from "./ui/theme";

applyTheme();
mountApp(document.getElementById("app")!);
void requestPersistence();

if ("serviceWorker" in navigator) {
  // vite-plugin-pwa registriert den Service Worker automatisch über die virtuelle
  // Datei unten (nur im Build relevant, im Dev-Modus ohne Effekt).
  import("virtual:pwa-register").then(({ registerSW }) => {
    registerSW({ immediate: true });
  }).catch(() => {
    // Im Dev-Server ohne PWA-Plugin-Build nicht verfügbar – kein Problem.
  });
}
