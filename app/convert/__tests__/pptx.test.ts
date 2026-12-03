/**
 * PDF → PowerPoint: the .pptx builder (slide size, picture placement, the
 * files inside) and which conversions are offered.
 */
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { canConvert, hasQuality, outputName } from "../formats";
import { buildPptx, escapeXml, fitPicture, pptxParts, slideSize } from "../pptx";

const EMU_PER_POINT = 12700;
const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, n, 0xff, 0xd9]);
const a4 = { width: 595.28, height: 841.89 };
const letterLandscape = { width: 792, height: 612 };

describe("slideSize", () => {
  it("uses the page size", () => {
    expect(slideSize(792, 612)).toEqual({ cx: 792 * EMU_PER_POINT, cy: 612 * EMU_PER_POINT });
  });

  it("shrinks pages bigger than PowerPoint allows (56 inches), keeping the shape", () => {
    const { cx, cy } = slideSize(72 * 100, 72 * 50); // 100 × 50 inches
    expect(cx).toBe(51206400);
    expect(Math.round((cx / cy) * 100) / 100).toBe(2);
  });

  it("grows pages smaller than PowerPoint allows (1 inch)", () => {
    const { cx, cy } = slideSize(36, 36); // half an inch square
    expect(cx).toBe(914400);
    expect(cy).toBe(914400);
  });
});

describe("fitPicture", () => {
  it("fills the slide when the page is the same shape", () => {
    const slide = slideSize(a4.width, a4.height);
    expect(fitPicture(slide, a4)).toEqual({ x: 0, y: 0, cx: slide.cx, cy: slide.cy });
  });

  it("fits and centres a page of another shape", () => {
    const slide = slideSize(a4.width, a4.height); // portrait deck
    const p = fitPicture(slide, letterLandscape); // landscape page
    expect(p.cx).toBe(slide.cx);
    expect(p.cy).toBeLessThan(slide.cy);
    expect(p.x).toBe(0);
    expect(Math.abs(p.y * 2 + p.cy - slide.cy)).toBeLessThanOrEqual(1);
  });
});

describe("escapeXml", () => {
  it("escapes markup and drops characters XML can't hold", () => {
    expect(escapeXml(`Q&A <"notes"> \u0001`)).toBe("Q&amp;A &lt;&quot;notes&quot;&gt; ");
  });
});

describe("pptxParts", () => {
  const parts = pptxParts([{ jpeg: jpeg(1), ...a4 }, { jpeg: jpeg(2), ...letterLandscape }, { jpeg: jpeg(3), ...a4 }], "Week 3 & 4");
  const text = (path: string) => strFromU8(parts[path]);

  it("has every part PowerPoint needs", () => {
    for (const path of [
      "[Content_Types].xml",
      "_rels/.rels",
      "ppt/presentation.xml",
      "ppt/_rels/presentation.xml.rels",
      "ppt/slideMasters/slideMaster1.xml",
      "ppt/slideLayouts/slideLayout1.xml",
      "ppt/theme/theme1.xml",
      "ppt/slides/slide3.xml",
      "ppt/media/image3.jpeg",
    ]) {
      expect(path in parts).toBe(true);
    }
  });

  it("lists one slide per page, in order", () => {
    const ids = [...text("ppt/presentation.xml").matchAll(/<p:sldId id="(\d+)" r:id="(rId\d+)"\/>/g)].map((m) => m[2]);
    expect(ids).toEqual(["rId2", "rId3", "rId4"]);
    expect(text("ppt/_rels/presentation.xml.rels")).toContain('Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"');
    expect(text("[Content_Types].xml")).toContain('PartName="/ppt/slides/slide3.xml"');
  });

  it("sets the slide size from the first page", () => {
    const { cx, cy } = slideSize(a4.width, a4.height);
    expect(text("ppt/presentation.xml")).toContain(`<p:sldSz cx="${cx}" cy="${cy}"/>`);
  });

  it("puts each page picture on its own slide, labelled for screen readers", () => {
    expect(text("ppt/slides/slide2.xml")).toContain('name="Page 2" descr="Page 2 of the original PDF"');
    expect(text("ppt/slides/_rels/slide2.xml.rels")).toContain('Target="../media/image2.jpeg"');
    expect([...parts["ppt/media/image2.jpeg"]]).toEqual([...jpeg(2)]);
  });

  it("escapes the title", () => {
    expect(text("docProps/core.xml")).toContain("<dc:title>Week 3 &amp; 4</dc:title>");
  });

  it("refuses an empty presentation", () => {
    expect(() => pptxParts([], "x")).toThrow();
  });
});

describe("buildPptx", () => {
  it("makes a zip with [Content_Types].xml first and the pictures intact", () => {
    const zip = buildPptx([{ jpeg: jpeg(7), ...a4 }], "One page");
    expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]); // "PK"
    const files = unzipSync(zip);
    expect(Object.keys(files)[0]).toBe("[Content_Types].xml");
    expect([...files["ppt/media/image1.jpeg"]]).toEqual([...jpeg(7)]);
  });
});

describe("conversions", () => {
  it("PDFs only become PowerPoint, and only PDFs do", () => {
    expect(canConvert("pdf", "pptx")).toBe(true);
    for (const to of ["png", "jpeg", "webp", "html", "mp3"] as const) expect(canConvert("pdf", to)).toBe(false);
    for (const from of ["png", "jpeg", "heic", "html", "mp4"] as const) expect(canConvert(from, "pptx")).toBe(false);
  });

  it("the quality setting applies to the slide pictures", () => {
    expect(hasQuality("pptx")).toBe(true);
  });

  it("names the file after the PDF", () => {
    expect(outputName("Lecture 5.pdf", "pptx")).toBe("Lecture 5.pptx");
  });
});
