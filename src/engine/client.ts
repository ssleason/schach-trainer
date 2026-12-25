// Wrapper um den Stockfish-Worker (lite, single-threaded, kein COOP/COEP nötig).
// Die Datei public/engine/stockfish-19-lite-single.js ist selbst ein klassisches
// Worker-Skript (UCI-Textprotokoll über postMessage), kein ES-Modul.

export interface MultiPvLine {
  multipv: number;
  cp: number | null;
  mate: number | null;
  pv: string[];
}

export interface AnalyzeResult {
  lines: MultiPvLine[]; // sortiert nach multipv-Index
  bestMoveUci: string | null;
  nodes: number;
}

export interface AnalyzeOptions {
  nodes: number;
  multiPv?: number;
}

type QueueTask = () => Promise<void>;

export class StockfishEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private queue: QueueTask[] = [];
  private busy = false;
  private currentMultiPv = 1;

  async init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        // Relativer Pfad über BASE_URL, damit es auch unterhalb eines GitHub-Pages-
        // Projektpfads (https://user.github.io/repo/) funktioniert.
        this.worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
      } catch (err) {
        reject(err);
        return;
      }
      const onUciOk = (e: MessageEvent<string>) => {
        if (String(e.data).includes("uciok")) {
          this.worker!.removeEventListener("message", onUciOk);
          this.send("setoption name Threads value 1");
          this.send("setoption name Hash value 16");
          this.send("isready");
          const onReady = (ev: MessageEvent<string>) => {
            if (String(ev.data).includes("readyok")) {
              this.worker!.removeEventListener("message", onReady);
              resolve();
            }
          };
          this.worker!.addEventListener("message", onReady);
        }
      };
      this.worker.addEventListener("message", onUciOk);
      this.worker.addEventListener("error", (e) => reject(e));
      this.send("uci");
    });
    return this.readyPromise;
  }

  private send(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
  }

  analyze(fen: string, opts: AnalyzeOptions): Promise<AnalyzeResult> {
    return this.enqueue(() => this.runAnalysis(fen, opts));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const wrapped: QueueTask = async () => {
        try {
          resolve(await task());
        } catch (err) {
          reject(err);
        }
      };
      this.queue.push(wrapped);
      this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    const next = this.queue.shift();
    if (!next) return;
    this.busy = true;
    await next();
    this.busy = false;
    void this.pump();
  }

  private async runAnalysis(fen: string, opts: AnalyzeOptions): Promise<AnalyzeResult> {
    await this.init();
    const multiPv = opts.multiPv ?? 1;
    if (multiPv !== this.currentMultiPv) {
      this.send(`setoption name MultiPV value ${multiPv}`);
      this.currentMultiPv = multiPv;
    }
    this.send("ucinewgame");
    this.send(`position fen ${fen}`);

    const lines = new Map<number, MultiPvLine>();
    let nodes = 0;

    return new Promise<AnalyzeResult>((resolve) => {
      const onMessage = (e: MessageEvent<string>) => {
        const text = String(e.data);
        if (text.startsWith("info") && text.includes(" pv ")) {
          const parsed = parseInfoLine(text);
          if (parsed) {
            lines.set(parsed.multipv, parsed);
            if (parsed.nodes !== undefined) nodes = parsed.nodes;
          }
        } else if (text.startsWith("bestmove")) {
          this.worker!.removeEventListener("message", onMessage);
          const bestMoveUci = text.split(/\s+/)[1] ?? null;
          resolve({
            lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv),
            bestMoveUci: bestMoveUci === "(none)" ? null : bestMoveUci,
            nodes,
          });
        }
      };
      this.worker!.addEventListener("message", onMessage);
      this.send(`go nodes ${opts.nodes}`);
    });
  }
}

function parseInfoLine(text: string): (MultiPvLine & { nodes?: number }) | null {
  const multipvMatch = text.match(/\bmultipv (\d+)/);
  const cpMatch = text.match(/\bscore cp (-?\d+)/);
  const mateMatch = text.match(/\bscore mate (-?\d+)/);
  const pvMatch = text.match(/ pv (.+)$/);
  const nodesMatch = text.match(/\bnodes (\d+)/);
  if (!pvMatch) return null;
  return {
    multipv: multipvMatch ? Number(multipvMatch[1]) : 1,
    cp: cpMatch ? Number(cpMatch[1]) : null,
    mate: mateMatch ? Number(mateMatch[1]) : null,
    pv: pvMatch[1].trim().split(/\s+/),
    nodes: nodesMatch ? Number(nodesMatch[1]) : undefined,
  };
}

let singleton: StockfishEngine | null = null;
export function getEngine(): StockfishEngine {
  if (!singleton) singleton = new StockfishEngine();
  return singleton;
}
