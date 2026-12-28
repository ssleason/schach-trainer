import type { Pillar } from "../types";

export interface PillarExplanation {
  wasPassiert: string;
  warumPunkte: string;
  denkregel: string;
}

/**
 * Fest geschriebene, allgemeine Erklärungen je Grundpfeiler (die "Idee" + Merkregel,
 * siehe Spezifikation Abschnitt 2). Das sind bewusst feste Texte – anders als bei den
 * Trainingsaufgaben (moveExplain.ts), wo jede Erklärung live aus der jeweiligen Stellung
 * berechnet wird. Hier geht es um das allgemeine Prinzip hinter dem Pfeiler, nicht um
 * eine konkrete Stellung.
 */
export const PILLAR_EXPLANATIONS: Record<Pillar, PillarExplanation> = {
  sicher_ziehen: {
    wasPassiert:
      "Nach deinem eigenen Zug stand eine Figur von dir ungeschützt im Schlagbereich des Gegners – oft, weil der Zug selbst sie dorthin gestellt oder ihren letzten Verteidiger weggenommen hat.",
    warumPunkte:
      "Der Gegner gewinnt die Figur ohne jede Gegenleistung. Das ist im Blitz auf niedrigem Niveau der häufigste und teuerste Fehler überhaupt.",
    denkregel: "Bevor du loslässt: Steht meine Figur jetzt im Blickfeld einer gegnerischen Figur? Wird sie noch verteidigt?",
  },
  drohung_sehen: {
    wasPassiert:
      "Der Gegner hat mit seinem letzten Zug etwas angegriffen – du hast etwas anderes gespielt, ohne das zu bemerken.",
    warumPunkte: "Jede unbeantwortete Drohung kostet dich im nächsten Zug mindestens eine Figur.",
    denkregel: "Nach jedem Gegnerzug zuerst fragen: Was hat sich verändert? Was will dieser Zug?",
  },
  geschenke_nehmen: {
    wasPassiert: "Beim Gegner stand etwas ungedeckt oder unzureichend verteidigt – du hast es nicht genommen.",
    warumPunkte: "Jedes nicht geschlagene Geschenk ist eine liegen gelassene Figur, die du geschenkt bekommen hättest.",
    denkregel: "Vor jedem eigenen Zug kurz prüfen: Steht bei ihm gerade etwas frei herum?",
  },
  matt_und_patt: {
    wasPassiert:
      "Entweder hast du ein erzwingbares Matt übersehen, ein Matt gegen dich zugelassen, oder die Partie endete remis durch Patt, weil der Gegner keinen legalen Zug mehr hatte.",
    warumPunkte:
      "Ein übersehenes Matt verschenkt den sichersten Sieg, den es gibt. Ein Patt bei Materialvorsprung verwandelt einen eigentlich gewonnenen Punkt in einen halben.",
    denkregel: "Vor jedem Zug: Schach? Welche Fluchtfelder bleiben ihm? Hat er nach meinem Zug wirklich noch einen Zug?",
  },
  vorsprung_heimbringen: {
    wasPassiert:
      "Du standst zwischenzeitlich klar auf Sieg (hohe Gewinnwahrscheinlichkeit), hast diesen Vorsprung aber im Lauf der Partie wieder verspielt.",
    warumPunkte: "Ein verspielter Vorsprung ist der teuerste Verlust: du hattest den Punkt schon fast sicher.",
    denkregel: "Wenn du klar vorne stehst: vereinfachen, nichts riskieren, den Gegner nicht mehr ins Spiel zurücklassen.",
  },
  uhr: {
    wasPassiert:
      "Du hast die Partie durch Zeitüberschreitung verloren, oft bei einfachen Zügen zu lange gedacht, oder bei kritischen Zügen zu schnell reagiert.",
    warumPunkte: "Eine Zeitniederlage bei Materialvorsprung verschenkt einen eigentlich gewonnenen Punkt komplett.",
    denkregel: "Einfache Züge schnell spielen, die paar wirklich kritischen Momente bekommen die restliche Zeit.",
  },
  guter_start: {
    wasPassiert:
      "In der Eröffnung hast du Zentrum, Entwicklung oder Königssicherheit (Rochade) vernachlässigt – das rächt sich meist erst später in der Partie.",
    warumPunkte: "Eine schlechte Eröffnung bringt dich schon vor dem eigentlichen Kampf in eine schwierigere Stellung.",
    denkregel: "Erste Züge: Bauer ins Zentrum, Leichtfiguren entwickeln, früh rochieren, Dame nicht zu früh rausholen.",
  },
  zwingende_zuege: {
    wasPassiert:
      "Du hast eine erzwingende Zugfolge übersehen – Schach, Schlagzug oder Drohung, auf die der Gegner kaum anders antworten konnte (Gabel, Fesselung, Spieß, Abzug).",
    warumPunkte: "Solche Zugfolgen gewinnen Material oder die Partie fast ohne Gegenwehr – wer sie verpasst, lässt das liegen.",
    denkregel: "Bei jedem Zug kurz fragen: Habe ich ein Schach, einen Schlagzug oder eine starke Drohung zur Verfügung?",
  },
};
