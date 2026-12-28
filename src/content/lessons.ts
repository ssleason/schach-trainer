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

  sicher_ziehen: {
    pillar: "sicher_ziehen",
    title: "Sicher ziehen",
    dieIdee:
      "Bevor du eine Figur loslässt, lohnt sich ein kurzer Check: Greift danach etwas Gegnerisches diese Figur an – und wird sie noch verteidigt? Besonders tückisch ist es, wenn dein eigener Zug selbst den letzten Verteidiger einer anderen Figur wegnimmt. Und manchmal lohnt es sich, statt nur zu verteidigen, die angreifende Figur einfach selbst zu schlagen.",
    steps: [
      {
        kind: "vorgemacht",
        intro:
          "Der weiße Springer wird von zwei schwarzen Figuren angegriffen, aber nur von einem Bauern verteidigt – eigentlich hängt er. Schau dir an, wie man das löst, ohne auch nur einen Zug zu verlieren.",
        position: {
          fen: "6k1/1b6/5n2/3N4/4P3/8/8/6K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d5f6"],
        },
      },
      {
        kind: "gemeinsam",
        intro:
          "Gleiche Idee, andere Stellung: Dein Springer wird doppelt angegriffen und nur einmal verteidigt. Einer der beiden Angreifer steht dabei selbst völlig ungeschützt. Findest du den Zug?",
        position: {
          fen: "k7/2b2n2/8/4N3/3P4/8/8/6K1 w - - 0 1",
          mover: "white",
          solutionUci: ["e5f7"],
        },
      },
      {
        kind: "allein",
        intro:
          "Jetzt ohne Hilfe. Ein Bauernzug sieht hier verlockend aus – er greift scheinbar etwas an. Doch er nimmt deinem Springer die einzige Deckung weg, und der Gegner antwortet nicht wie erhofft.",
        position: {
          fen: "2r3k1/8/5n2/3N4/4P3/8/8/6K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d5e7"],
        },
      },
      {
        kind: "im_spiel",
        intro:
          "Eine ganz normale Eröffnungsstellung – nach 1.e4 e5 2.Sf3 Sc6. Spiel einfach weiter wie in einer echten Partie und achte bei jedem eigenen Zug kurz darauf, ob du etwas einstellst.",
        position: {
          fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
          mover: "white",
          solutionUci: [],
        },
      },
    ],
    vorsatzFrage: "Was nimmst du dir vor, bevor du beim nächsten Mal eine Figur ziehst?",
  },

  vorsprung_heimbringen: {
    pillar: "vorsprung_heimbringen",
    title: "Vorsprung heimbringen",
    dieIdee:
      "Wenn du klar vorne stehst, musst du nicht mehr riskieren oder kompliziert spielen – du darfst vereinfachen. Jeder Tausch, den du dir leisten kannst, bringt dich dem Sieg näher und nimmt dem Gegner Chancen auf Verwicklungen. Greif lieber zu, bevor du nach etwas Schönerem suchst.",
    steps: [
      {
        kind: "vorgemacht",
        intro:
          "Du bist bereits einen ganzen Turm im Vorteil. Statt um das Brett herumzuspielen, tauschst du einfach die Damen – danach ist der Rest reine Technik.",
        position: {
          fen: "3q2k1/8/8/8/3Q4/8/8/R5K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d4d8"],
        },
      },
      {
        kind: "gemeinsam",
        intro:
          "Du hast zwei Türme gegen einen. Vereinfache genauso wie eben: Tausche den überflüssigen zweiten Turm gegen den letzten gegnerischen weg.",
        position: {
          fen: "3r2k1/8/8/8/3R4/8/8/R5K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d4d8"],
        },
      },
      {
        kind: "allein",
        intro:
          "Du stehst klar vorne. Ein freier Bauer wirkt wie ein leichtes Zwischenziel – aber die Figur, die ihn verteidigt, schlägt sofort zurück und dein Vorsprung schmilzt dahin. Finde stattdessen den Zug, der sofort vereinfacht.",
        position: {
          fen: "3r2k1/p7/8/1n6/3R4/8/8/R5K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d4d8"],
        },
      },
      {
        kind: "im_spiel",
        intro:
          "König und Turm gegen den blanken König. Setz matt, so schnell du kannst – das ist die Technik, die am Ende jeder gewonnenen Partie steht.",
        position: {
          fen: "8/8/8/4k3/8/8/2K5/7R w - - 0 1",
          mover: "white",
          solutionUci: [],
        },
      },
    ],
    vorsatzFrage: "Was nimmst du dir vor, wenn du das nächste Mal klar in Führung liegst?",
  },

  drohung_sehen: {
    pillar: "drohung_sehen",
    title: "Drohung sehen",
    dieIdee:
      "Nach jedem Zug des Gegners hat sich etwas verändert – meist genau das, was er mit seinem Zug wollte. Frag dich deshalb nach jedem Gegnerzug kurz: Was greift er jetzt an, was er vorher nicht angegriffen hat? Aber Achtung: Nicht jeder Zug ist eine echte Drohung – manchmal sieht es nur so aus.",
    steps: [
      {
        kind: "vorgemacht",
        intro:
          "Der Gegner hat gerade seinen Läufer nach b4 gezogen und greift deinen ungedeckten Springer an. Schau dir die einfachste Lösung an: den Springer auf ein sicheres Feld bringen.",
        position: {
          fen: "6k1/8/8/8/1b6/2N5/8/6K1 w - - 0 1",
          mover: "white",
          solutionUci: ["c3e2"],
        },
      },
      {
        kind: "gemeinsam",
        intro:
          "Der gegnerische Springer greift jetzt deinen Turm an. Erkennst du die Drohung und bringst den Turm in Sicherheit?",
        position: {
          fen: "6k1/8/8/8/8/4n3/8/3R2K1 w - - 0 1",
          mover: "white",
          solutionUci: ["d1d7"],
        },
      },
      {
        kind: "allein",
        intro:
          "Auf den ersten Blick greift der gegnerische Läufer deinen Springer über die lange Diagonale an – aber steht da nicht noch ein eigener Bauer genau dazwischen? Schau genau hin, bevor du reagierst, und finde den wirklich besten Zug.",
        position: {
          fen: "6k1/6b1/8/4P3/n7/2N5/8/6K1 w - - 0 1",
          mover: "white",
          solutionUci: ["c3a4"],
        },
      },
      {
        kind: "im_spiel",
        intro:
          "Eine scharfe Eröffnungsstellung (Italienisch). Spiel weiter und prüfe nach jedem gegnerischen Zug bewusst: Was will er gerade?",
        position: {
          fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4",
          mover: "black",
          solutionUci: [],
        },
      },
    ],
    vorsatzFrage: "Was fragst du dich ab jetzt nach jedem einzelnen Zug deines Gegners?",
  },
};
