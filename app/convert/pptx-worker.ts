/// <reference lib="webworker" />
/**
 * Packs page pictures into a PowerPoint file in the background, so a long
 * PDF doesn't freeze the page. Everything stays on the device.
 */
import { buildPptx, type SlidePicture } from "./pptx";

export type ToPptxWorker = { slides: SlidePicture[]; title: string };
export type FromPptxWorker = { type: "done"; blob: Blob } | { type: "error"; message: string };

self.onmessage = ({ data }: MessageEvent<ToPptxWorker>) => {
  try {
    const bytes = buildPptx(data.slides, data.title);
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ type: "done", blob } satisfies FromPptxWorker);
  } catch (err) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({
      type: "error",
      message: err instanceof RangeError ? "out-of-memory" : String(err),
    } satisfies FromPptxWorker);
  }
};
