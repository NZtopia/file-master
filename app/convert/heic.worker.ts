/// <reference lib="webworker" />
/**
 * Decodes HEIC/HEIF photos (the iPhone camera format) in the background,
 * so the page never freezes. Most browsers can't read HEIC themselves.
 * The decoder (heic-to) is only downloaded the first time it's needed.
 * Everything stays on the device.
 */

export type HeicRequest = { id: number; file: Blob } | { id: number; warmUp: true };
export type HeicResponse =
  | { id: number; bitmap: ImageBitmap }
  | { id: number; ready: true }
  | { id: number; error: string };

type HeicTo = typeof import("heic-to/next");
let decoder: Promise<HeicTo> | null = null;
const loadDecoder = () => (decoder ??= import("heic-to/next"));

function post(msg: HeicResponse, transfer: Transferable[] = []) {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);
}

self.onmessage = async (event: MessageEvent<HeicRequest>) => {
  const msg = event.data;
  try {
    const { heicTo } = await loadDecoder();
    if ("warmUp" in msg) {
      post({ id: msg.id, ready: true });
      return;
    }
    // Rotation stored in the photo is applied, so it comes out the right way up.
    const bitmap = await heicTo({ blob: msg.file, type: "bitmap" });
    post({ id: msg.id, bitmap }, [bitmap]);
  } catch (err) {
    post({ id: msg.id, error: err instanceof Error ? err.message : String(err) });
  }
};
