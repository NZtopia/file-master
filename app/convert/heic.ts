/**
 * Talks to the HEIC decoding worker (heic.worker.ts). The worker, and the
 * decoder library inside it, are only started once a HEIC photo is added.
 */
import type { HeicRequest, HeicResponse } from "./heic.worker";

type Pending = { resolve: (r: HeicResponse) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./heic.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<HeicResponse>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    p.resolve(e.data);
  };
  worker.onerror = () => {
    // Usually out of memory: fail what's waiting and start fresh next time.
    for (const p of pending.values()) p.reject(new Error("The HEIC decoder stopped"));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function ask(request: { file: Blob } | { warmUp: true }): Promise<HeicResponse> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...request, id } as HeicRequest);
  });
}

/** Starts loading the decoder in the background, so the first conversion is quicker. */
export function warmUpHeic(): void {
  void ask({ warmUp: true }).catch(() => {});
}

/** Decodes a HEIC/HEIF photo to a bitmap. Throws if it can't be read. */
export async function decodeHeic(file: Blob): Promise<ImageBitmap> {
  const res = await ask({ file });
  if ("bitmap" in res) return res.bitmap;
  throw new Error("error" in res ? res.error : "Couldn't decode HEIC");
}
