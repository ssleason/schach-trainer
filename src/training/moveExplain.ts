import { Chess, type Square } from "chess.js";
import type { StockfishEngine, MultiPvLine } from "../engine/client";
import { winPercentForSide } from "../analysis/winprob";

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NOMINATIVE: Record<string, string> = { p: "Bauer", n: "Springer", b: "Läufer", r: "Turm", q: "Dame", k: "König" };
const NOMINATIVE_MIT_ARTIKEL: Record<string, string> = {
  p: "der Bauer",
  n: "der Springer",
  b: "der Läufer",
  r: "der Turm",
  q: "die Dame",
  k: "der König",
};
const ACCUSATIVE: Record<string, string> = {
  p: "den Bauern",
  n: "den Springer",
  b: "den Läufer",
  r: "den Turm",
  q: "die Dame",
  k: "den König",
};

/** Schlagzüge, die die Figur auf `square` ausführen könnte, unabhängig davon, wer laut FEN am Zug ist. */
function attacksFromSquare(fen: string, square: Square, color: "w" | "b") {
  const parts = fen.split(" ");
  parts[1] = color;
  try {
    return new Chess(parts.join(" "))
      .moves({ square, verbose: true })
      .filter((m) => m.flags.includes("c") || m.flags.includes("e"));
  } catch {
    return [];
  }
}

/** Prüft, ob `square` von `defenderColor` zurückerobert werden könnte (unabhängig davon, was gerade dort steht). */
function isDefended(fen: string, square: Square, defenderColor: "w" | "b"): boolean {
  try {
    const setup = new Chess(fen);
    const attackerColor = defenderColor === "w" ? "b" : "w";
    setup.remove(square);
    // Platzhalter-Figur: chess.js erlaubt Schlagzüge nur auf Felder mit einer gegnerischen
    // Figur, welcher Figurentyp dort steht, ist für die Deckungsfrage irrelevant.
    setup.put({ type: "n", color: attackerColor }, square);
    const parts = setup.fen().split(" ");
    parts[1] = defenderColor;
    const probe = new Chess(parts.join(" "));
    return probe.moves({ verbose: true }).some((m) => m.to === square && m.flags.includes("c"));
  } catch {
    return false;
  }
}

type Board = ReturnType<Chess["board"]>;

function squareToRC(square: Square): [number, number] {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  return [8 - rank, file];
}

function rcToSquare(r: number, c: number): Square {
  return `${String.fromCharCode(97 + c)}${8 - r}` as Square;
}

const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function slidingDirections(type: string): number[][] {
  if (type === "b") return DIAGONAL;
  if (type === "r") return ORTHOGONAL;
  if (type === "q") return [...DIAGONAL, ...ORTHOGONAL];
  return [];
}

interface PinOrSkewer {
  type: "pin" | "skewer";
  frontType: string;
  behindType: string;
}

/** Sucht von einer gerade gezogenen Linienfigur aus nach Fesselung oder Spieß. */
function detectPinOrSkewer(board: Board, attackerSquare: Square, attackerColor: "w" | "b"): PinOrSkewer | null {
  const [r, c] = squareToRC(attackerSquare);
  const piece = board[r][c];
  if (!piece) return null;
  for (const [dr, dc] of slidingDirections(piece.type)) {
    let rr = r + dr;
    let cc = c + dc;
    const hits: { type: string; color: string }[] = [];
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && hits.length < 2) {
      const occupant = board[rr][cc];
      if (occupant) hits.push(occupant);
      rr += dr;
      cc += dc;
    }
    if (hits.length < 2) continue;
    const [front, behind] = hits;
    if (front.color === attackerColor || behind.color === attackerColor) continue;
    if (front.type === "k") {
      return { type: "skewer", frontType: front.type, behindType: behind.type };
    }
    if (behind.type === "k") {
      return { type: "pin", frontType: front.type, behindType: behind.type };
    }
    const frontVal = VALUES[front.type] ?? 0;
    const behindVal = VALUES[behind.type] ?? 0;
    if (behindVal > frontVal) return { type: "pin", frontType: front.type, behindType: behind.type };
    if (frontVal > behindVal) return { type: "skewer", frontType: front.type, behindType: behind.type };
    // gleichwertig -> nicht eindeutig genug, um es zu benennen
  }
  return null;
}

interface Discovered {
  byType: string;
  targetType: string;
  isCheck: boolean;
}

/** Sucht, ob eine ANDERE eigene Linienfigur durch das verlassene Feld jetzt freie Sicht auf ein Ziel hat. */
function detectDiscovered(board: Board, from: Square, to: Square, moverColor: "w" | "b"): Discovered | null {
  const [fr, fc] = squareToRC(from);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== moverColor) continue;
      if (rcToSquare(r, c) === to) continue; // das ist die gerade gezogene Figur selbst
      for (const [dr, dc] of slidingDirections(piece.type)) {
        let rr = r + dr;
        let cc = c + dc;
        let passedFrom = false;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          if (rr === fr && cc === fc) passedFrom = true;
          const occupant = board[rr][cc];
          if (occupant) {
            if (passedFrom && occupant.color !== moverColor && (occupant.type === "k" || (VALUES[occupant.type] ?? 0) >= 3)) {
              return { byType: piece.type, targetType: occupant.type, isCheck: occupant.type === "k" };
            }
            break;
          }
          rr += dr;
          cc += dc;
        }
      }
    }
  }
  return null;
}

type MotifKey = "fork" | "pin" | "skewer" | "discoveredCheck" | "discoveredAttack" | "hangingCapture";

interface Motif {
  key: MotifKey;
  satz: string; // konkrete Benennung für diesen Zug, z.B. "Gabel auf König und Turm"
}

const GRUNDREGEL: Record<MotifKey, string> = {
  fork:
    "Grundregel: Greift eine Figur zwei wertvolle Ziele gleichzeitig an, kann der Gegner meist nur eines davon retten – solche Doppelangriffe sind der häufigste Weg, im Blitz Material zu gewinnen.",
  pin:
    "Grundregel: Eine gefesselte Figur kann sich kaum wehren, ohne eine wertvollere Figur dahinter preiszugeben – greife sie ruhig weiter an, oft fällt sie am Ende ganz.",
  skewer:
    "Grundregel: Wird die wertvollere Figur direkt angegriffen, muss sie meist ausweichen – was dahinter steht, fällt dann oft kampflos.",
  discoveredCheck:
    "Grundregel: Ein Abzugsschach ist besonders stark, weil die ziehende Figur gleichzeitig eine zweite Drohung aufbaut, während der Gegner nur auf das Schach reagieren darf.",
  discoveredAttack:
    "Grundregel: Beim Abzug zieht eine Figur weg und gibt einer anderen eigenen Figur freie Bahn – zwei Drohungen auf einmal sind schwer zu parieren.",
  hangingCapture:
    "Grundregel: Eine ungedeckte Figur ist eine tickende Zeitbombe – wer nicht sofort zuschlägt, lässt dem Gegner Zeit, sie in Sicherheit zu bringen.",
};

const WAS_WENN_NICHT: Record<MotifKey, string> = {
  fork: "Lässt du die Gabel aus, kann der Gegner eine der beiden bedrohten Figuren noch retten – dann bleibt höchstens ein kleiner statt eines großen Vorteils.",
  pin: "Ohne den Druck auf die gefesselte Figur kann der Gegner sie später noch befreien oder zusätzlich verteidigen.",
  skewer: "Wartest du, kann der Gegner die wertvollere Figur in Sicherheit bringen, ohne die dahinterstehende zu verlieren.",
  discoveredCheck: "Ohne den Abzug verpufft die doppelte Drohung, und der Gegner kann sich in Ruhe gegen nur eine Gefahr verteidigen.",
  discoveredAttack: "Ohne den Abzug bleibt es bei einer einzigen, leicht zu parierenden Drohung.",
  hangingCapture: "Schlägst du nicht sofort zu, zieht der Gegner die Figur im nächsten Zug oft einfach in Sicherheit – die Chance ist dann weg.",
};

const MOTIF_PRIORITY: MotifKey[] = ["discoveredCheck", "fork", "skewer", "pin", "discoveredAttack", "hangingCapture"];

interface MoveFacts {
  san: string;
  fenAfter: string;
  pieceName: string;
  captured: string | null;
  isCheck: boolean;
  isMate: boolean;
  isStalemate: boolean;
  motifs: Motif[];
}

/** Ermittelt die rohen Fakten zu einem Zug (Schlagzug, Motive, Schach, Matt) – ohne Text zu bauen. */
function moveFacts(fenBefore: string, uci: string): MoveFacts | null {
  const chess = new Chess(fenBefore);
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  const movingPiece = chess.get(from);
  const capturedBeforeMove = chess.get(to);
  const wasHanging =
    !!capturedBeforeMove && movingPiece
      ? !isDefended(fenBefore, to, capturedBeforeMove.color)
      : false;
  let move;
  try {
    move = chess.move({ from, to, promotion });
  } catch {
    return null;
  }
  if (!move || !movingPiece) return null;

  const fenAfter = chess.fen();
  const boardAfter = chess.board();
  const inCheck = chess.inCheck();
  const motifs: Motif[] = [];

  // Gabel: greift die gezogene Figur jetzt zwei oder mehr wertvolle Ziele an (König zählt
  // über das bereits bekannte Schach mit)? Das Zugrecht muss dafür künstlich auf die
  // ziehende Seite zurückgedreht werden, weil nach dem Zug der Gegner am Zug ist.
  const forkTargets = attacksFromSquare(fenAfter, to, movingPiece.color).filter(
    (m) => (VALUES[m.captured ?? "p"] ?? 0) >= 3,
  );
  const isFork = forkTargets.length >= 2 || (forkTargets.length >= 1 && inCheck);
  if (isFork) {
    const names = [...new Set(forkTargets.map((m) => ACCUSATIVE[m.captured!]))];
    if (inCheck) names.unshift("den König");
    motifs.push({ key: "fork", satz: `greift gleichzeitig ${[...new Set(names)].join(" und ")} an (Gabel)` });
  }

  const pinOrSkewer = detectPinOrSkewer(boardAfter, to, movingPiece.color);
  if (pinOrSkewer) {
    if (pinOrSkewer.type === "pin") {
      motifs.push({
        key: "pin",
        satz: `fesselt ${ACCUSATIVE[pinOrSkewer.frontType] ?? "eine Figur"} an ${
          pinOrSkewer.behindType === "k" ? "den König" : ACCUSATIVE[pinOrSkewer.behindType]
        } (Fesselung)`,
      });
    } else {
      motifs.push({
        key: "skewer",
        satz: `greift ${
          pinOrSkewer.frontType === "k" ? "den König" : ACCUSATIVE[pinOrSkewer.frontType]
        } an, dahinter steht ${NOMINATIVE_MIT_ARTIKEL[pinOrSkewer.behindType] ?? "eine Figur"} (Spieß)`,
      });
    }
  }

  const discovered = detectDiscovered(boardAfter, from, to, movingPiece.color);
  if (discovered) {
    if (discovered.isCheck) {
      motifs.push({ key: "discoveredCheck", satz: `legt mit dem ${NOMINATIVE[discovered.byType]} ein Abzugsschach frei` });
    } else {
      motifs.push({
        key: "discoveredAttack",
        satz: `legt mit dem ${NOMINATIVE[discovered.byType]} einen Abzug auf ${ACCUSATIVE[discovered.targetType] ?? "eine Figur"} frei`,
      });
    }
  }

  if (move.captured && wasHanging) {
    motifs.push({ key: "hangingCapture", satz: `schlägt ${ACCUSATIVE[move.captured]} – die Figur war ungedeckt` });
  }

  motifs.sort((a, b) => MOTIF_PRIORITY.indexOf(a.key) - MOTIF_PRIORITY.indexOf(b.key));

  return {
    san: move.san,
    fenAfter,
    pieceName: NOMINATIVE[movingPiece.type],
    captured: move.captured ?? null,
    isCheck: inCheck,
    isMate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    motifs,
  };
}

interface SentenceOptions {
  /** Grundregeln anzeigen, die zu `skip` noch nicht genannt wurden (wird dabei ergänzt). */
  grundregelnFor?: Set<MotifKey>;
  /** Zusätzlich einen "was wäre, wenn nicht"-Satz zum wichtigsten Motiv anhängen. */
  mitEinsatz?: boolean;
}

function factsToSentence(f: MoveFacts, opts: SentenceOptions = {}): string {
  const effects: string[] = [];
  const motifKeysInSentence = new Set(f.motifs.map((m) => m.key));
  for (const m of f.motifs) effects.push(m.satz);
  // Reiner Schlagzug ohne erkanntes Motiv: trotzdem benennen, sonst keine Angabe über
  // einen simplen Materialgewinn.
  if (f.captured && !motifKeysInSentence.has("hangingCapture")) {
    effects.push(`schlägt ${ACCUSATIVE[f.captured] ?? "eine Figur"}`);
  }
  if (f.isCheck && !motifKeysInSentence.has("discoveredCheck")) {
    effects.push("gibt Schach");
  }
  if (f.isMate) effects.push("setzt matt");
  if (f.isStalemate) effects.push("setzt den Gegner patt – die Partie endet sofort unentschieden, egal wie die Stellung vorher aussah");
  if (effects.length === 0) effects.push("bereitet die Stellung vor, ohne direkt Material zu gewinnen");

  const sentences = [`${f.pieceName} ${f.san}: ${effects.join(", ")}.`];

  if (opts.grundregelnFor) {
    for (const motif of f.motifs) {
      if (opts.grundregelnFor.has(motif.key)) continue;
      opts.grundregelnFor.add(motif.key);
      sentences.push(GRUNDREGEL[motif.key]);
    }
  }
  if (opts.mitEinsatz && f.motifs.length > 0) {
    sentences.push(WAS_WENN_NICHT[f.motifs[0].key]);
  }
  return sentences.join(" ");
}

/** Beschreibt ausführlich, was ein einzelner Zug an dieser Stellung konkret bewirkt. */
export function describeMove(fenBefore: string, uci: string): string {
  const facts = moveFacts(fenBefore, uci);
  if (!facts) return "Zug nicht auswertbar.";
  return factsToSentence(facts, { grundregelnFor: new Set(), mitEinsatz: true });
}

/** Erklärt, warum der Gegner nach einem erzwingenden Zug (fast) keine Wahl hat. */
function erzwungenSatz(san: string, precedingFacts: MoveFacts | null): string {
  if (precedingFacts?.isCheck) {
    return `Der Gegner ist gezwungen, mit ${san} auf das Schach zu reagieren – jeder andere Zug lässt den eigenen König im Schach stehen.`;
  }
  if (precedingFacts?.motifs.some((m) => m.key === "fork")) {
    return `Der Gegner ist so gut wie gezwungen, mit ${san} zu reagieren, sonst verliert er gleich mehr als eine Figur.`;
  }
  if (precedingFacts?.captured) {
    return `Der Gegner ist praktisch gezwungen, mit ${san} zu antworten, weil sonst noch mehr Material verloren geht.`;
  }
  return `Der Gegner ist praktisch gezwungen, mit ${san} zu antworten.`;
}

/**
 * Erzählt den vollständigen Gedanken hinter einer kurzen Zugfolge (bis zu 4 Halbzüge):
 * was der erste Zug bewirkt und warum (mit Grundregel und "was wäre, wenn nicht"), wie
 * der Gegner so gut wie gezwungen ist zu antworten und warum, und was der eigene
 * Folgezug danach noch erreicht.
 */
export function describeLine(fenBefore: string, uciMoves: string[] | undefined, moverColor: "w" | "b"): string {
  if (!uciMoves || uciMoves.length === 0) return "Keine Lösungsvariante verfügbar.";
  const sentences: string[] = [];
  const explainedMotifs = new Set<MotifKey>();
  let fen = fenBefore;
  let ownMoveIndex = 0;
  let precedingFacts: MoveFacts | null = null;
  for (let i = 0; i < Math.min(uciMoves.length, 4); i++) {
    const facts = moveFacts(fen, uciMoves[i]);
    if (!facts) break;
    const isOwnMove = fen.split(" ")[1] === moverColor;
    if (isOwnMove) {
      ownMoveIndex++;
      const sentence = factsToSentence(facts, { grundregelnFor: explainedMotifs, mitEinsatz: ownMoveIndex === 1 });
      sentences.push(ownMoveIndex === 1 ? sentence : `Danach: ${sentence}`);
    } else {
      sentences.push(erzwungenSatz(facts.san, precedingFacts));
    }
    precedingFacts = facts;
    fen = facts.fenAfter;
    if (facts.isMate) break;
  }
  return sentences.join(" ");
}

function sideToMoveOf(fen: string): "white" | "black" {
  return fen.split(" ")[1] === "w" ? "white" : "black";
}

function terminalWinProb(fen: string): number | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return 100;
  if (chess.isDraw() || chess.isStalemate()) return 50;
  return null;
}

async function evalWinProbForMover(
  engine: StockfishEngine,
  fen: string,
  mover: "white" | "black",
  nodes: number,
): Promise<{ winProb: number; bestMoveUci: string | null }> {
  const terminal = terminalWinProb(fen);
  if (terminal !== null) return { winProb: mover === sideToMoveOf(fen) ? terminal : 100 - terminal, bestMoveUci: null };
  const result = await engine.analyze(fen, { nodes, multiPv: 1 });
  const line = result.lines[0];
  const toMove = sideToMoveOf(fen);
  const sign = toMove === "white" ? 1 : -1;
  const cp = line?.cp !== null && line?.cp !== undefined ? sign * line.cp : null;
  const mate = line?.mate !== null && line?.mate !== undefined ? sign * line.mate : null;
  return { winProb: winPercentForSide(cp, mate, mover), bestMoveUci: result.bestMoveUci };
}

export interface MoveJudgment {
  winProbLoss: number; // positiv = Verschlechterung, aus Sicht von `mover`
  description: string;
  opponentReply: string | null; // was der Gegner danach tun kann, falls relevant
  opponentReplyUci: string | null; // derselbe Zug als UCI, um ihn auf dem Brett vorzuspielen
}

/**
 * Bewertet GENAU den Zug, den die Person in der Trainingsaufgabe tatsächlich gespielt
 * hat (nicht nur "richtig/falsch"), mit einer kurzen Engine-Auswertung und einer aus
 * der Stellung abgeleiteten, ausführlichen Beschreibung ("was macht dieser Zug konkret
 * und nach welcher Grundregel").
 */
export async function judgeUserMove(
  engine: StockfishEngine,
  fenBefore: string,
  uci: string,
  mover: "white" | "black",
  nodes: number,
): Promise<MoveJudgment> {
  const chess = new Chess(fenBefore);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci.slice(4) : undefined });
  const fenAfter = chess.fen();

  const [before, after] = await Promise.all([
    evalWinProbForMover(engine, fenBefore, mover, nodes),
    evalWinProbForMover(engine, fenAfter, mover, nodes),
  ]);

  const description = describeMove(fenBefore, uci);
  let opponentReply: string | null = null;
  let opponentReplyUci: string | null = null;
  if (before.winProb - after.winProb >= 5 && after.bestMoveUci) {
    opponentReply = describeMove(fenAfter, after.bestMoveUci);
    opponentReplyUci = after.bestMoveUci;
  }

  return { winProbLoss: before.winProb - after.winProb, description, opponentReply, opponentReplyUci };
}

// --- Strukturierte Erklärung in 5 festen Teilen (Phase 3) ---

/**
 * Einmalige Mini-Erklärung, über einen "?"-Link neben dem Wort "Zwang:" erreichbar (siehe
 * Spezifikation: "erzwungener Zug" und "Zugzwang" sauber unterscheiden).
 */
export const ERZWUNGEN_VS_ZUGZWANG_TEXT =
  "Ein erzwungener Zug heißt: Der Gegner MUSS auf eine konkrete Drohung reagieren (Schach, drohender Materialverlust) – er hat zwar formal mehrere legale Züge, aber alle außer einem sind deutlich schlechter. Zugzwang ist etwas anderes: Der Gegner ist am Zug, und egal WAS er spielt, jeder einzelne seiner Züge verschlechtert seine Stellung, weil er gerade lieber gar nicht ziehen würde. Erzwungene Züge kommen im Mittelspiel durch Taktik zustande, Zugzwang vor allem in Endspielen mit wenig Material.";

export type ZwangKind = "einzigLegal" | "deutlichBeste" | "nichtErzwungen";

export interface ZwangClassification {
  kind: ZwangKind;
  satz: string;
}

export interface StructuredExplanation {
  idee: string;
  zwang: ZwangClassification | null; // null, wenn die Linie nach dem eigenen Zug schon vorbei ist (Matt/Patt)
  wennAnders: string | null; // null, wenn nicht von der Engine belegbar
  naechsteFalle: { text: string; uci: string } | null; // null, wenn keine echte Falle nachweisbar ist
}

function signFor(fen: string): 1 | -1 {
  return fen.split(" ")[1] === "w" ? 1 : -1;
}

function winProbFromLine(fen: string, line: MultiPvLine | undefined, side: "white" | "black"): number | null {
  if (!line) return null;
  const sign = signFor(fen);
  const cp = line.cp !== null && line.cp !== undefined ? sign * line.cp : null;
  const mate = line.mate !== null && line.mate !== undefined ? sign * line.mate : null;
  if (cp === null && mate === null) return null;
  return winPercentForSide(cp, mate, side);
}

/**
 * Klassifiziert, wie erzwungen ein Antwortzug wirklich ist – nie stillschweigend behauptet:
 * "einzigLegal" nur, wenn chess.js tatsächlich nur einen legalen Zug findet; "deutlichBeste"
 * nur, wenn die Engine den zweitbesten Zug deutlich schlechter bewertet (Schwelle
 * `blunderPp`); sonst ehrlich "nichtErzwungen".
 */
async function classifyZwang(
  engine: StockfishEngine,
  fenAfterOwnMove: string,
  nodes: number,
  blunderPp: number,
): Promise<{ classification: ZwangClassification | null; lines: MultiPvLine[] }> {
  const chess = new Chess(fenAfterOwnMove);
  if (chess.isCheckmate() || chess.isStalemate() || chess.isDraw()) {
    return { classification: null, lines: [] };
  }
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 1) {
    return {
      classification: { kind: "einzigLegal", satz: `${legalMoves[0].san} ist hier der einzige legale Zug.` },
      lines: [],
    };
  }
  const replierSide: "white" | "black" = fenAfterOwnMove.split(" ")[1] === "w" ? "white" : "black";
  const result = await engine.analyze(fenAfterOwnMove, { nodes, multiPv: 2 });
  const lines = result.lines;
  if (lines.length < 2) {
    return {
      classification: { kind: "nichtErzwungen", satz: "Nicht eindeutig zu belegen, ob es Alternativen gibt." },
      lines,
    };
  }
  const wp1 = winProbFromLine(fenAfterOwnMove, lines[0], replierSide);
  const wp2 = winProbFromLine(fenAfterOwnMove, lines[1], replierSide);
  if (wp1 === null || wp2 === null) {
    return { classification: { kind: "nichtErzwungen", satz: "Nicht eindeutig zu belegen." }, lines };
  }
  const gap = wp1 - wp2;
  if (gap >= blunderPp) {
    return {
      classification: {
        kind: "deutlichBeste",
        satz: "Jeder andere Zug verliert für den Gegner deutlich mehr – diese Antwort ist zwar nicht die einzig legale, aber mit großem Abstand die beste.",
      },
      lines,
    };
  }
  return {
    classification: {
      kind: "nichtErzwungen",
      satz: "Nicht zwingend, nur naheliegend – der Gegner hätte hier durchaus brauchbare Alternativen.",
    },
    lines,
  };
}

/**
 * Sucht eine wirklich belegbare "nächste Falle": einen zweiten, naheliegenden aber falschen
 * Zug von demselben Feld wie der tatsächliche zweite Lösungszug, der laut Engine deutlich
 * schlechter ist (Schwelle `blunderPp`). Liefert null, wenn es sowas nicht gibt – lieber
 * nichts zeigen als etwas erfinden.
 */
async function findNaechsteFalle(
  engine: StockfishEngine,
  fenBeforeSecondOwnMove: string,
  actualUci: string,
  moverSide: "white" | "black",
  nodes: number,
  blunderPp: number,
): Promise<{ text: string; uci: string } | null> {
  const chess = new Chess(fenBeforeSecondOwnMove);
  const from = actualUci.slice(0, 2) as Square;
  const to = actualUci.slice(2, 4);
  let legalFromSquare: ReturnType<typeof chess.moves>;
  try {
    legalFromSquare = chess.moves({ square: from, verbose: true }) as ReturnType<typeof chess.moves>;
  } catch {
    return null;
  }
  const alternatives = (legalFromSquare as unknown as { to: string; san: string; flags: string }[]).filter(
    (m) => m.to !== to,
  );
  if (alternatives.length === 0) return null;
  const candidate =
    alternatives.find((m) => m.flags.includes("c") || m.san.includes("+")) ?? alternatives[0];
  const candidateUci = `${from}${candidate.to}`;

  const chessActual = new Chess(fenBeforeSecondOwnMove);
  const moveActual = chessActual.move({ from, to: to as Square });
  const chessAlt = new Chess(fenBeforeSecondOwnMove);
  const moveAlt = chessAlt.move({ from, to: candidate.to as Square });
  if (!moveActual || !moveAlt) return null;

  const [afterActual, afterAlt] = await Promise.all([
    evalWinProbForMover(engine, chessActual.fen(), moverSide, nodes),
    evalWinProbForMover(engine, chessAlt.fen(), moverSide, nodes),
  ]);
  const loss = afterActual.winProb - afterAlt.winProb;
  if (loss < blunderPp) return null; // nicht deutlich genug belegbar
  return {
    text: `Pass auf: ${candidate.san} sieht ähnlich aus, ist hier aber ein Fehler. ${describeMove(fenBeforeSecondOwnMove, candidateUci)} Das kostet dich etwa ${Math.round(loss)} Prozentpunkte gegenüber der Lösung.`,
    uci: candidateUci,
  };
}

/**
 * Baut die 5-teilige Erklärung (Idee / Zwang / Wenn er anders spielt / Nächste Falle /
 * Merksatz wird vom Aufrufer ergänzt) aus echten Fakten – jedes Feld bleibt `null`, wenn es
 * nicht belegbar ist, statt etwas zu behaupten, das nicht stimmt.
 */
export async function explainStructured(
  engine: StockfishEngine,
  fenBefore: string,
  uciMoves: string[],
  moverColor: "w" | "b",
  nodes: number,
  blunderPp: number,
): Promise<StructuredExplanation> {
  const idee = describeMove(fenBefore, uciMoves[0]);
  if (uciMoves.length < 2) {
    return { idee, zwang: null, wennAnders: null, naechsteFalle: null };
  }
  const chess = new Chess(fenBefore);
  const firstMove = chess.move({
    from: uciMoves[0].slice(0, 2),
    to: uciMoves[0].slice(2, 4),
    promotion: uciMoves[0].length > 4 ? uciMoves[0].slice(4) : undefined,
  });
  if (!firstMove) {
    return { idee, zwang: null, wennAnders: null, naechsteFalle: null };
  }
  const fenAfterOwnMove = chess.fen();
  const moverSide: "white" | "black" = moverColor === "w" ? "white" : "black";

  const { classification: zwang, lines } = await classifyZwang(engine, fenAfterOwnMove, nodes, blunderPp);

  let wennAnders: string | null = null;
  if (zwang?.kind !== "einzigLegal" && lines.length >= 2 && lines[1].pv[0]) {
    const altUci = lines[1].pv[0];
    const actualReplyUci = uciMoves[1];
    if (altUci.slice(0, 4) !== actualReplyUci.slice(0, 4)) {
      wennAnders = `Wenn er stattdessen anders spielt: ${describeMove(fenAfterOwnMove, altUci)}`;
    }
  }

  let naechsteFalle: { text: string; uci: string } | null = null;
  if (uciMoves.length >= 3) {
    const chess2 = new Chess(fenAfterOwnMove);
    const secondMove = chess2.move({
      from: uciMoves[1].slice(0, 2),
      to: uciMoves[1].slice(2, 4),
      promotion: uciMoves[1].length > 4 ? uciMoves[1].slice(4) : undefined,
    });
    if (secondMove) {
      naechsteFalle = await findNaechsteFalle(engine, chess2.fen(), uciMoves[2], moverSide, nodes, blunderPp);
    }
  }

  return { idee, zwang, wennAnders, naechsteFalle };
}

// --- "Warum funktioniert das?"-Quiz nach richtigem erstem Versuch ---

type ClaimKey = MotifKey | "check" | "mate";

const ALL_CLAIM_KEYS: ClaimKey[] = [
  "fork",
  "pin",
  "skewer",
  "discoveredCheck",
  "discoveredAttack",
  "hangingCapture",
  "check",
  "mate",
];

const CLAIM_LABEL: Record<ClaimKey, string> = {
  fork: "Die Figur greift zwei wertvolle Ziele gleichzeitig an (Gabel).",
  pin: "Eine gegnerische Figur wird an eine wertvollere dahinter gefesselt.",
  skewer: "Eine wertvollere gegnerische Figur wird direkt angegriffen, dahinter steht noch etwas (Spieß).",
  discoveredCheck: "Eine andere eigene Figur deckt durch den Zug den gegnerischen König auf (Abzugsschach).",
  discoveredAttack: "Eine andere eigene Figur deckt durch den Zug eine gegnerische Figur auf (Abzug).",
  hangingCapture: "Die geschlagene Figur war ungedeckt.",
  check: "Der Zug gibt Schach.",
  mate: "Der Zug setzt sofort matt.",
};

const CLAIM_PRIORITY: ClaimKey[] = [
  "mate",
  "discoveredCheck",
  "fork",
  "skewer",
  "pin",
  "discoveredAttack",
  "hangingCapture",
  "check",
];

export interface MoveQuiz {
  correct: string;
  distractors: string[]; // garantiert falsch für genau diesen Zug
}

/**
 * Baut ein 3-Antworten-Quiz ("Warum funktioniert das?") ausschließlich aus Fakten dieses
 * Zugs: die richtige Antwort ist das wichtigste tatsächlich zutreffende Merkmal, die beiden
 * Distraktoren sind Merkmale, die für GENAU diesen Zug nachweislich NICHT zutreffen. Liefert
 * null, wenn es nichts Auffälliges zu erklären gibt oder nicht genug echte Distraktoren.
 */
export function quizForMove(fenBefore: string, uci: string): MoveQuiz | null {
  const facts = moveFacts(fenBefore, uci);
  if (!facts) return null;
  const trueKeys = new Set<ClaimKey>(facts.motifs.map((m) => m.key));
  if (facts.isCheck) trueKeys.add("check");
  if (facts.isMate) trueKeys.add("mate");
  if (trueKeys.size === 0) return null;

  const correctKey = CLAIM_PRIORITY.find((k) => trueKeys.has(k));
  if (!correctKey) return null;
  const falseKeys = ALL_CLAIM_KEYS.filter((k) => !trueKeys.has(k));
  if (falseKeys.length < 2) return null;

  return {
    correct: CLAIM_LABEL[correctKey],
    distractors: [CLAIM_LABEL[falseKeys[0]], CLAIM_LABEL[falseKeys[1]]],
  };
}
