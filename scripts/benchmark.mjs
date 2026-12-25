#!/usr/bin/env node
// Einmaliges Vergleichs-Skript für den Mac (siehe README-ABSCHNITT "Vergleichsdaten").
//
// Sammelt öffentliche Chess.com-Blitzpartien verschiedener Spieler in 200er-Rating-Stufen
// (vom eigenen Niveau bis 2000), analysiert sie mit DERSELBEN Engine/Regeln wie die App
// (gleicher Code, importiert aus src/), und schreibt NUR zusammengefasste Werte (keine
// Spielernamen, keine Partien) in eine JSON-Datei, die man in der App unter
// Einstellungen -> Vergleichsdaten importieren kann.
//
// Voraussetzung: `npm run dev` läuft parallel in einem anderen Terminal (liefert den
// Modul-Code unter http://localhost:5183), weil das Skript exakt dieselbe Analyse-Pipeline
// im Browser (WebKit via Playwright) ausführt wie die App selbst.
//
// Aufruf: node scripts/benchmark.mjs --username=dein_chesscom_name [optionen]
//
// Wichtig: Chess.com bietet keine Suche "Spieler mit Wertung X". Das Skript findet
// Spieler daher per Schneeball-Prinzip über die Gegner deiner eigenen (und dann deren)
// Partien. Dadurch bleiben hohe Stufen (z.B. 1800-2000) möglicherweise dünn besetzt oder
// leer, wenn dein Partienetz nicht bis dahin reicht -- die App zeigt das dann ehrlich als
// "fehlt" an, statt Zahlen zu erfinden. Mit --extra-seed=name (mehrfach nutzbar) können
// gezielt zusätzliche Start-Spieler für hohe Stufen angegeben werden, falls bekannt.

import { webkit } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { extraSeeds: [] };
  for (const a of argv) {
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (!m) continue;
    const [, key, val] = m;
    if (key === "extra-seed") out.extraSeeds.push(val);
    else out[key] = val;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.username) {
  console.error("Bitte --username=<dein_chesscom_name> angeben.");
  process.exit(1);
}

const PORT = Number(args.port || 5183);
const BASE_URL = `http://localhost:${PORT}`;
const OUT_FILE = path.resolve(args.out || path.join(__dirname, "..", "benchmark-result.json"));
const MAX_PLAYERS_PER_BAND = Number(args.maxPlayersPerBand || 3);
const MAX_GAMES_PER_PLAYER = Number(args.maxGamesPerPlayer || 2);
const MAX_VISITED = Number(args.maxVisited || 400);
const BAND_STEP = 200;
const BAND_MAX = 2000;

async function main() {
  console.log(`Verbinde mit ${BASE_URL} (muss von "npm run dev" laufen)...`);
  const browser = await webkit.launch();
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("[Seite]", e.message));

  await page.goto(BASE_URL);
  await page.waitForSelector(".nav", { timeout: 15000 }).catch(() => {
    throw new Error(`Konnte ${BASE_URL} nicht laden. Läuft "npm run dev"?`);
  });

  console.log(`Ermittle aktuelle Wertung von ${args.username}...`);
  const myRating = await page.evaluate(async (username) => {
    const { getCurrentBlitzRating } = await import("/src/chesscom.ts");
    return getCurrentBlitzRating(username);
  }, args.username);
  if (myRating === null) {
    throw new Error(`Keine Blitz-Wertung für "${args.username}" gefunden.`);
  }
  console.log(`Aktuelle Wertung: ${myRating}`);

  const firstBand = Math.ceil((myRating + 1) / BAND_STEP) * BAND_STEP;
  const bands = [];
  for (let b = firstBand; b <= BAND_MAX; b += BAND_STEP) bands.push(b);
  if (bands.length === 0) bands.push(BAND_MAX);
  console.log(`Ziel-Stufen: ${bands.join(", ")}`);

  const seeds = [args.username, ...args.extraSeeds];

  console.log("Starte Schneeball-Suche + Analyse (das kann je nach Stufen-Abdeckung lange dauern)...");
  const result = await page.evaluate(
    async ({ seeds, bands, maxPlayersPerBand, maxGamesPerPlayer, maxVisited }) => {
      const { fetchFilteredBlitzGames, getCurrentBlitzRating } = await import("/src/chesscom.ts");
      const { analyzeMovesStandalone } = await import("/src/analysis/pipeline.ts");
      const { getThresholds } = await import("/src/db.ts");
      const thresholds = await getThresholds();

      function bandFor(rating) {
        let best = bands[0];
        let bestDist = Infinity;
        for (const b of bands) {
          const d = Math.abs(rating - b);
          if (d < bestDist) {
            bestDist = d;
            best = b;
          }
        }
        return best;
      }

      const bandCounts = Object.fromEntries(bands.map((b) => [b, 0]));
      const bandStats = Object.fromEntries(
        bands.map((b) => [b, { players: 0, games: 0, moves: 0, perType: {} }]),
      );
      const visited = new Set();
      // Warteschlange als {username, elo}, damit wir gezielt zu höher bewerteten
      // Gegnern vorgehen können (Elo steht schon in den PGN-Kopfzeilen, kostet also
      // keinen zusätzlichen API-Aufruf) statt rein in der Breite zu suchen.
      const queue = seeds.map((s) => ({ username: s, elo: 0 }));
      let analyzed = 0;

      function enqueue(username, elo) {
        if (!username) return;
        const lower = username.toLowerCase().trim();
        if (!lower || visited.has(lower)) return;
        queue.push({ username: lower, elo: elo ?? 0 });
      }

      /** Nimmt den Eintrag mit der höchsten bekannten Elo aus der Warteschlange (Best-First). */
      function popBest() {
        let bestIdx = 0;
        for (let i = 1; i < queue.length; i++) {
          if (queue[i].elo > queue[bestIdx].elo) bestIdx = i;
        }
        return queue.splice(bestIdx, 1)[0];
      }

      const log = [];

      while (queue.length > 0 && visited.size < maxVisited) {
        if (bands.every((b) => bandCounts[b] >= maxPlayersPerBand)) break;
        const username = popBest().username;
        if (!username || visited.has(username)) continue;
        visited.add(username);

        let rating;
        try {
          rating = await getCurrentBlitzRating(username);
        } catch {
          continue;
        }
        if (rating === null) continue;
        const band = bandFor(rating);

        let filtered = [];
        try {
          const r = await fetchFilteredBlitzGames(username, {
            limit: maxGamesPerPlayer,
            allowedBaseSeconds: [180, 300],
          });
          filtered = r.games;
        } catch {
          filtered = [];
        }
        if (filtered.length === 0) continue;

        // Gegner für die weitere Suche vormerken (unabhängig davon, ob diese Stufe schon voll ist).
        // Elo des Gegners steht schon im PGN-Header (WhiteElo/BlackElo) -> kein Extra-Aufruf nötig,
        // und wir können gezielt zu höher bewerteten Gegnern vorgehen (Best-First statt reiner Breite).
        for (const g of filtered) {
          const iAmWhite = g.white.toLowerCase() === username;
          const opp = iAmWhite ? g.black : g.white;
          const oppElo = Number((iAmWhite ? g.parsed.headers.BlackElo : g.parsed.headers.WhiteElo) ?? 0) || 0;
          enqueue(opp, oppElo);
        }

        if (bandCounts[band] >= maxPlayersPerBand) continue; // Stufe schon voll -> nur fürs Crawlen genutzt

        let contributedAnyGame = false;
        for (const g of filtered.slice(0, maxGamesPerPlayer)) {
          const myColor = g.white.toLowerCase() === username ? "white" : "black";
          const moves = g.parsed.moves.map((m) => ({ ...m, gameId: "benchmark" }));
          await analyzeMovesStandalone(moves, thresholds);
          analyzed++;
          let gameHadMoves = false;
          for (const m of moves) {
            if (m.mover !== myColor || m.analysisDepth === null) continue;
            gameHadMoves = true;
            const stat = bandStats[band];
            stat.moves++;
            if (m.errorType) {
              const bucket = stat.perType[m.errorType] ?? { count: 0, lossSum: 0 };
              bucket.count++;
              bucket.lossSum += m.winProbLoss ?? 0;
              stat.perType[m.errorType] = bucket;
            }
          }
          if (gameHadMoves) {
            bandStats[band].games++;
            contributedAnyGame = true;
          }
        }
        if (contributedAnyGame) {
          bandCounts[band]++;
          log.push(`Stufe ${band}: Spieler ${visited.size} hinzugefügt (${bandCounts[band]}/${maxPlayersPerBand})`);
        }
      }

      return { bandCounts, bandStats, totalVisited: visited.size, analyzedGames: analyzed, log };
    },
    { seeds, bands, maxPlayersPerBand: MAX_PLAYERS_PER_BAND, maxGamesPerPlayer: MAX_GAMES_PER_PLAYER, maxVisited: MAX_VISITED },
  );

  for (const line of result.log) console.log(" ", line);
  console.log(`Fertig: ${result.totalVisited} Spieler geprüft, ${result.analyzedGames} Partien analysiert.`);
  console.log("Stufen-Abdeckung:", result.bandCounts);

  const output = {
    version: 1,
    generatedAt: Date.now(),
    myUsername: args.username,
    myRatingAtGeneration: myRating,
    bands: bands.map((b) => ({
      ratingBand: b,
      samplePlayers: result.bandCounts[b],
      sampleGames: result.bandStats[b].games,
      sampleMoves: result.bandStats[b].moves,
      perType: Object.fromEntries(
        Object.entries(result.bandStats[b].perType).map(([type, v]) => [
          type,
          {
            count: v.count,
            per100Moves: result.bandStats[b].moves > 0 ? (v.count / result.bandStats[b].moves) * 100 : 0,
            avgWinProbLoss: v.count > 0 ? v.lossSum / v.count : 0,
          },
        ]),
      ),
    })),
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(output, null, 2));
  console.log(`Geschrieben: ${OUT_FILE}`);
  console.log('Import in der App: Einstellungen -> "Vergleichsdaten importieren" -> diese Datei auswählen.');

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
