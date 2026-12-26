import { Chess, type Square, type PieceSymbol, type Color } from "chess.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

function pieceImageSrc(color: Color, type: PieceSymbol): string {
  return `${import.meta.env.BASE_URL}pieces/${color}${type.toUpperCase()}.svg`;
}

export interface BoardOptions {
  interactive?: boolean;
  orientation?: "white" | "black";
  onMove?: (info: { uci: string; san: string; fenAfter: string }) => void;
}

/** Einfaches, abhängigkeitsfreies Schachbrett (DOM/CSS) mit Touch-Bedienung per Tippen. */
export class ChessBoard {
  private chess: Chess;
  private container: HTMLElement;
  private opts: BoardOptions;
  private selected: Square | null = null;
  private pendingPromotion: { from: Square; to: Square } | null = null;
  private highlightSquares: Set<string> = new Set();

  constructor(container: HTMLElement, fen: string, opts: BoardOptions = {}) {
    this.container = container;
    this.opts = { interactive: false, orientation: "white", ...opts };
    this.chess = new Chess(fen);
    this.container.classList.add("board");
    this.render();
  }

  setFen(fen: string): void {
    this.chess = new Chess(fen);
    this.selected = null;
    this.pendingPromotion = null;
    this.render();
  }

  getFen(): string {
    return this.chess.fen();
  }

  setOrientation(o: "white" | "black"): void {
    this.opts.orientation = o;
    this.render();
  }

  /** Markiert Felder visuell (z.B. um auf etwas hinzuweisen), ohne die Stellung zu ändern. */
  setHighlights(squares: string[]): void {
    this.highlightSquares = new Set(squares);
    this.render();
  }

  destroy(): void {
    this.container.innerHTML = "";
  }

  private squareOrder(): string[] {
    const ranks = this.opts.orientation === "white" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const files = this.opts.orientation === "white" ? FILES : [...FILES].reverse();
    const out: string[] = [];
    for (const r of ranks) for (const f of files) out.push(`${f}${r}`);
    return out;
  }

  private render(): void {
    const inCheck = this.chess.inCheck();
    const kingSquare = inCheck ? this.findKingSquare(this.chess.turn()) : null;
    const legalTargets = this.selected
      ? new Set(
          this.chess
            .moves({ square: this.selected, verbose: true })
            .map((m) => m.to),
        )
      : new Set<string>();

    const order = this.squareOrder();
    const files = this.opts.orientation === "white" ? FILES : [...FILES].reverse();
    const ranks = this.opts.orientation === "white" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];

    this.container.innerHTML = order
      .map((sq, i) => {
        const file = sq.charCodeAt(0) - 97;
        const rank = Number(sq[1]);
        const isDark = (file + rank) % 2 === 0;
        const piece = this.chess.get(sq as Square);
        const classes = ["sq", isDark ? "sq-dark" : "sq-light"];
        if (this.selected === sq) classes.push("sq-selected");
        if (legalTargets.has(sq)) classes.push(piece ? "sq-target-capture" : "sq-target");
        if (kingSquare === sq) classes.push("sq-check");
        if (this.highlightSquares.has(sq)) classes.push("sq-highlight");

        const col = i % 8;
        const row = Math.floor(i / 8);
        const fileLabel = row === 7 ? `<span class="coord coord-file">${files[col]}</span>` : "";
        const rankLabel = col === 7 ? `<span class="coord coord-rank">${ranks[row]}</span>` : "";

        const img = piece
          ? `<img class="piece-img" src="${pieceImageSrc(piece.color, piece.type)}" alt="${piece.color === "w" ? "Weiß" : "Schwarz"} ${piece.type}" draggable="false" />`
          : "";
        return `<button type="button" class="${classes.join(" ")}" data-square="${sq}" aria-label="${sq}">${img}${fileLabel}${rankLabel}</button>`;
      })
      .join("");

    if (this.opts.interactive) {
      this.container.querySelectorAll<HTMLButtonElement>(".sq").forEach((el) => {
        el.addEventListener("click", () => this.onSquareClick(el.dataset.square as Square));
      });
    }

    if (this.pendingPromotion) {
      this.renderPromotionPicker();
    }
  }

  private findKingSquare(color: Color): Square | null {
    const board = this.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (p && p.type === "k" && p.color === color) return p.square;
      }
    }
    return null;
  }

  private onSquareClick(square: Square): void {
    if (!this.selected) {
      const piece = this.chess.get(square);
      if (piece && piece.color === this.chess.turn()) {
        this.selected = square;
        this.render();
      }
      return;
    }
    if (this.selected === square) {
      this.selected = null;
      this.render();
      return;
    }
    const legal = this.chess.moves({ square: this.selected, verbose: true });
    const match = legal.filter((m) => m.to === square);
    if (match.length === 0) {
      // Vielleicht ein anderes eigenes Stück ausgewählt.
      const piece = this.chess.get(square);
      if (piece && piece.color === this.chess.turn()) {
        this.selected = square;
        this.render();
      } else {
        this.selected = null;
        this.render();
      }
      return;
    }
    if (match.some((m) => m.promotion)) {
      this.pendingPromotion = { from: this.selected, to: square };
      this.render();
      return;
    }
    this.commitMove(this.selected, square);
  }

  private commitMove(from: Square, to: Square, promotion?: string): void {
    const move = this.chess.move({ from, to, promotion });
    this.selected = null;
    this.pendingPromotion = null;
    if (!move) {
      this.render();
      return;
    }
    this.render();
    this.opts.onMove?.({
      uci: `${from}${to}${promotion ?? ""}`,
      san: move.san,
      fenAfter: this.chess.fen(),
    });
  }

  private renderPromotionPicker(): void {
    if (!this.pendingPromotion) return;
    const { from, to } = this.pendingPromotion;
    const color = this.chess.turn();
    const overlay = document.createElement("div");
    overlay.className = "promotion-overlay";
    overlay.innerHTML = (["q", "r", "b", "n"] as PieceSymbol[])
      .map(
        (p) =>
          `<button type="button" class="promotion-choice" data-piece="${p}"><img src="${pieceImageSrc(color, p)}" alt="${p}" /></button>`,
      )
      .join("");
    overlay.querySelectorAll<HTMLButtonElement>(".promotion-choice").forEach((btn) => {
      btn.addEventListener("click", () => this.commitMove(from, to, btn.dataset.piece));
    });
    this.container.appendChild(overlay);
  }
}
