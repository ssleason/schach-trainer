// Maia-3 im Web Worker (ONNX Runtime Web, WebAssembly, single-threaded).
//
// Portiert aus GuilhemAI/maia3-web (maia-worker.mjs), AGPL-3.0, Logik unverändert.
// AGPL-3.0 (siehe MAIA3-WEB-AGPL-LICENSE.txt daneben). Eigenständiges Programm:
// wird nur per `new Worker(".../maia/worker.mjs", { type: "module" })` erst auf
// Wunsch geladen (kritische Stellungen, siehe src/maia/client.ts) - nie automatisch
// mit der Haupt-App gebündelt oder vorab zwischengespeichert.
//
// numThreads = 1: kein SharedArrayBuffer nötig, damit keine COOP/COEP-Header
// gesetzt werden müssen (gleiche Anforderung wie bei Stockfish).
//
// Nachrichten rein:
//   { type: "init" }
//   { type: "predict", id, fens, legalUcis, selfElo, oppoElo }
// Nachrichten raus:
//   { type: "ready", loadMs }
//   { type: "prediction", id, probs, wdl, inferenceMs }
//   { type: "error", id?, message }

import * as ort from "./ort.wasm.min.mjs";
import { TOKEN_DIM, moveProbs, tokens, wdl } from "./encoding.mjs";

const BASE = new URL("./", import.meta.url).href;
let loading = null;

function load() {
  if (!loading) {
    loading = (async () => {
      const started = performance.now();
      ort.env.wasm.wasmPaths = BASE;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(`${BASE}maia3-5m.onnx`, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      return { session, loadMs: performance.now() - started };
    })();
    loading.catch(() => {
      loading = null; // ein Fehlschlag (z.B. Netzwerk) soll einen neuen Versuch erlauben
    });
  }
  return loading;
}

// Nur eine Ausführung gleichzeitig: eine ONNX-Session wird nicht geteilt.
let queue = Promise.resolve();

self.onmessage = (event) => {
  const msg = event.data;
  queue = queue.then(async () => {
    try {
      const { session, loadMs } = await load();
      if (msg.type === "init") {
        self.postMessage({ type: "ready", loadMs });
        return;
      }
      if (msg.type !== "predict") throw new Error(`unbekannte Nachricht: ${msg.type}`);
      const started = performance.now();
      const out = await session.run({
        tokens: new ort.Tensor("float32", tokens(msg.fens), [1, 64, TOKEN_DIM]),
        self_elo: new ort.Tensor("float32", Float32Array.of(msg.selfElo), [1]),
        oppo_elo: new ort.Tensor("float32", Float32Array.of(msg.oppoElo ?? msg.selfElo), [1]),
      });
      self.postMessage({
        type: "prediction",
        id: msg.id,
        probs: moveProbs(out.logits_move.data, msg.fens[msg.fens.length - 1], msg.legalUcis),
        wdl: wdl(out.logits_value.data),
        inferenceMs: performance.now() - started,
      });
    } catch (e) {
      self.postMessage({ type: "error", id: msg.id, message: e instanceof Error ? e.message : String(e) });
    }
  });
};
