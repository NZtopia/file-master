import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { init } from "@embedpdf/pdfium";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, degrees } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { EditorEngine, EditorError, type PlanPage } from "../engine/core";

const require = createRequire(import.meta.url);
let engine: EditorEngine;

beforeAll(async () => {
  const wasmBinary = readFileSync(require.resolve("@embedpdf/pdfium/pdfium.wasm"));
  engine = new EditorEngine(await init({ wasmBinary }));
});

/** A PDF whose pages say "<label> 1", "<label> 2"…; sizes and rotations optional. */
async function makePdf(label: string, pages: { size?: [number, number]; rotate?: number }[], extras?: (d: PDFDocument) => void) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach((p, i) => {
    const page = doc.addPage(p.size ?? [300, 400]);
    page.drawText(`${label} ${i + 1}`, { x: 20, y: page.getHeight() - 60, size: 24, font });
    if (p.rotate) page.setRotation(degrees(p.rotate));
  });
  doc.setTitle(`${label} document`);
  extras?.(doc);
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

/** Opens a result with pdf-lib (a different PDF library) and describes its pages. */
async function describeResult(bytes: ArrayBuffer) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return {
    doc,
    pages: doc.getPages().map((p) => ({ size: [p.getWidth(), p.getHeight()], rotation: p.getRotation().angle })),
  };
}

/** The text on each page of a result, read back with the engine itself. */
async function pageTexts(bytes: ArrayBuffer): Promise<string[]> {
  const id = `check-${Math.random()}`;
  const opened = await engine.open(id, new Blob([bytes]));
  const texts = [];
  for (let i = 0; i < opened.pages.length; i++) {
    texts.push((await engine.text(id, i)).map((r) => r.text).join(" ").trim());
  }
  await engine.close(id);
  return texts;
}

describe("opening", () => {
  it("reads page sizes as shown, bookmarks and title", async () => {
    const file = await makePdf("A", [{ size: [300, 400] }, { size: [600, 200], rotate: 90 }], (d) => {
      // One bookmark pointing at page 2.
      const outlineItem = d.context.obj({
        Title: PDFString.of("Second page"),
        Dest: [d.getPage(1).ref, PDFName.of("Fit")],
      });
      const itemRef = d.context.register(outlineItem);
      const outlines = d.context.obj({ Type: "Outlines", First: itemRef, Last: itemRef, Count: 1 });
      const outlinesRef = d.context.register(outlines);
      outlineItem.set(PDFName.of("Parent"), outlinesRef);
      d.catalog.set(PDFName.of("Outlines"), outlinesRef);
    });
    const r = await engine.open("open-1", file);
    expect(r.pages).toEqual([
      { width: 300, height: 400 },
      { width: 200, height: 600 }, // 600×200 turned 90°
    ]);
    expect(r.bookmarks).toEqual([{ title: "Second page", page: 1, children: [] }]);
    expect(r.title).toBe("A document");
    expect(r.encrypted).toBe(false);
  });

  it("renders a page at a scale and extra rotation", async () => {
    await engine.open("render-1", await makePdf("R", [{ size: [300, 400] }]));
    const img = await engine.render("render-1", 0, 2, 0);
    expect([img.width, img.height]).toEqual([600, 800]);
    const turned = await engine.render("render-1", 0, 1, 1);
    expect([turned.width, turned.height]).toEqual([400, 300]);
    // Not blank: the text left dark pixels.
    let dark = 0;
    for (let i = 0; i < img.data.length; i += 4) if (img.data[i] < 128) dark++;
    expect(dark).toBeGreaterThan(100);
  });

  it("finds text, with boxes on the page", async () => {
    await engine.open("search-1", await makePdf("Find", [{}, {}]));
    const hits = await engine.search("search-1", 1, "find 2");
    expect(hits).toHaveLength(1);
    expect(hits[0][0].y).toBeGreaterThan(20);
    expect(hits[0][0].y).toBeLessThan(80); // near the top, where it was drawn
    expect(await engine.search("search-1", 0, "nowhere")).toEqual([]);
    expect((await engine.text("search-1", 0)).map((r) => r.text).join("")).toContain("Find 1");
  });

  it("says when a password is needed, or wrong", async () => {
    await engine.open("pw-src", await makePdf("P", [{}]));
    const locked = new Blob([await engine.assemble([{ src: "pw-src", index: 0, rotate: 0 }], { password: "secret" })]);
    await expect(engine.open("pw-1", locked)).rejects.toMatchObject({ code: "password-required" });
    await expect(engine.open("pw-2", locked, "nope")).rejects.toMatchObject({ code: "wrong-password" });
    const ok = await engine.open("pw-3", locked, "secret");
    expect(ok.encrypted).toBe(true);
    expect(ok.pages).toHaveLength(1);
  });

  it("refuses a file that isn't a PDF", async () => {
    await expect(engine.open("bad", new Blob(["hello"]))).rejects.toBeInstanceOf(EditorError);
    await expect(engine.open("bad", new Blob(["hello"]))).rejects.toMatchObject({ code: "unreadable" });
  });
});

describe("building the edited document", () => {
  const plan = (...p: PlanPage[]) => p;

  it("reorders, rotates, repeats and deletes pages", async () => {
    await engine.open("b", await makePdf("B", [{}, {}, {}, { size: [500, 300] }]));
    const bytes = await engine.assemble(
      plan(
        { src: "b", index: 3, rotate: 0 },
        { src: "b", index: 0, rotate: 1 },
        { src: "b", index: 0, rotate: 0 }, // page 1 again
        { src: "b", index: 2, rotate: 2 },
        // page 2 left out
      ),
    );
    expect(await pageTexts(bytes)).toEqual(["B 4", "B 1", "B 1", "B 3"]);
    const { pages } = await describeResult(bytes);
    expect(pages.map((p) => p.rotation)).toEqual([0, 90, 0, 180]);
    expect(pages[0].size).toEqual([500, 300]);
  });

  it("adds to a page's own rotation", async () => {
    await engine.open("rot", await makePdf("Rot", [{ rotate: 90 }]));
    const { pages } = await describeResult(await engine.assemble(plan({ src: "rot", index: 0, rotate: 3 })));
    expect(pages[0].rotation).toBe(0); // 90 + 270
  });

  it("inserts blank pages and pages from another PDF", async () => {
    await engine.open("c", await makePdf("C", [{}, {}]));
    await engine.open("d", await makePdf("D", [{}, {}, { size: [200, 200] }]));
    const bytes = await engine.assemble(
      plan(
        { src: "c", index: 0, rotate: 0 },
        { blank: { width: 300, height: 400 }, rotate: 0 },
        { src: "d", index: 2, rotate: 0 },
        { src: "c", index: 1, rotate: 0 },
        { src: "d", index: 0, rotate: 1 },
      ),
    );
    expect(await pageTexts(bytes)).toEqual(["C 1", "", "D 3", "C 2", "D 1"]);
    const { pages } = await describeResult(bytes);
    expect(pages.map((p) => p.size)).toEqual([[300, 400], [300, 400], [200, 200], [300, 400], [300, 400]]);
    expect(pages[4].rotation).toBe(90);
  });

  it("keeps the document's title and bookmarks when pages change", async () => {
    await engine.open(
      "keep",
      await makePdf("K", [{}, {}, {}], (d) => {
        const item = d.context.obj({ Title: PDFString.of("Third"), Dest: [d.getPage(2).ref, PDFName.of("Fit")] });
        const ref = d.context.register(item);
        const outlines = d.context.register(d.context.obj({ Type: "Outlines", First: ref, Last: ref, Count: 1 }));
        item.set(PDFName.of("Parent"), outlines);
        d.catalog.set(PDFName.of("Outlines"), outlines);
      }),
    );
    // Page 3 moves to the front; page 1 is deleted.
    const bytes = await engine.assemble(plan({ src: "keep", index: 2, rotate: 0 }, { src: "keep", index: 1, rotate: 0 }));
    const reopened = await engine.open("keep-check", new Blob([bytes]));
    expect(reopened.title).toBe("K document");
    expect(reopened.bookmarks).toEqual([{ title: "Third", page: 0, children: [] }]); // follows its page
    expect(await pageTexts(bytes)).toEqual(["K 3", "K 2"]);
  });

  it("builds on the opened document even when another document's page comes first", async () => {
    await engine.open(
      "main",
      await makePdf("M", [{}, {}], (d) => {
        const item = d.context.obj({ Title: PDFString.of("Start"), Dest: [d.getPage(0).ref, PDFName.of("Fit")] });
        const ref = d.context.register(item);
        const outlines = d.context.register(d.context.obj({ Type: "Outlines", First: ref, Last: ref, Count: 1 }));
        item.set(PDFName.of("Parent"), outlines);
        d.catalog.set(PDFName.of("Outlines"), outlines);
      }),
    );
    await engine.open("extra", await makePdf("X", [{}]));
    const bytes = await engine.assemble(
      plan({ src: "extra", index: 0, rotate: 0 }, { src: "main", index: 1, rotate: 0 }, { src: "main", index: 0, rotate: 0 }),
      { base: "main" },
    );
    const reopened = await engine.open("main-check", new Blob([bytes]));
    expect(await pageTexts(bytes)).toEqual(["X 1", "M 2", "M 1"]);
    expect(reopened.title).toBe("M document");
    expect(reopened.bookmarks).toEqual([{ title: "Start", page: 2, children: [] }]);
  });

  it("protects with a password, and removes one", async () => {
    await engine.open("lock", await makePdf("L", [{}, {}]));
    const locked = await engine.assemble(plan({ src: "lock", index: 1, rotate: 0 }), { password: "pa55" });
    await expect(PDFDocument.load(locked)).rejects.toThrow(/encrypted/i);
    await engine.open("lock-2", new Blob([locked]), "pa55");
    const unlocked = await engine.assemble(plan({ src: "lock-2", index: 0, rotate: 0 }), { removePassword: true });
    const { pages } = await describeResult(unlocked); // pdf-lib refuses encrypted files
    expect(pages).toHaveLength(1);
    expect(await pageTexts(unlocked)).toEqual(["L 2"]);
  });

  it("keeps a password when nothing says to change it", async () => {
    await engine.open("still-src", await makePdf("S", [{}]));
    const locked = await engine.assemble(plan({ src: "still-src", index: 0, rotate: 0 }), { password: "x" });
    await engine.open("still", new Blob([locked]), "x");
    const again = await engine.assemble(plan({ src: "still", index: 0, rotate: 1 }));
    await expect(engine.open("still-check", new Blob([again]))).rejects.toMatchObject({ code: "password-required" });
  });

  it("resizes a wide page to fit a portrait size, scaling and centring its content", async () => {
    await engine.open("wide", await makePdf("W", [{ size: [600, 200] }]));
    const bytes = await engine.assemble(plan({ src: "wide", index: 0, rotate: 0, edits: { size: { width: 612, height: 792, fit: "scale" } } }));
    const { pages } = await describeResult(bytes);
    expect(pages[0].size).toEqual([612, 792]);
    // Scaled by 612/600 = 1.02, so the 200pt-high content is 204pt high, centred: 294 to 498 from the top.
    await engine.open("wide-check", new Blob([bytes]));
    const [run] = await engine.text("wide-check", 0);
    expect(run.text).toBe("W 1");
    expect(run.y).toBeGreaterThan(294);
    expect(run.y + run.h).toBeLessThan(498);
    expect(run.x).toBeCloseTo(20 * 1.02, 0);
  });

  it("changes the paper size without scaling (canvas)", async () => {
    await engine.open("canvas", await makePdf("C", [{ size: [300, 400] }]));
    const before = (await engine.text("canvas", 0))[0];
    const bytes = await engine.assemble(plan({ src: "canvas", index: 0, rotate: 0, edits: { size: { width: 400, height: 500, fit: "canvas" } } }));
    expect((await describeResult(bytes)).pages[0].size).toEqual([400, 500]);
    await engine.open("canvas-check", new Blob([bytes]));
    const after = (await engine.text("canvas-check", 0))[0];
    expect(after.x - before.x).toBeCloseTo(50, 0); // (400 - 300) / 2
    expect(after.y - before.y).toBeCloseTo(50, 0); // (500 - 400) / 2
    expect(after.h).toBeCloseTo(before.h, 0);
  });

  it("sizes a page that has its own rotation as it's shown", async () => {
    await engine.open("own-rot", await makePdf("O", [{ size: [600, 200], rotate: 90 }])); // shown 200 × 600
    const bytes = await engine.assemble(
      plan({ src: "own-rot", index: 0, rotate: 0, edits: { size: { width: 300, height: 900, fit: "scale" } } }),
    );
    const reopened = await engine.open("own-rot-check", new Blob([bytes]));
    expect(reopened.pages[0]).toEqual({ width: 300, height: 900 });
    expect((await describeResult(bytes)).pages[0].rotation).toBe(90);
  });

  it("moves links and comments with the content", async () => {
    const file = await makePdf("A", [{ size: [300, 400] }], (d) => {
      const link = d.context.obj({ Type: "Annot", Subtype: "Link", Rect: [20, 20, 120, 60], Border: [0, 0, 0] });
      d.getPage(0).node.set(PDFName.of("Annots"), d.context.obj([d.context.register(link)]));
    });
    await engine.open("annot", file);
    const bytes = await engine.assemble(plan({ src: "annot", index: 0, rotate: 0, edits: { size: { width: 600, height: 800, fit: "scale" } } }));
    const { doc } = await describeResult(bytes);
    const annots = doc.getPage(0).node.Annots()!;
    const rect = doc.context.lookup(annots.get(0), PDFDict).lookup(PDFName.of("Rect"), PDFArray).asArray().map((n) => Number(n.toString()));
    expect(rect).toEqual([40, 40, 240, 120]);
  });

  it("draws an edited page at its new size", async () => {
    await engine.open("draw", await makePdf("D", [{ size: [600, 200] }]));
    const edits = { size: { width: 300, height: 400, fit: "scale" as const } };
    const img = await engine.render("draw", 0, 1, 0, edits);
    expect([img.width, img.height]).toEqual([300, 400]);
    const turned = await engine.render("draw", 0, 1, 1, edits);
    expect([turned.width, turned.height]).toEqual([400, 300]);
    // Drawing it again reuses the prepared page.
    expect((await engine.render("draw", 0, 2, 0, edits)).width).toBe(600);
  });

  it("refuses a plan with no pages from a document", async () => {
    await expect(engine.assemble(plan({ blank: { width: 100, height: 100 }, rotate: 0 }))).rejects.toMatchObject({
      code: "save-failed",
    });
  });
});
