/**
 * Page images from the engine, shared by the viewer and the thumbnails.
 * Identical requests share one render; least recently used images are
 * freed once they add up to more than MAX_PIXELS.
 */
import type { Quarter } from "./engine/core";
import { editsKey, type PageEdits } from "./engine/edits";
import { engine } from "./engine/client";

const MAX_PIXELS = 80_000_000; // about 320 MB of images

type Entry = { bitmap: ImageBitmap; pixels: number };
const cache = new Map<string, Entry>();
const inflight = new Map<string, { promise: Promise<ImageBitmap>; cancel: () => void; users: number }>();
let total = 0;

const keyOf = (src: string, index: number, rotate: Quarter, scale: number, edits?: PageEdits) =>
  `${src}:${index}:${rotate}:${scale.toFixed(3)}:${editsKey(edits)}`;

function remember(key: string, bitmap: ImageBitmap) {
  const pixels = bitmap.width * bitmap.height;
  cache.set(key, { bitmap, pixels });
  total += pixels;
  for (const [k, e] of cache) {
    if (total <= MAX_PIXELS || k === key) break;
    cache.delete(k);
    total -= e.pixels;
    e.bitmap.close();
  }
}

/** A cached image, if there is one (and marks it recently used). */
export function cached(src: string, index: number, rotate: Quarter, scale: number, edits?: PageEdits): ImageBitmap | null {
  const key = keyOf(src, index, rotate, scale, edits);
  const e = cache.get(key);
  if (!e) return null;
  cache.delete(key);
  cache.set(key, e);
  return e.bitmap;
}

/**
 * Asks for an image. `cancel` stops waiting (and stops the render if no one
 * else wants it and it hasn't started).
 */
export function request(
  src: string,
  index: number,
  rotate: Quarter,
  scale: number,
  edits?: PageEdits,
): { promise: Promise<ImageBitmap>; cancel: () => void } {
  const key = keyOf(src, index, rotate, scale, edits);
  const hit = cached(src, index, rotate, scale, edits);
  if (hit) return { promise: Promise.resolve(hit), cancel: () => {} };
  let job = inflight.get(key);
  if (!job) {
    const call = engine.render(src, index, scale, rotate, edits);
    const promise = call.promise.then((r) => {
      inflight.delete(key);
      remember(key, r.bitmap);
      return r.bitmap;
    });
    promise.catch(() => inflight.delete(key));
    job = { promise, cancel: call.cancel, users: 0 };
    inflight.set(key, job);
  }
  job.users++;
  const j = job;
  let done = false;
  return {
    promise: j.promise,
    cancel: () => {
      if (done) return;
      done = true;
      if (--j.users === 0) j.cancel();
    },
  };
}

/** Frees everything for a source that was closed. */
export function forget(src: string): void {
  for (const [k, e] of cache) {
    if (k.startsWith(`${src}:`)) {
      cache.delete(k);
      total -= e.pixels;
      e.bitmap.close();
    }
  }
}

export function forgetAll(): void {
  for (const e of cache.values()) e.bitmap.close();
  cache.clear();
  total = 0;
}
