/**
 * The PDF editor's engine: PDFium (the engine inside Chrome's PDF viewer),
 * through @embedpdf's wrapper. Framework-free so it runs both in the
 * editor's Web Worker (engine/worker.ts) and in Node for tests.
 *
 * Documents the user opens are "sources". The editor's page list refers to
 * source pages, so reordering, rotating, deleting and inserting pages are
 * instant and undoable; nothing is written until `assemble`.
 *
 * `assemble` edits a copy of the first source in place: it adds any pages
 * it needs, deletes the ones it doesn't, puts them in order and rotates
 * them. Working in place, rather than copying pages into a new file, keeps
 * everything else about the document: bookmarks, form data, metadata,
 * attachments, page labels, viewer settings.
 */
import { PdfiumNative } from "@embedpdf/engines/pdfium";
import {
  PdfActionType,
  PdfErrorCode,
  type PdfBookmarkObject,
  type PdfDocumentObject,
  type PdfErrorReason,
} from "@embedpdf/models";
import type { WrappedPdfiumModule } from "@embedpdf/pdfium";
import { editsKey, hasEdits, type PageEdits, type PageSize } from "./edits";

export type { PageEdits, PageSize } from "./edits";

/** Quarter turns clockwise: 0, 90, 180, 270 degrees. */
export type Quarter = 0 | 1 | 2 | 3;

export type SourcePage = {
  /** Size as the page is shown (its own rotation already applied), in points. */
  width: number;
  height: number;
};

export type Bookmark = {
  title: string;
  /** Page it goes to in its source document, or null if it doesn't go to a page. */
  page: number | null;
  children: Bookmark[];
};

export type OpenResult = {
  pages: SourcePage[];
  bookmarks: Bookmark[];
  title: string | null;
  encrypted: boolean;
};

/** A run of text on a page, in points from the page's top-left (as shown). */
export type TextRun = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  /** The run ends a line (copying puts a line break after it). */
  endsLine: boolean;
};

export type Rect = { x: number; y: number; w: number; h: number };

/** One page of the document to build. `rotate` is added to the page's own rotation. */
export type PlanPage =
  | { src: string; index: number; rotate: Quarter; edits?: PageEdits }
  | { blank: { width: number; height: number }; rotate: Quarter };


export type AssembleOptions = {
  /**
   * The document to build on (keeping its bookmarks, title and so on): the
   * one the person opened. Used if any of its pages are in the plan;
   * otherwise the document of the first page is used.
   */
  base?: string;
  /** Protect the result: a password to open it. */
  password?: string | null;
  /** The first source had a password: save the result without it. */
  removePassword?: boolean;
};

export type EditorErrorCode = "password-required" | "wrong-password" | "unreadable" | "not-open" | "save-failed";

export class EditorError extends Error {
  constructor(
    readonly code: EditorErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const MESSAGES: Record<EditorErrorCode, string> = {
  "password-required": "This PDF is protected with a password.",
  "wrong-password": "That password isn't right. Please try again.",
  unreadable: "This PDF couldn't be opened. It may be damaged or not really a PDF.",
  "not-open": "That document is no longer open. Please open it again.",
  "save-failed": "Something went wrong saving your PDF. Please try again.",
};

const fail = (code: EditorErrorCode) => new EditorError(code, MESSAGES[code]);

type Source = { doc: PdfDocumentObject; file: Blob; password?: string };

/** PDFium functions the wrapper doesn't cover (page rotation, moves, blank pages). */
type Raw = WrappedPdfiumModule & {
  pdfium: {
    setValue(ptr: number, value: number, type: string): void;
    getValue(ptr: number, type: string): number;
    wasmExports: { malloc(size: number): number; free(ptr: number): void };
  };
};

/** A matrix [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Matrix = [number, number, number, number, number, number];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Most recently used edited pages kept ready to draw. */
const SCRATCH_LIMIT = 12;

type Internals = {
  pdfiumModule: Raw;
  cache: { getContext(id: string): { docPtr: number } | undefined };
};

let nextAssembly = 0;

export class EditorEngine {
  private readonly engine: PdfiumNative;
  private readonly raw: Raw;
  private readonly sources = new Map<string, Source>();
  /** Edited pages for drawing: "src:index:edits" → a one-page document. */
  private readonly scratch = new Map<string, { id: string; width: number; height: number }>();
  private nextScratch = 0;

  constructor(module: WrappedPdfiumModule) {
    module.PDFiumExt_Init();
    // No font downloads: everything comes from the app itself.
    this.engine = new PdfiumNative(module, { fontFallback: null });
    this.raw = module as Raw;
  }

  /** The engine's own handle for an open document (it keeps it private). */
  private docPtr(id: string): number {
    const ctx = (this.engine as unknown as Internals).cache.getContext(id);
    if (!ctx) throw fail("not-open");
    return ctx.docPtr;
  }

  private source(id: string): Source {
    const s = this.sources.get(id);
    if (!s) throw fail("not-open");
    return s;
  }

  private async load(id: string, file: Blob, password?: string): Promise<PdfDocumentObject> {
    const content = await file.arrayBuffer();
    try {
      return await this.engine.openDocumentBuffer({ id, content }, { password: password ?? "" }).toPromise();
    } catch (err) {
      const reason = (err as { reason?: PdfErrorReason })?.reason;
      if (reason?.code === PdfErrorCode.Password) throw fail(password ? "wrong-password" : "password-required");
      throw fail("unreadable");
    }
  }

  async open(id: string, file: Blob, password?: string): Promise<OpenResult> {
    if (this.sources.has(id)) await this.close(id);
    const doc = await this.load(id, file, password);
    this.sources.set(id, { doc, file, password: password || undefined });
    const pages = doc.pages.map((p) => ({ width: p.size.width, height: p.size.height }));
    const bookmarks = await this.engine
      .getBookmarks(doc)
      .toPromise()
      .then((r) => toBookmarks(r.bookmarks))
      .catch(() => []);
    const metadata = await this.engine.getMetadata(doc).toPromise().catch(() => null);
    const encrypted = await this.engine.isEncrypted(doc).toPromise().catch(() => false);
    return { pages, bookmarks, title: metadata?.title?.trim() || null, encrypted: !!encrypted };
  }

  async close(id: string): Promise<void> {
    for (const [key, entry] of this.scratch) {
      if (key.startsWith(`${id}:`)) await this.dropScratch(key, entry.id);
    }
    const s = this.sources.get(id);
    this.sources.delete(id);
    if (s) await this.engine.closeDocument(s.doc).toPromise().catch(() => {});
  }

  /**
   * The page as an image, `scale` pixels per point, turned `rotate` quarter
   * turns. With edits, the edited page is drawn exactly as it will be saved.
   */
  async render(id: string, index: number, scale: number, rotate: Quarter, edits?: PageEdits) {
    const options = { scaleFactor: scale, rotation: rotate, withAnnotations: true, withForms: true };
    if (!hasEdits(edits)) {
      const { doc } = this.source(id);
      return this.engine.renderPageRaw(doc, doc.pages[index], options).toPromise();
    }
    const page = await this.edited(id, index, edits);
    const doc = { id: page.id, pageCount: 1, pages: [] } as unknown as PdfDocumentObject;
    const pageObject = { index: 0, size: { width: page.width, height: page.height }, rotation: 0 };
    return this.engine.renderPageRaw(doc, pageObject as PdfDocumentObject["pages"][number], options).toPromise();
  }

  /** A one-page document holding the page with `edits` applied (cached). */
  private async edited(id: string, index: number, edits: PageEdits) {
    const key = `${id}:${index}:${editsKey(edits)}`;
    const hit = this.scratch.get(key);
    if (hit) {
      this.scratch.delete(key);
      this.scratch.set(key, hit);
      return hit;
    }
    const sid = `scratch-${++this.nextScratch}`;
    await this.engine.createDocument(sid).toPromise();
    const doc = this.docPtr(sid);
    this.importPage(doc, this.docPtr(id), index, 0);
    this.applyEdits(doc, 0, edits);
    const ptr = this.raw.FPDF_LoadPage(doc, 0);
    const width = this.raw.FPDF_GetPageWidthF(ptr);
    const height = this.raw.FPDF_GetPageHeightF(ptr);
    this.raw.FPDF_ClosePage(ptr);
    const entry = { id: sid, width, height };
    this.scratch.set(key, entry);
    while (this.scratch.size > SCRATCH_LIMIT) {
      const [oldKey, old] = this.scratch.entries().next().value!;
      await this.dropScratch(oldKey, old.id);
    }
    return entry;
  }

  private async dropScratch(key: string, sid: string) {
    this.scratch.delete(key);
    await this.engine
      .closeDocument({ id: sid } as PdfDocumentObject)
      .toPromise()
      .catch(() => {});
  }

  /** Applies a page's edits to page `index` of document `doc`. */
  private applyEdits(doc: number, index: number, edits: PageEdits): void {
    if (edits.size) this.resize(doc, index, edits.size);
  }

  /** Gives a page a new size, scaling (or just re-centring) its content and comments. */
  private resize(doc: number, index: number, size: PageSize): void {
    const raw = this.raw;
    const page = raw.FPDF_LoadPage(doc, index);
    if (!page) throw fail("save-failed");
    try {
      // The size is given as shown; the page's own rotation may turn it.
      const turned = raw.FPDFPage_GetRotation(page) % 2 === 1;
      const W = turned ? size.height : size.width;
      const H = turned ? size.width : size.height;
      const box = this.box(page);
      const w0 = box.right - box.left;
      const h0 = box.top - box.bottom;
      if (w0 <= 0 || h0 <= 0 || W <= 0 || H <= 0) return;
      const s = size.fit === "scale" ? Math.min(W / w0, H / h0) : 1;
      const m: Matrix = [s, 0, 0, s, (W - w0 * s) / 2 - box.left * s, (H - h0 * s) / 2 - box.bottom * s];

      const matrix = this.floats(m);
      const clip = this.floats([0, H, W, 0]); // left, top, right, bottom
      try {
        raw.FPDFPage_TransFormWithClip(page, matrix, clip);
      } finally {
        raw.pdfium.wasmExports.free(matrix);
        raw.pdfium.wasmExports.free(clip);
      }
      this.transformAnnotations(page, m);
      raw.FPDFPage_SetMediaBox(page, 0, 0, W, H);
      raw.FPDFPage_SetCropBox(page, 0, 0, W, H);
      raw.FPDFPage_SetBleedBox(page, 0, 0, W, H);
      raw.FPDFPage_SetTrimBox(page, 0, 0, W, H);
      raw.FPDFPage_SetArtBox(page, 0, 0, W, H);
    } finally {
      raw.FPDF_ClosePage(page);
    }
  }

  /** The visible area of a page (its crop box, or media box). */
  private box(page: number) {
    const raw = this.raw;
    const ptr = raw.pdfium.wasmExports.malloc(16);
    try {
      const read = () => ({
        left: raw.pdfium.getValue(ptr, "float"),
        bottom: raw.pdfium.getValue(ptr + 4, "float"),
        right: raw.pdfium.getValue(ptr + 8, "float"),
        top: raw.pdfium.getValue(ptr + 12, "float"),
      });
      if (raw.FPDFPage_GetCropBox(page, ptr, ptr + 4, ptr + 8, ptr + 12)) return read();
      if (raw.FPDFPage_GetMediaBox(page, ptr, ptr + 4, ptr + 8, ptr + 12)) return read();
      return { left: 0, bottom: 0, right: raw.FPDF_GetPageWidthF(page), top: raw.FPDF_GetPageHeightF(page) };
    } finally {
      raw.pdfium.wasmExports.free(ptr);
    }
  }

  /** Moves a page's comments, links and form fields along with its content. */
  private transformAnnotations(page: number, m: Matrix): void {
    const raw = this.raw;
    const rect = raw.pdfium.wasmExports.malloc(16);
    const quad = raw.pdfium.wasmExports.malloc(32);
    try {
      const count = raw.FPDFPage_GetAnnotCount(page);
      for (let i = 0; i < count; i++) {
        const annot = raw.FPDFPage_GetAnnot(page, i);
        if (!annot) continue;
        try {
          // FS_RECTF: left, top, right, bottom.
          if (raw.FPDFAnnot_GetRect(annot, rect)) {
            const f = (k: number) => raw.pdfium.getValue(rect + 4 * k, "float");
            const [l, t] = apply(m, f(0), f(1));
            const [r, b] = apply(m, f(2), f(3));
            [l, t, r, b].forEach((v, k) => raw.pdfium.setValue(rect + 4 * k, v, "float"));
            raw.FPDFAnnot_SetRect(annot, rect);
          }
          // Highlight / underline areas: four corners each.
          const quads = raw.FPDFAnnot_CountAttachmentPoints(annot);
          for (let q = 0; q < quads; q++) {
            if (!raw.FPDFAnnot_GetAttachmentPoints(annot, q, quad)) continue;
            for (let k = 0; k < 8; k += 2) {
              const [x, y] = apply(m, raw.pdfium.getValue(quad + 4 * k, "float"), raw.pdfium.getValue(quad + 4 * k + 4, "float"));
              raw.pdfium.setValue(quad + 4 * k, x, "float");
              raw.pdfium.setValue(quad + 4 * k + 4, y, "float");
            }
            raw.FPDFAnnot_SetAttachmentPoints(annot, q, quad);
          }
        } finally {
          raw.FPDFPage_CloseAnnot(annot);
        }
      }
    } finally {
      raw.pdfium.wasmExports.free(rect);
      raw.pdfium.wasmExports.free(quad);
    }
  }

  /** The page's text, for selecting and copying. */
  async text(id: string, index: number): Promise<TextRun[]> {
    const { doc } = this.source(id);
    // Text runs, not getPageTextRects: that one adds stray characters to some runs.
    const { runs } = await this.engine.getPageTextRuns(doc, doc.pages[index]).toPromise();
    return runs
      .map((r) => ({
        text: r.text.replace(/[\r\n]+$/, ""),
        x: r.rect.origin.x,
        y: r.rect.origin.y,
        w: r.rect.size.width,
        h: r.rect.size.height,
        size: r.fontSize,
        endsLine: /[\r\n]$/.test(r.text),
      }))
      .filter((r) => r.text.trim() !== "");
  }

  /** Where `query` appears on a page (case-insensitive), one list of boxes per match. */
  async search(id: string, index: number, query: string): Promise<Rect[][]> {
    const { doc } = this.source(id);
    if (!query.trim()) return [];
    const results = await this.engine.searchInPage(doc, doc.pages[index], query, 0).toPromise();
    return results.map((r) => r.rects.map((q) => ({ x: q.origin.x, y: q.origin.y, w: q.size.width, h: q.size.height })));
  }

  /**
   * Builds the document described by `plan` and returns the PDF's bytes.
   * One document is edited in place, so its bookmarks etc. are kept: see
   * `AssembleOptions.base`.
   */
  async assemble(plan: PlanPage[], options: AssembleOptions = {}): Promise<ArrayBuffer> {
    const used = plan.flatMap((p) => ("src" in p ? [p.src] : []));
    if (used.length === 0) throw fail("save-failed");
    const baseId = options.base && used.includes(options.base) ? options.base : used[0];
    const base = this.source(baseId);
    const outId = `assembly-${++nextAssembly}`;
    await this.load(outId, base.file, base.password);
    try {
      this.arrange(outId, baseId, plan);
      const out = { ...base.doc, id: outId } as PdfDocumentObject;
      if (options.removePassword || options.password) {
        await this.engine.removeEncryption(out).toPromise();
      }
      if (options.password) {
        // Anyone with the password may do everything (print, copy, edit).
        const ok = await this.engine.setDocumentEncryption(out, options.password, options.password, 0xffffffff).toPromise();
        if (!ok) throw fail("save-failed");
      }
      return await this.engine.saveAsCopy(out).toPromise();
    } catch (err) {
      if (err instanceof EditorError) throw err;
      throw fail("save-failed");
    } finally {
      await this.engine
        .closeDocument({ id: outId } as PdfDocumentObject)
        .toPromise()
        .catch(() => {});
    }
  }

  /** Rearranges the open copy `outId` of source `baseId` to match `plan`. */
  private arrange(outId: string, baseId: string, plan: PlanPage[]): void {
    const raw = this.raw;
    const doc = this.docPtr(outId);
    const baseCount = raw.FPDF_GetPageCount(doc);

    // 1. Base pages used once stay where they are; everything else (other
    //    documents, repeats of a base page, blank pages) is added at the end.
    const used = new Set<number>();
    const order: number[] = []; // position in `doc` for each plan page
    let count = baseCount;
    for (const page of plan) {
      if ("src" in page && page.src === baseId && !used.has(page.index)) {
        used.add(page.index);
        order.push(page.index);
        continue;
      }
      if ("blank" in page) {
        const ptr = raw.FPDFPage_New(doc, count, page.blank.width, page.blank.height);
        if (!ptr) throw fail("save-failed");
        raw.FPDF_ClosePage(ptr);
      } else {
        this.importPage(doc, this.docPtr(page.src), page.index, count);
      }
      order.push(count++);
    }

    // 2. Remove base pages that aren't used, last first so indexes stay valid.
    for (let i = baseCount - 1; i >= 0; i--) {
      if (used.has(i)) continue;
      raw.FPDFPage_Delete(doc, i);
      for (let k = 0; k < order.length; k++) if (order[k] > i) order[k]--;
    }

    // 3. Put every page in order with one move.
    if (order.some((at, k) => at !== k)) {
      const list = this.ints(order);
      try {
        if (!raw.FPDF_MovePages(doc, list, order.length, 0)) throw fail("save-failed");
      } finally {
        raw.pdfium.wasmExports.free(list);
      }
    }

    // 4. Edit page content (sizes…).
    plan.forEach((page, i) => {
      if ("src" in page && hasEdits(page.edits)) this.applyEdits(doc, i, page.edits);
    });

    // 5. Turn the pages that were rotated.
    plan.forEach((page, i) => {
      if (page.rotate === 0) return;
      const ptr = raw.FPDF_LoadPage(doc, i);
      if (!ptr) throw fail("save-failed");
      raw.FPDFPage_SetRotation(ptr, (raw.FPDFPage_GetRotation(ptr) + page.rotate) % 4);
      raw.FPDF_ClosePage(ptr);
    });
  }

  private importPage(dest: number, src: number, index: number, at: number): void {
    const list = this.ints([index]);
    try {
      if (!this.raw.FPDF_ImportPagesByIndex(dest, src, list, 1, at)) throw fail("save-failed");
    } finally {
      this.raw.pdfium.wasmExports.free(list);
    }
  }

  /** A float32 array in PDFium's memory; the caller frees it. */
  private floats(values: number[]): number {
    const ptr = this.raw.pdfium.wasmExports.malloc(values.length * 4);
    values.forEach((v, i) => this.raw.pdfium.setValue(ptr + i * 4, v, "float"));
    return ptr;
  }

  /** An int32 array in PDFium's memory; the caller frees it. */
  private ints(values: number[]): number {
    const ptr = this.raw.pdfium.wasmExports.malloc(values.length * 4);
    values.forEach((v, i) => this.raw.pdfium.setValue(ptr + i * 4, v, "i32"));
    return ptr;
  }
}

function toBookmarks(items: PdfBookmarkObject[] | undefined): Bookmark[] {
  return (items ?? []).map((b) => {
    let page: number | null = null;
    const t = b.target;
    if (t?.type === "destination") page = t.destination.pageIndex;
    else if (t?.type === "action" && t.action.type === PdfActionType.Goto) page = t.action.destination.pageIndex;
    return { title: b.title, page: Number.isInteger(page) && page! >= 0 ? page : null, children: toBookmarks(b.children) };
  });
}
