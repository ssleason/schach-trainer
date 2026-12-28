import type { Lesson, Pillar } from "../types";

/**
 * Fest geschriebene Lektionen je Pfeiler (siehe PILLAR_EXPLANATIONS für "Das passiert
 * dir"). Jede Stellung und jeder Lösungszug hier ist bewusst handgebaut statt aus Partien
 * oder der Lichess-Datenbank genommen, weil es für Matt/Patt kaum passende Puzzles gibt –
 * geprüft in content/lessons.test.ts (Legalität + tatsächliches Matt/Patt per chess.js).
 */
export const LESSONS: Partial<Record<Pillar, Lesson>> = {
  matt_und_patt: {
    pillar: "matt_und_patt",
    title: "Matt und Patt",
    dieIdee:
      "Ein Matt beendet die Partie sofort, egal wie die Stellung sonst aussieht – deshalb lohnt es sich, vor jedem Zug kurz zu prüfen, ob eines möglich ist. Genauso wichtig: Wenn du klar vorne stehst, darfst du dem Gegner nie einen Zustand bescheren, in dem er keinen einzigen legalen Zug mehr hat, ohne dass sein König im Schach steht – das ist Patt, und aus deinem Sieg wird dadurch ein Remis.",
    steps: [
      {
        kind: "vorgemacht",
        intro:
          "Schau dir dieses Grundmuster an: Der gegnerische König steht am Rand, seine eigenen Bauern versperren ihm die Flucht. Ein Turm reicht, um sofort matt zu setzen.",
        position: {
          fen: "6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1",
          mover: "white",
          solutionUci: ["e1e8"],
        },
      },
      {
        kind: "gemeinsam",
        intro:
          "Gleiches Muster, andere Figur: Die Dame deckt die ganze Reihe ab, die eigenen Bauern blockieren den König. Finde den Mattzug – die Merkfrage hilft dir dabei.",
        position: {
          fen: "6k1/5ppp/8/8/8/8/8/3Q2K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d1d8"],
        },
      },
      {
        kind: "allein",
        intro:
          "Jetzt ohne Hilfe von Anfang an: Finde den Zug, der wirklich matt setzt. Hier lauert eine Falle – ein naheliegender Damenzug setzt den König nicht matt, sondern patt.",
        position: {
          fen: "7k/5K2/8/6Q1/8/8/8/8 w - - 0 1",
          mover: "white",
          solutionUci: ["g5g7"],
        },
      },
      {
        kind: "im_spiel",
        intro:
          "Du stehst klar gewonnen: König und Dame gegen den blanken König. Spiel es bis zum Matt zu Ende – und pass dabei genau auf, dass du den gegnerischen König nicht versehentlich patt setzt.",
        position: {
          fen: "6k1/8/8/8/3Q4/2K5/8/8 w - - 0 1",
          mover: "white",
          solutionUci: [],
        },
      },
    ],
    vorsatzFrage:
      "Was nimmst du dir für die nächste Partie vor, wenn du klar im Vorteil bist oder ein Matt möglich sein könnte?",
  },
};
