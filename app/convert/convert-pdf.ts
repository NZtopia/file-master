/**
 * PDF → PowerPoint. Each page is drawn as a picture (with PDF.js, the same
 * reader Annotate uses, including its bundled fonts) and put on its own
 * slide. The slides are pictures, so their text can't be edited.
 * Nothing is uploaded: reading, drawing and packing happen on the device.
 */
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPdf, PdfOpenError } from "@/lib/annotate/pdfDocument";
import { ConversionError } from "./formats";
import type { FromPptxWorker, ToPptxWorker } from "./pptx-worker";
import type { SlidePicture } from "./pptx";

export type PdfInfo = { format: "pdf"; pages: number };

/** PDF.js reads the whole file into memory, so very large PDFs are refused. */
export const MAX_PDF_BYTES = 300 * 1024 * 1024;
/** Each page becomes a picture of a few hundred KB; past this the file gets unwieldy. */
export const MAX_PDF_PAGES = 500;
/** How sharp the page pictures are (dots per inch). */
const DPI = 150;
/** Upper limit on one page picture, so a huge poster page can't use up the memory. */
const MAX_PAGE_PIXELS = 12_000_000;

export const PDF_TOO_LARGE = `This PDF is over ${MAX_PDF_BYTES / 1024 / 1024} MB, which is too big to turn into slides here. Try splitting it into smaller files.`;
export const PDF_TOO_MANY_PAGES = `This PDF has more than ${MAX_PDF_PAGES} pages, which is too many to turn into slides at once. Try splitting it into smaller files.`;
const LOCKED = "This PDF is locked with a password. Remove the password (for example in Acrobat or Preview), then add it again.";
const DAMAGED = "This PDF couldn't be read. It may be damaged or only partly downloaded.";
const OUT_OF_MEMORY = "Your browser ran out of memory making the slides. Try closing some tabs, a lower quality, or a smaller PDF.";

/** A short note shown with every result, so nobody expects editable text. */
export const PICTURE_SLIDES_NOTE = "Each slide is a picture of a page, so the text can't be edited.";

/** True if the file starts like a PDF (the header can come after a little junk). */
async function looksLikePdf(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  return String.fromCharCode(...head).includes("%PDF-");
}

/**
 * Checks a PDF can be read and counts its pages. Returns null if it isn't
 * a PDF at all; throws a ConversionError (shown as-is) if it's a PDF that
 * can't be used, e.g. locked with a password.
 */
export async function inspectPdf(file: File): Promise<PdfInfo | null> {
  if (!(await looksLikePdf(file))) return null;
  if (file.size > MAX_PDF_BYTES) throw new ConversionError(PDF_TOO_LARGE);
  let pdf: PDFDocumentProxy;
  try {
    ({ pdf } = await openPdf(file));
  } catch (err) {
    throw new ConversionError(err instanceof PdfOpenError && err.reason === "locked" ? LOCKED : DAMAGED);
  }
  const pages = pdf.numPages;
  void pdf.loadingTask.destroy().catch(() => {});
  if (pages > MAX_PDF_PAGES) throw new ConversionError(PDF_TOO_MANY_PAGES);
  return { format: "pdf", pages };
}

/** Draws one page onto white and saves it as a JPEG. */
async function pagePicture(pdf: PDFDocumentProxy, index: number, quality: number, canvas: HTMLCanvasElement): Promise<SlidePicture> {
  const page = await pdf.getPage(index + 1);
  try {
    const base = page.getViewport({ scale: 1 }); // in points, with the page's rotation
    let scale = DPI / 72;
    const pixels = base.width * scale * base.height * scale;
    if (pixels > MAX_PAGE_PIXELS) scale *= Math.sqrt(MAX_PAGE_PIXELS / pixels);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality / 100));
    if (!blob) throw new ConversionError(OUT_OF_MEMORY);
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: base.width, height: base.height };
  } finally {
    page.cleanup();
  }
}

/** Packs the pictures into a .pptx in a worker. */
function packSlides(slides: SlidePicture[], title: string, signal: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pptx-worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      stop();
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort);
    worker.onmessage = ({ data }: MessageEvent<FromPptxWorker>) => {
      stop();
      if (data.type === "done") resolve(data.blob);
      else reject(new ConversionError(data.message === "out-of-memory" ? OUT_OF_MEMORY : DAMAGED));
    };
    worker.onerror = () => {
      stop();
      reject(new ConversionError(OUT_OF_MEMORY));
    };
    // The pictures are handed over, not copied, to save memory.
    worker.postMessage({ slides, title } satisfies ToPptxWorker, slides.map((s) => s.jpeg.buffer as ArrayBuffer));
  });
}

/**
 * Turns a PDF into a PowerPoint file, one picture per slide.
 * `quality` (10–100) is the JPEG quality of the pictures.
 */
export async function pdfToPptx(
  file: File,
  {
    quality,
    signal,
    onProgress,
  }: { quality: number; signal: AbortSignal; onProgress: (done: number) => void },
): Promise<{ blob: Blob; note: string }> {
  let pdf: PDFDocumentProxy;
  try {
    ({ pdf } = await openPdf(file));
  } catch (err) {
    throw new ConversionError(err instanceof PdfOpenError && err.reason === "locked" ? LOCKED : DAMAGED);
  }
  const canvas = document.createElement("canvas");
  try {
    const slides: SlidePicture[] = [];
    for (let i = 0; i < pdf.numPages; i++) {
      if (signal.aborted) throw signal.reason;
      try {
        slides.push(await pagePicture(pdf, i, quality, canvas));
      } catch (err) {
        if (err instanceof ConversionError) throw err;
        throw new ConversionError(`Page ${i + 1} of this PDF couldn't be drawn. It may be damaged.`);
      }
      // Drawing is most of the work; packing the file is the last bit.
      onProgress(((i + 1) / pdf.numPages) * 0.95);
      // Let the page breathe between pages, so it stays responsive.
      await new Promise((r) => setTimeout(r, 0));
    }
    const title = file.name.replace(/\.[^.]+$/, "") || "Slides";
    const blob = await packSlides(slides, title, signal);
    onProgress(1);
    const count = slides.length;
    return { blob, note: `${count} ${count === 1 ? "slide" : "slides"} · pictures, text not editable` };
  } finally {
    canvas.width = canvas.height = 0;
    void pdf.loadingTask.destroy().catch(() => {});
  }
}
