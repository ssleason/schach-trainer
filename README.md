# Schach-Trainer

Eine statische Web-App, die eigene Chess.com-Blitzpartien automatisch
analysiert und zeigt, welche wiederkehrenden Fehlermuster als Nächstes zu
üben sind – mit dem Ziel, 2000 Elo im Blitz zu erreichen. Kein Backend, keine
laufenden Kosten, keine KI-Aufrufe zur Laufzeit (Maia-3 läuft lokal im
Browser). Gedacht für Safari auf iPhone, iPad und Mac, als Home-Bildschirm-App
installierbar.

## Was die App macht

- **Import**: Partien über die öffentliche Chess.com-API oder per PGN-Upload.
- **Analyse**: Stockfish (lite, single-threaded WASM, im Web Worker) wertet
  jeden Zug aus und ordnet Fehler einem von zehn festen Fehlertypen zu (z.B.
  "Eigene Figur eingestellt", "Drohung übersehen", "Kurze Taktik verpasst").
- **Startseite**: zeigt genau einen Hauptfokus und ein Vorsprung-Thema,
  priorisiert nach Häufigkeit, Kosten, Lernbarkeit und Abstand zur nächsten
  200-Punkte-Stufe.
- **Training**: Partie-Rückblick ohne Engine, Fehler-Aufgaben aus eigenen
  Stellungen, Drohungs-Check, Vorteil-verwerten-Übungen gegen die Engine,
  Übertragungsaufgaben aus der freien Lichess-Puzzle-Datenbank – mit Spaced
  Repetition und Tagesplan.
- **Vergleichsdaten**: ein einmaliges Mac-Skript (`scripts/benchmark.mjs`)
  sammelt anonymisierte Vergleichswerte von Spielern auf dem Weg zu 2000.
- **"Was 2000er sehen"**: optionales Maia-3-Modell (menschliches Zugverhalten,
  nicht Engine-Stärke) findet Züge, die stärkere Spieler oft, man selbst aber
  selten spielen würde.

Alles läuft vollständig im Browser; Daten bleiben in IndexedDB auf dem Gerät.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver
npm run build      # Produktions-Build nach dist/
npm run preview    # Produktions-Build lokal ansehen
npm test           # Unit-Tests (Vitest)
npm run test:e2e   # Browser-Tests in WebKit (Playwright)
```

## Lizenz

Das Projekt steht als Ganzes unter der **GNU Affero General Public License
v3.0** (siehe [LICENSE](./LICENSE)), weil enthaltene Komponenten selbst unter
Copyleft-Lizenzen stehen (Stockfish: GPL-3.0, Maia-3: AGPL-3.0). Eine
vollständige Übersicht aller verwendeten Komponenten mit Lizenz und Quelle
steht in [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).

## Veröffentlichung auf GitHub Pages

Eine GitHub-Actions-Automatik (`.github/workflows/deploy.yml`) ist schon da:
Sie baut die App, lässt die Tests laufen und veröffentlicht bei jedem Push auf
`main` automatisch. Einmalig einrichten:

1. **Repository auf GitHub anlegen**: auf [github.com/new](https://github.com/new)
   ein neues, leeres Repository erstellen (kein README/`.gitignore`/Lizenz
   ankreuzen – ist hier schon alles vorhanden). Öffentlich wählen, falls du
   kein zahlendes GitHub-Konto hast – GitHub Pages ist für öffentliche
   Repositories kostenlos, bei privaten nur mit GitHub Pro/Team.
2. **Lokal mit GitHub verbinden und hochladen** (im Projektordner):
   ```bash
   git add -A
   git commit -m "Erster Commit"
   git remote add origin https://github.com/<dein-benutzername>/<repo-name>.git
   git push -u origin main
   ```
3. **Pages aktivieren**: im GitHub-Repository zu *Settings → Pages* gehen und
   unter "Build and deployment" → "Source" **GitHub Actions** auswählen
   (nicht "Deploy from a branch").
4. **Warten und prüfen**: im Tab *Actions* läuft der Workflow los (dauert ein
   bis zwei Minuten). Ist er grün, erscheint unter *Settings → Pages* oben die
   Adresse, meist `https://<dein-benutzername>.github.io/<repo-name>/`.
5. Jeder weitere `git push` auf `main` aktualisiert die veröffentlichte
   Version automatisch.

> Für das Vergleichs-Skript (`scripts/benchmark.mjs`) und eigene
> Maia-Berechnungen brauchst du GitHub Pages nicht – die laufen lokal auf
> deinem Mac. Nur die fertige App selbst muss irgendwo gehostet werden, damit
> Safari sie öffnen und als Home-Bildschirm-App installieren kann.

## Zum Home-Bildschirm hinzufügen

**iPhone/iPad (Safari):**
1. Die veröffentlichte Adresse in Safari öffnen (nicht Chrome oder einen
   In-App-Browser – nur Safari kann Web-Apps installieren).
2. Auf das Teilen-Symbol tippen (Quadrat mit Pfeil nach oben).
3. "Zum Home-Bildschirm" wählen, Namen bestätigen, "Hinzufügen" tippen.
4. Die App erscheint als eigenes Icon und startet ohne Safari-Adressleiste.

**Mac (Safari, Sonoma oder neuer):**
1. Adresse in Safari öffnen.
2. Ablage-Menü → "Zum Dock hinzufügen" (oder Teilen-Symbol → "Zum Dock
   hinzufügen").
3. Die App startet danach als eigenes Fenster aus dem Dock.

**Wichtig zum Offline-Betrieb:** Safari kann Daten und Caches von Web-Apps
löschen, die längere Zeit nicht geöffnet wurden. Die App fragt deshalb nach
dauerhaftem Speicher (`navigator.storage.persist()`) und erinnert unter
*Import* an ein Backup – lade regelmäßig (z.B. einmal im Monat) ein Backup
herunter, besonders vor längeren Pausen.
