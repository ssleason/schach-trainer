// Ordnet jeden der 10 feinen ErrorTypes GENAU EINEM der 8 Grundpfeiler zu (oder keinem,
// dann zählt die Partie für die Pfeiler-Auswertung als "Sonstiges" – lieber ehrlich
// unklar als ein Pfeiler, der nicht wirklich passt).
import type { ErrorType, Pillar } from "../types";

export const PILLAR_FOR_ERROR_TYPE: Record<ErrorType, Pillar | null> = {
  eigene_figur_eingestellt: "sicher_ziehen",
  drohung_uebersehen: "drohung_sehen",
  haengende_figur_nicht_geschlagen: "geschenke_nehmen",
  matt_verpasst: "matt_und_patt",
  matt_zugelassen: "matt_und_patt",
  kurze_taktik_verpasst: "zwingende_zuege",
  tiefere_taktik_verpasst: "zwingende_zuege",
  eroeffnungsproblem: "guter_start",
  schlechter_abtausch: null,
  endspielfehler: null,
  positionell_unklar: null,
};

export function pillarForErrorType(type: ErrorType): Pillar | null {
  return PILLAR_FOR_ERROR_TYPE[type];
}
