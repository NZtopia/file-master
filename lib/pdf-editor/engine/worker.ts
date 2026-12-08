/**
 * Runs the PDF engine off the page, so opening, drawing and saving big PDFs
 * never freezes the editor. One request at a time (PDFium is single
 * threaded); requests cancelled before their turn are skipped.
 */
import { init } from "@embedpdf/pdfium";
import { EditorEngine, EditorError } from "./core";
import type { FromWorker, Request, ToWorker } from "./protocol";

/** Served from public/pdf-editor (see its README). Never fetched from elsewhere. */
const WASM_URL = "/pdf-editor/pdfium.wasm";

let engine: Promise<EditorEngine> | null = null;
function getEngine(): Promise<EditorEngine> {
  engine ??= fetch(WASM_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`PDF engine not found (${r.status})`);
      return r.arrayBuffer();
    })
    .then((wasmBinary) => init({ wasmBinary }))
    .then((module) => new EditorEngine(module));
  return engine;
}

const queue: { n: number; request: Request }[] = [];
const cancelled = new Set<number>();
let busy = false;

function post(message: FromWorker, transfer: Transferable[] = []) {
  (self as unknown as Worker).postMessage(message, transfer);
}

async function handle(request: Request): Promise<{ value: unknown; transfer?: Transferable[] }> {
  const e = await getEngine();
  switch (request.op) {
    case "open":
      return { value: await e.open(request.id, request.file, request.password) };
    case "close":
      return { value: await e.close(request.id) };
    case "render": {
      const img = await e.render(request.id, request.index, request.scale, request.rotate, request.edits);
      const data = new ImageData(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height);
      const bitmap = await createImageBitmap(data);
      return { value: { bitmap, width: img.width, height: img.height }, transfer: [bitmap] };
    }
    case "text":
      return { value: await e.text(request.id, request.index) };
    case "search":
      return { value: await e.search(request.id, request.index, request.query) };
    case "assemble": {
      const bytes = await e.assemble(request.plan, request.options);
      return { value: bytes, transfer: [bytes] };
    }
  }
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length > 0) {
    const { n, request } = queue.shift()!;
    if (cancelled.delete(n)) {
      post({ n, ok: false, error: { code: "cancelled", message: "Cancelled" } });
      continue;
    }
    try {
      const { value, transfer } = await handle(request);
      post({ n, ok: true, value }, transfer);
    } catch (err) {
      if (err instanceof EditorError) {
        post({ n, ok: false, error: { code: err.code, message: err.message } });
      } else {
        console.error(err);
        post({ n, ok: false, error: { code: "failed", message: "Something went wrong. Please try again." } });
      }
    }
  }
  busy = false;
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  if ("cancel" in msg) {
    if (queue.some((q) => q.n === msg.cancel)) cancelled.add(msg.cancel);
    return;
  }
  queue.push(msg);
  void pump();
};
