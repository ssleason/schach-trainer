// Dünner Wrapper um den Maia-3-Worker (public/maia/worker.mjs). Wird nur bei
// Bedarf erzeugt ("Modell erst auf Wunsch laden") – nie automatisch beim App-Start.

export interface MaiaPrediction {
  probsByUci: Record<string, number>;
  wdl: [number, number, number]; // Sieg, Remis, Verlust – aus Sicht des Ziehenden
  inferenceMs: number;
}

interface PendingEntry {
  resolve: (p: MaiaPrediction) => void;
  reject: (err: Error) => void;
  legalUcis: string[];
}

export class MaiaClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<number> | null = null;
  private pending = new Map<number, PendingEntry>();
  private nextId = 1;

  /** Startet den Worker und lädt das Modell. Gibt die Ladezeit in ms zurück. */
  async init(): Promise<number> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise<number>((resolve, reject) => {
      try {
        this.worker = new Worker(`${import.meta.env.BASE_URL}maia/worker.mjs`, { type: "module" });
      } catch (err) {
        reject(err as Error);
        return;
      }
      this.worker.addEventListener("message", (e: MessageEvent) => this.onMessage(e, resolve));
      this.worker.addEventListener("error", (e) => reject(new Error(e.message)));
      this.worker.postMessage({ type: "init" });
    });
    return this.readyPromise;
  }

  private onMessage(e: MessageEvent, onReady?: (loadMs: number) => void): void {
    const msg = e.data;
    if (msg.type === "ready") {
      onReady?.(msg.loadMs);
      return;
    }
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    if (msg.type === "error") {
      entry.reject(new Error(msg.message));
      return;
    }
    const probsByUci: Record<string, number> = {};
    entry.legalUcis.forEach((uci, i) => {
      probsByUci[uci] = msg.probs[i];
    });
    entry.resolve({ probsByUci, wdl: msg.wdl, inferenceMs: msg.inferenceMs });
  }

  /**
   * `fens`: Stellungen der Partie bis zur zu bewertenden (älteste zuerst, max. 8 zählen).
   * `legalUcis`: legale Züge an der letzten Stellung. `selfElo`/`oppoElo`: geschätzte
   * Lichess-Wertungen (siehe ratingConversion.ts).
   */
  async predict(fens: string[], legalUcis: string[], selfElo: number, oppoElo?: number): Promise<MaiaPrediction> {
    await this.init();
    const id = this.nextId++;
    return new Promise<MaiaPrediction>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, legalUcis });
      this.worker!.postMessage({ type: "predict", id, fens, legalUcis, selfElo, oppoElo });
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.pending.clear();
  }
}

let singleton: MaiaClient | null = null;
export function getMaiaClient(): MaiaClient {
  if (!singleton) singleton = new MaiaClient();
  return singleton;
}
