// Maia-3-Kodierung: Stellung -> Modell-Eingabe, Modell-Ausgabe -> Zugwahrscheinlichkeiten.
//
// Portiert (Logik unverändert, nur übersetzt/umformatiert) aus:
//  - CSSLab/maia3 (maia3/dataset.py, maia3/utils.py), AGPL-3.0
//  - GuilhemAI/maia3-web (encoding.mjs, ONNX-Portierung fürs Web), AGPL-3.0
// Diese Datei bleibt deshalb AGPL-3.0 (siehe MAIA3-WEB-AGPL-LICENSE.txt daneben).
//
// Das Modell sieht das Brett immer aus Sicht der Seite am Zug: wenn Schwarz zieht,
// wird die Stellung gespiegelt (Reihen umgedreht, Farben getauscht), und die
// Züge aus der Ausgabe werden danach zurückgespiegelt.

/** Wie viele Stellungen das Modell sieht: die aktuelle + bis zu 7 vorherige. */
export const HISTORY = 8;
const PLANES = 12;
/** Breite eines Feld-Tokens: 8 Zeitschritte x 12 Ebenen. */
export const TOKEN_DIM = HISTORY * PLANES;
/** Größe der Ausgabe: 64x64 Von-Nach-Felder + 8x8x4 Umwandlungen. */
export const MOVE_VOCAB = 64 * 64 + 256;

const PIECE_PLANE = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };
const PROMO_INDEX = { q: 0, r: 1, b: 2, n: 3 };

/** Feld "e4" -> Index 0-63 (a1 = 0, h1 = 7, a8 = 56). */
function squareIndex(square) {
  return (square.charCodeAt(1) - 49) * 8 + (square.charCodeAt(0) - 97);
}

export function isBlackToMove(fen) {
  return fen.split(" ")[1] === "b";
}

/** Schreibt die 12 Ebenen einer Stellung (0-5: Seite am Zug, 6-11: Gegner). */
function writeBoardPlanes(fen, out, offset) {
  const flip = isBlackToMove(fen);
  const rows = fen.split(" ")[0].split("/"); // Reihe 8 zuerst
  for (let r = 0; r < 8; r++) {
    const rank = 7 - r;
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") {
        file += Number(ch);
        continue;
      }
      const white = ch === ch.toUpperCase();
      const mine = white !== flip;
      const sq = (flip ? 7 - rank : rank) * 8 + file;
      out[sq * TOKEN_DIM + offset + PIECE_PLANE[ch.toLowerCase()] + (mine ? 0 : 6)] = 1;
      file++;
    }
  }
}

/**
 * Modell-Eingabe für eine Folge von Stellungen (FEN, älteste zuerst, letzte = die zu
 * bewertende). Nur die letzten 8 zählen; gibt es weniger, wird die älteste vorne
 * wiederholt (wie im Original).
 */
export function tokens(fens) {
  if (!fens.length) throw new Error("keine Stellung übergeben");
  const last = fens.slice(-HISTORY);
  const pad = HISTORY - last.length;
  const out = new Float32Array(64 * TOKEN_DIM);
  for (let k = 0; k < HISTORY; k++) writeBoardPlanes(last[Math.max(0, k - pad)], out, k * PLANES);
  return out;
}

/** Index eines UCI-Zugs (Rochade als e1g1 notiert) in der Ausgabe, je nach Seite am Zug. */
export function moveIndex(uci, blackToMove) {
  let from = squareIndex(uci.slice(0, 2));
  let to = squareIndex(uci.slice(2, 4));
  if (blackToMove) {
    from ^= 56; // Reihe spiegeln, Spalte behalten
    to ^= 56;
  }
  const promo = uci[4];
  if (promo) return 4096 + (from & 7) * 32 + (to & 7) * 4 + PROMO_INDEX[promo];
  return from * 64 + to;
}

/** Wahrscheinlichkeit je legalem Zug (Softmax nur über `legalUcis`, gleiche Reihenfolge). */
export function moveProbs(logits, fen, legalUcis) {
  const black = isBlackToMove(fen);
  const idx = legalUcis.map((u) => moveIndex(u, black));
  let max = -Infinity;
  for (const i of idx) max = Math.max(max, logits[i]);
  const weights = idx.map((i) => Math.exp(logits[i] - max));
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / sum);
}

/** Werteausgabe [Verlust, Remis, Sieg] der Seite am Zug -> [Sieg, Remis, Verlust]. */
export function wdl(logits) {
  const max = Math.max(logits[0], logits[1], logits[2]);
  const e = [0, 1, 2].map((i) => Math.exp(logits[i] - max));
  const sum = e[0] + e[1] + e[2];
  return [e[2] / sum, e[1] / sum, e[0] / sum];
}
