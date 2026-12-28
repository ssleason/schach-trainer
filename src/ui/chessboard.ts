import { Chess, type Square, type PieceSymbol, type Color } from "chess.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const DRAG_THRESHOLD_PX = 6;

function pieceImageSrc(color: Color, type: PieceSymbol): string {
  return `${import.meta.env.BASE_URL}pieces/${color}${type.toUpperCase()}.svg`;
}

export interface BoardOptions {
  interactive?: boolean;
  orientation?: "white" | "black";
  onMove?: (info: { uci: string; san: string; fenAfter: string }) => void;
}

export interface BoardArrow {
  from: Square;
  to: Square;
  /** "own" (blau) = eigener Zug, "opponent" (orange) = Gegner-Antwort, "danger" (rot) =
   *  Gefahr/Falle. Pfeile sind nie die einzige Erklärung - immer mit einem Satz Text daneben. */
  kind?: "own" | "opponent" | "danger";
}

const ARROW_COLORS: Record<"own" | "opponent" | "danger", string> = {
  own: "#2f5fa8",
  opponent: "#d9480f",
  danger: "#b3261e",
};

function squareToUnitXY(square: Square, orientation: "white" | "black"): { x: number; y: number } {
  const file = square.charCodeAt(0) - 97; // 0-7
  const rank = Number(square[1]); // 1-8
  return orientation === "white" ? { x: file, y: 8 - rank } : { x: 7 - file, y: rank - 1 };
}

interface DragCandidate {
  square: Square;
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  isOwnPiece: boolean;
}

/**
 * Einfaches, abhängigkeitsfreies Schachbrett (DOM/CSS). Unterstützt sowohl Ziehen
 * (Drag-and-drop per Maus/Touch, wie auf Chess.com) als auch Antippen (zuerst Figur,
 * dann Zielfeld) – je nachdem, ob sich der Finger/Zeiger merklich bewegt hat.
 */
export class ChessBoard {
  private chess: Chess;
  private container: HTMLElement;
  private opts: BoardOptions;
  private selected: Square | null = null;
  private pendingPromotion: { from: Square; to: Square } | null = null;
  private highlightSquares: Set<string> = new Set();

  private dragCandidate: DragCandidate | null = null;
  private dragGhost: HTMLImageElement | null = null;
  private dragFromSquare: Square | null = null;
  private hoverTargetEl: HTMLElement | null = null;
  private arrows: BoardArrow[] = [];

  constructor(container: HTMLElement, fen: string, opts: BoardOptions = {}) {
    this.container = container;
    this.opts = { interactive: false, orientation: "white", ...opts };
    this.chess = new Chess(fen);
    this.container.classList.add("board");
    this.render();
    if (this.opts.interactive) {
      this.container.addEventListener("pointerdown", this.handlePointerDown);
    }
  }

  /**
   * Setzt eine neue Stellung. Kennt der Aufrufer den gerade gespielten Zug (lastMove),
   * gleitet die Figur sanft von from nach to statt sofort umzuspringen - nur wenn der Zug
   * schon bekannt ist, nie erfunden. Ohne lastMove wie bisher sofort. Sollen direkt danach
   * auch Pfeile stehen, hier mit übergeben statt separat setArrows aufzurufen – sonst würde
   * dessen eigener Render-Durchlauf die gerade gestartete Animation sofort wieder zunichtemachen.
   */
  setFen(fen: string, lastMove?: { from: Square; to: Square }, arrows: BoardArrow[] = []): void {
    const apply = (): void => {
      this.chess = new Chess(fen);
      this.selected = null;
      this.pendingPromotion = null;
      this.arrows = arrows;
      this.render();
    };
    if (lastMove && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.animateMove(lastMove, apply);
    } else {
      apply();
    }
  }

  /** Lässt die Figur auf from..to kurz über ihren alten Platz gleiten (reines CSS-Transform,
   *  kein neues Zugmodell - render() baut die Stellung wie gehabt komplett neu auf). */
  private animateMove(lastMove: { from: Square; to: Square }, applyAndRender: () => void): void {
    const fromEl = this.container.querySelector<HTMLElement>(`[data-square="${lastMove.from}"] .piece-img`);
    const fromRect = fromEl?.getBoundingClientRect() ?? null;
    applyAndRender();
    if (!fromRect) return;
    const toEl = this.container.querySelector<HTMLElement>(`[data-square="${lastMove.to}"] .piece-img`);
    if (!toEl) return;
    const toRect = toEl.getBoundingClientRect();
    const dx = fromRect.left - toRect.left;
    const dy = fromRect.top - toRect.top;
    if (dx === 0 && dy === 0) return;
    toEl.style.transition = "none";
    toEl.style.transform = `translate(${dx}px, ${dy}px)`;
    void toEl.getBoundingClientRect(); // Reflow erzwingen, damit der Startpunkt greift
    requestAnimationFrame(() => {
      toEl.style.transition = "transform 150ms ease";
      toEl.style.transform = "translate(0, 0)";
    });
  }

  /** Zeigt Pfeile für Züge an (z.B. um eine erzählte Zugfolge auch fürs Auge zu zeigen). */
  setArrows(arrows: BoardArrow[]): void {
    this.arrows = arrows;
    this.render();
  }

  getFen(): string {
    return this.chess.fen();
  }

  setOrientation(o: "white" | "black"): void {
    this.opts.orientation = o;
    this.render();
  }

  /** Schaltet Interaktivität um, ohne das Brett neu aufzubauen (behält die aktuelle Stellung). */
  setInteractive(interactive: boolean): void {
    if (interactive === this.opts.interactive) return;
    this.opts.interactive = interactive;
    if (interactive) {
      this.container.addEventListener("pointerdown", this.handlePointerDown);
    } else {
      this.container.removeEventListener("pointerdown", this.handlePointerDown);
      this.selected = null;
      this.render();
    }
  }

  /** Markiert Felder visuell (z.B. um auf etwas hinzuweisen), ohne die Stellung zu ändern. */
  setHighlights(squares: string[]): void {
    this.highlightSquares = new Set(squares);
    this.render();
  }

  destroy(): void {
    this.container.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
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

        // Die Figur, die gerade gezogen wird, bleibt unsichtbar (der Ghost zeigt sie stattdessen).
        const img =
          piece && this.dragFromSquare !== sq
            ? `<img class="piece-img" src="${pieceImageSrc(piece.color, piece.type)}" alt="${piece.color === "w" ? "Weiß" : "Schwarz"} ${piece.type}" draggable="false" />`
            : "";
        return `<button type="button" class="${classes.join(" ")}" data-square="${sq}" aria-label="${sq}">${img}${fileLabel}${rankLabel}</button>`;
      })
      .join("");

    if (this.arrows.length > 0) {
      this.container.insertAdjacentHTML("beforeend", this.renderArrowsSvg());
    }

    if (this.pendingPromotion) {
      this.renderPromotionPicker();
    }
  }

  private renderArrowsSvg(): string {
    const orientation = this.opts.orientation ?? "white";
    const lines = this.arrows
      .map((a) => {
        const p1 = squareToUnitXY(a.from, orientation);
        const p2 = squareToUnitXY(a.to, orientation);
        const cx1 = p1.x + 0.5;
        const cy1 = p1.y + 0.5;
        const cx2raw = p2.x + 0.5;
        const cy2raw = p2.y + 0.5;
        // Pfeilspitze etwas vor dem Zielfeldmittelpunkt enden lassen, damit sie nicht
        // hinter der Figur verschwindet.
        const dx = cx2raw - cx1;
        const dy = cy2raw - cy1;
        const len = Math.hypot(dx, dy) || 1;
        const pullBack = 0.32;
        const cx2 = cx2raw - (dx / len) * pullBack;
        const cy2 = cy2raw - (dy / len) * pullBack;
        const color = ARROW_COLORS[a.kind ?? "own"];
        return `<line x1="${cx1}" y1="${cy1}" x2="${cx2}" y2="${cy2}" stroke="${color}" stroke-width="0.11" stroke-linecap="round" marker-end="url(#arrowhead-${a.kind ?? "own"})" opacity="0.9" />`;
      })
      .join("");
    const markers = (["own", "opponent", "danger"] as const)
      .map(
        (kind) =>
          `<marker id="arrowhead-${kind}" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4 Z" fill="${ARROW_COLORS[kind]}" /></marker>`,
      )
      .join("");
    return `<svg class="board-arrows" viewBox="0 0 8 8" preserveAspectRatio="none"><defs>${markers}</defs>${lines}</svg>`;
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

  // --- Antippen (zuerst Figur, dann Zielfeld) ---

  private selectOrMove(square: Square): void {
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
    if (!this.tryMove(this.selected, square)) {
      // Kein legaler Zug auf dieses Feld – vielleicht eine andere eigene Figur gewählt.
      const piece = this.chess.get(square);
      this.selected = piece && piece.color === this.chess.turn() ? square : null;
      this.render();
    }
  }

  /** Versucht einen Zug; liefert false, wenn er nicht legal ist (inkl. Promotion-Abfrage). */
  private tryMove(from: Square, to: Square): boolean {
    const legal = this.chess.moves({ square: from, verbose: true });
    const match = legal.filter((m) => m.to === to);
    if (match.length === 0) return false;
    if (match.some((m) => m.promotion)) {
      this.pendingPromotion = { from, to };
      this.render();
      return true;
    }
    this.commitMove(from, to);
    return true;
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

  // --- Ziehen (Drag-and-drop per Maus/Touch) ---

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.pendingPromotion) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>(".sq");
    if (!target) return;
    const square = target.dataset.square as Square;
    const piece = this.chess.get(square);
    this.dragCandidate = {
      square,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      isOwnPiece: !!piece && piece.color === this.chess.turn(),
    };
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const c = this.dragCandidate;
    if (!c || e.pointerId !== c.pointerId || !c.isOwnPiece) return;
    if (!c.moved) {
      const dx = e.clientX - c.startX;
      const dy = e.clientY - c.startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      c.moved = true;
      this.selected = c.square;
      this.dragFromSquare = c.square;
      this.render();
      this.startGhost(c.square, e.clientX, e.clientY);
    }
    this.moveGhost(e.clientX, e.clientY);
    this.updateHoverTarget(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    const c = this.dragCandidate;
    this.dragCandidate = null;
    if (!c || e.pointerId !== c.pointerId) return;

    if (c.moved) {
      this.endGhost();
      this.dragFromSquare = null;
      const dropSquare = this.squareAtPoint(e.clientX, e.clientY);
      this.clearHoverTarget();
      if (dropSquare && dropSquare !== c.square && this.tryMove(c.square, dropSquare)) {
        return;
      }
      this.selected = null;
      this.render();
      return;
    }
    // Keine merkliche Bewegung -> normales Antippen (Figur wählen / Zielfeld wählen).
    if (!this.opts.interactive) return;
    this.selectOrMove(c.square);
  };

  private squareAtPoint(x: number, y: number): Square | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(".sq");
    return (el?.dataset.square as Square) ?? null;
  }

  private startGhost(square: Square, x: number, y: number): void {
    const piece = this.chess.get(square);
    if (!piece) return;
    const squareEl = this.container.querySelector<HTMLElement>(`.sq[data-square="${square}"]`);
    const size = squareEl?.getBoundingClientRect().width ?? 48;
    const ghost = document.createElement("img");
    ghost.src = pieceImageSrc(piece.color, piece.type);
    ghost.className = "drag-ghost";
    ghost.style.width = `${size * 0.9}px`;
    ghost.style.height = `${size * 0.9}px`;
    document.body.appendChild(ghost);
    this.dragGhost = ghost;
    this.moveGhost(x, y);
  }

  private moveGhost(x: number, y: number): void {
    if (!this.dragGhost) return;
    const w = this.dragGhost.offsetWidth;
    const h = this.dragGhost.offsetHeight;
    this.dragGhost.style.left = `${x - w / 2}px`;
    this.dragGhost.style.top = `${y - h / 2}px`;
  }

  private endGhost(): void {
    this.dragGhost?.remove();
    this.dragGhost = null;
  }

  private updateHoverTarget(x: number, y: number): void {
    this.clearHoverTarget();
    const sq = this.squareAtPoint(x, y);
    if (!sq) return;
    const el = this.container.querySelector<HTMLElement>(`.sq[data-square="${sq}"]`);
    el?.classList.add("sq-drop-hover");
    this.hoverTargetEl = el ?? null;
  }

  private clearHoverTarget(): void {
    this.hoverTargetEl?.classList.remove("sq-drop-hover");
    this.hoverTargetEl = null;
  }
}
