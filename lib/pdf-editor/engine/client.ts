/** The page's side of the PDF engine: typed calls into engine/worker.ts. */
import type { EditorErrorCode, PageEdits } from "./core";
import type { FromWorker, Request, Result, ToWorker } from "./protocol";

export class EngineError extends Error {
  constructor(
    readonly code: EditorErrorCode | "failed" | "cancelled",
    message: string,
  ) {
    super(message);
  }
}

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const msg = event.data;
    const w = waiting.get(msg.n);
    if (!w) return;
    waiting.delete(msg.n);
    if (msg.ok) w.resolve(msg.value);
    else w.reject(new EngineError(msg.error.code, msg.error.message));
  };
  worker.onerror = (event) => {
    console.error("PDF engine failed to start", event.message);
    for (const [n, w] of waiting) {
      w.reject(new EngineError("failed", "The PDF engine couldn't start. Please reload the page."));
      waiting.delete(n);
    }
  };
  return worker;
}

/** Sends a request; `cancel` drops it if the worker hasn't started it yet. */
export function call<R extends Request>(request: R): { promise: Promise<Result<R>>; cancel: () => void } {
  const n = ++next;
  const promise = new Promise<Result<R>>((resolve, reject) => {
    waiting.set(n, { resolve: resolve as (v: unknown) => void, reject });
  });
  getWorker().postMessage({ n, request } satisfies ToWorker);
  return {
    promise,
    cancel: () => {
      if (waiting.has(n)) getWorker().postMessage({ cancel: n } satisfies ToWorker);
    },
  };
}

export const engine = {
  open: (id: string, file: Blob, password?: string) => call({ op: "open", id, file, password }).promise,
  close: (id: string) => call({ op: "close", id }).promise,
  render: (id: string, index: number, scale: number, rotate: 0 | 1 | 2 | 3, edits?: PageEdits) =>
    call({ op: "render", id, index, scale, rotate, edits }),
  text: (id: string, index: number) => call({ op: "text", id, index }).promise,
  search: (id: string, index: number, query: string) => call({ op: "search", id, index, query }).promise,
  assemble: (plan: Extract<Request, { op: "assemble" }>["plan"], options: Extract<Request, { op: "assemble" }>["options"] = {}) =>
    call({ op: "assemble", plan, options }).promise,
};
