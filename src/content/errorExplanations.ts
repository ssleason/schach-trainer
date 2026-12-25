import type { ErrorType } from "../types";

export interface ErrorExplanation {
  wasPassiert: string;
  warumPunkte: string;
  denkregel: string;
}

export const ERROR_EXPLANATIONS: Record<ErrorType, ErrorExplanation> = {
  eigene_figur_eingestellt: {
    wasPassiert:
      "Eine eigene Figur stand nach deinem Zug ungeschützt im Schlagbereich des Gegners – oder du hast ihr durch deinen Zug den letzten Verteidiger genommen.",
    warumPunkte:
      "Der Gegner gewinnt die Figur ohne Gegenleistung. Im Blitz ist das der häufigste und teuerste Fehler bei Einsteigern.",
    denkregel:
      "Bevor du ziehst: Steht meine Figur danach im Blickfeld einer gegnerischen Figur? Wird sie noch verteidigt?",
  },
  drohung_uebersehen: {
    wasPassiert:
      "Der Gegner hatte mit seinem letzten Zug bereits etwas angegriffen – du hast etwas anderes gespielt, statt darauf zu reagieren.",
    warumPunkte:
      "Unbeantwortete Drohungen werden fast immer ausgeführt. Du verlierst Material oder Stellung, weil du nicht reagiert hast.",
    denkregel:
      "Nach jedem Gegnerzug kurz fragen: Was macht dieser Zug neu möglich? Was greift er an?",
  },
  haengende_figur_nicht_geschlagen: {
    wasPassiert:
      "Der Gegner hatte eine ungeschützte Figur angeboten – du hast sie nicht geschlagen.",
    warumPunkte:
      "Freies Material liegen zu lassen kostet genauso viel wie es herzuschenken – nur merkt man es seltener.",
    denkregel:
      "Vor jedem Zug kurz prüfen: Kann ich gerade kostenlos eine gegnerische Figur schlagen?",
  },
  kurze_taktik_verpasst: {
    wasPassiert:
      "Mit ein bis zwei eigenen Zügen war eine Gabel, Fesselung, ein Spieß oder Abzug möglich, der klar Material oder Vorteil gebracht hätte.",
    warumPunkte:
      "Kurze Taktiken sind die 'leichten Punkte' im Blitz – wer sie regelmäßig sieht, gewinnt spürbar mehr Partien.",
    denkregel:
      "Schau nach Schachgeboten, Schlagzügen und Drohungen (CCT: Checks, Captures, Threats) – in dieser Reihenfolge.",
  },
  tiefere_taktik_verpasst: {
    wasPassiert:
      "Der Gewinn war erst nach drei oder mehr eigenen Zügen zu erkennen – eine längere erzwungene Folge.",
    warumPunkte:
      "Solche Gewinne sind seltener zu sehen, zählen aber genauso. Mit Übung erkennt man die ersten ein bis zwei Zwischenschritte.",
    denkregel:
      "Bei Schlagzügen/Schachgeboten immer die erzwungene Antwort weiterdenken, nicht nach dem ersten Gewinn aufhören zu rechnen.",
  },
  matt_verpasst: {
    wasPassiert: "Ein erzwungenes Matt war vorhanden – du hast stattdessen einen anderen Zug gespielt.",
    warumPunkte: "Ein verpasstes Matt verschenkt die Partie direkt, obwohl sie schon gewonnen war.",
    denkregel: "Steht der gegnerische König eng? Dann zuerst alle Schachgebote durchrechnen.",
  },
  matt_zugelassen: {
    wasPassiert: "Dein Zug hat dem Gegner ein erzwungenes Matt ermöglicht, das vorher nicht da war.",
    warumPunkte: "Das beendet die Partie sofort – unabhängig davon, wie gut die Stellung vorher war.",
    denkregel: "Vor dem Zug: Kann der Gegner nach meinem Zug ein Schach geben, das ich nicht parieren kann?",
  },
  schlechter_abtausch: {
    wasPassiert:
      "Du hast einen materiell fairen Abtausch gemacht, der aber die Stellung klar verschlechtert hat (z. B. schlechtere Figur, Struktur, König).",
    warumPunkte:
      "Nicht jeder faire Tausch ist gut – manchmal verschenkt man damit Vorteile, die schwer zurückzuholen sind.",
    denkregel: "Vor einem Abtausch fragen: Wer profitiert von der Stellung danach – ich oder der Gegner?",
  },
  eroeffnungsproblem: {
    wasPassiert: "In den ersten Zügen ist ein Nachteil entstanden, der nicht zu einem klaren Taktik-Muster passt.",
    warumPunkte: "Ein schlechter Start erschwert die ganze Partie, auch wenn der Fehler selbst klein wirkt.",
    denkregel: "In der Eröffnung zuerst Figuren entwickeln, früh rochieren, das Zentrum nicht vernachlässigen.",
  },
  endspielfehler: {
    wasPassiert: "Bei wenig Material auf dem Brett ist ein Fehler passiert, der nicht zu einem klaren Taktik-Muster passt.",
    warumPunkte: "Im Endspiel entscheidet oft Genauigkeit – ein ungenauer Zug kann einen gesicherten Gewinn kosten.",
    denkregel: "Im Endspiel König aktiv einsetzen und zuerst auf Freibauern und Königsnähe achten.",
  },
  positionell_unklar: {
    wasPassiert: "Es gab einen spürbaren Bewertungsverlust, der sich keinem der anderen Muster eindeutig zuordnen lässt.",
    warumPunkte: "Nicht jeder Fehler hat eine einfache Erklärung – ehrlich 'unklar' ist besser als eine falsche Erklärung.",
    denkregel: "Schau dir diese Stellung in Ruhe an und überlege, was sich strukturell verschlechtert hat.",
  },
};
