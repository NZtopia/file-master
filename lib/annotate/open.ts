import { noteHasWork } from "@/lib/image/sessionStore";
import { ask } from "./client";
import { countExistingAnnotations, openPdf, PdfOpenError } from "./pdfDocument";
import { annotateRuntime, annotateSession, closeDocument } from "./session";
import { IMAGE_PAGE_SIZE, type DocInfo } from "./types";

export const OPEN_MESSAGES = {
  locked: "This PDF is locked with a password. Remove the password (for example in Acrobat or Preview), then open it again.",
  broken: "We couldn't open this file. It may be damaged, or not really the type its name says.",
  "too-big": "This picture is too big to annotate here (over 50 megapixels). Try a smaller copy.",
  "heic-failed": "We couldn't read this HEIC photo. Try saving it as a JPG first.",
  "out-of-memory": "Your browser ran out of memory opening this file. Try closing some tabs, or use a smaller file.",
} as const;

export const LOST_FILE_MESSAGE = "Your last file wasn't saved — open it again.";

async function isPdf(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.includes("%PDF-");
}

/** Opens a PDF or picture for annotating, replacing whatever was open. */
export async function openDocument(file: File): Promise<void> {
  closeDocument();
  const generation = annotateRuntime.generation;
  annotateSession.set((s) => ({ ...s, status: "opening", notice: null }));
  const stale = () => annotateRuntime.generation !== generation;

  try {
    let doc: DocInfo;
    if (await isPdf(file)) {
      const { pdf, pages } = await openPdf(file);
      if (stale()) return void pdf.loadingTask.destroy();
      annotateRuntime.pdf = pdf;
      doc = { kind: "pdf", name: file.name, size: file.size, pages };
    } else {
      const res = await ask({ type: "open-image", file });
      if (res.type === "error") throw new Error(res.reason);
      if (res.type !== "opened") throw new Error("broken");
      if (stale()) return void res.preview.close();
      annotateRuntime.picture = res.preview;
      const k = IMAGE_PAGE_SIZE / Math.max(res.width, res.height);
      doc = {
        kind: "image",
        name: file.name,
        size: file.size,
        pages: [{ width: res.width * k, height: res.height * k }],
        pixelWidth: res.width,
        pixelHeight: res.height,
      };
    }
    annotateRuntime.file = file;
    annotateSession.set((s) => ({
      ...s,
      status: "ready",
      doc,
      // Pictures never have selectable text.
      pageHasText: (doc.kind === "image" ? { 0: false } : {}) as Record<number, boolean>,
      zoom: doc.kind === "image" ? "fit-page" : "fit-width",
      currentPage: 0,
    }));
    noteHasWork("annotate", true);

    // In the background: are there notes from another app already in this PDF?
    const pdf = annotateRuntime.pdf;
    if (pdf) {
      void countExistingAnnotations(pdf, () => !stale())
        .then((n) => {
          if (!stale() && n > 0) {
            annotateSession.set((s) => (s.doc ? { ...s, doc: { ...s.doc, existingAnnotations: n } } : s));
          }
        })
        .catch(() => {});
    }
  } catch (e) {
    if (stale()) return;
    const reason =
      e instanceof PdfOpenError ? e.reason : ((e as Error)?.message as keyof typeof OPEN_MESSAGES);
    closeDocument(OPEN_MESSAGES[reason] ?? OPEN_MESSAGES.broken);
  }
}
