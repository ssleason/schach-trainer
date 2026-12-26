# Lizenzen der verwendeten Komponenten

Dieses Projekt (Schach-Trainer) steht als Ganzes unter der **GNU Affero General
Public License v3.0 (AGPL-3.0-or-later)**, siehe [LICENSE](./LICENSE). Das ist
nötig, weil zwei enthaltene Komponenten selbst unter Copyleft-Lizenzen stehen
(Stockfish: GPL-3.0, Maia-3: AGPL-3.0) und beim gemeinsamen Ausliefern als eine
Web-App die jeweils passenden Bedingungen gelten. Diese Datei listet alle
Komponenten mit ihrer tatsächlichen Lizenz, Quelle und ob/wie sie verändert
wurden.

## Direkt mit der App ausgelieferte Komponenten

| Komponente | Version | Lizenz | Quelle | Verändert? |
|---|---|---|---|---|
| Stockfish (lite, single-threaded WASM-Build) | 19.0.2 | GPL-3.0 | [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js) (Build), [official-stockfish/Stockfish](https://github.com/official-stockfish/Stockfish) (Engine-Quellcode) | Nein, unverändert über npm-Paket `stockfish` bezogen |
| Maia-3 (Modellgewichte `maia3-5m.onnx`, Original-Trainingscode) | 5M | AGPL-3.0 | [CSSLab/maia3](https://github.com/CSSLab/maia3) | Gewichte unverändert |
| Maia-3-ONNX-Portierung (`encoding.mjs`, `worker.mjs`) | – | AGPL-3.0 | [GuilhemAI/maia3-web](https://github.com/GuilhemAI/maia3-web), Release v1 | Ja: Kommentare ins Deutsche übersetzt, sonst Logik unverändert (siehe Dateikopf) |
| onnxruntime-web (`ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`/`.wasm`) | 1.31.1 | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) | Nein, unverändert (bezogen über die maia3-web-Veröffentlichung) |
| chess.js | 1.4.0 | BSD-2-Clause | [jhlywa/chess.js](https://github.com/jhlywa/chess.js) | Nein, unverändert über npm |
| idb | 8.0.4 | ISC | [jakearchibald/idb](https://github.com/jakearchibald/idb) | Nein, unverändert über npm |
| Workbox (vom Build generierter Service Worker, `dist/workbox-*.js`) | – | MIT | [GoogleChrome/workbox](https://github.com/GoogleChrome/workbox) | Nein, automatisch generiert über `vite-plugin-pwa` |
| Schachfiguren-Satz "cburnett" (`public/pieces/*.svg`) | – | GPLv2+ | [lichess-org/lila](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett), Autor Colin M.L. Burnett | Nein, unverändert |

Die vollständigen Lizenztexte von Stockfish, Maia-3/onnxruntime-web und dem
Schachfiguren-Satz liegen zusätzlich direkt neben den jeweiligen Dateien:
`public/engine/STOCKFISH-GPL-LICENSE.txt`,
`public/maia/MAIA3-WEB-AGPL-LICENSE.txt`,
`public/maia/ONNXRUNTIME-MIT-LICENSE.txt`,
`public/pieces/CBURNETT-GPL2-LICENSE.txt`.

## Nur zum Bauen/Testen verwendet (nicht in der ausgelieferten App enthalten)

| Paket | Lizenz |
|---|---|
| vite, vite-plugin-pwa | MIT |
| typescript | Apache-2.0 |
| playwright, @playwright/test | Apache-2.0 |
| vitest, @vitest/ui, happy-dom | MIT |
| fake-indexeddb | Apache-2.0 |

## Zur Laufzeit genutzte externe Dienste (kein mitgelieferter Code)

- **Chess.com Public API** (`api.chess.com`) – öffentliche, unauthentifizierte
  API zum Partien-Import und für die Vergleichsdaten-Sammlung.
- **Lichess Puzzle API** (`lichess.org/api/puzzle/next`) – die zugrunde
  liegende Lichess-Puzzle-Datenbank steht unter CC0.

## Eigener Code

Alles unter `src/` sowie `scripts/` ist eigener Code dieses Projekts und steht
wie das Gesamtprojekt unter AGPL-3.0-or-later (siehe [LICENSE](./LICENSE)).
