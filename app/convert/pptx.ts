/**
 * Builds a PowerPoint (.pptx) file where each slide is one picture.
 * A .pptx is a zip of XML files; this writes the smallest set PowerPoint,
 * Keynote, Google Slides and LibreOffice open without complaint.
 * Pure functions: no DOM, so it runs in a worker and in tests.
 */
import { strToU8, zipSync, type Zippable } from "fflate";

/** One slide: a JPEG picture and the size of the page it came from, in points (1/72 inch). */
export type SlidePicture = {
  jpeg: Uint8Array;
  /** Page size in points. */
  width: number;
  height: number;
};

/** EMUs ("English Metric Units") per point: PowerPoint measures in these. */
const EMU_PER_POINT = 12700;
/** PowerPoint only allows slides between 1 and 56 inches on each side. */
const MIN_SIDE = 914400;
const MAX_SIDE = 51206400;

const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`;

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Characters XML 1.0 doesn't allow at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");
}

/**
 * The slide size for a page (in EMUs), kept within PowerPoint's limits
 * without changing its shape (as far as the limits allow).
 */
export function slideSize(widthPt: number, heightPt: number): { cx: number; cy: number } {
  let cx = Math.max(1, widthPt) * EMU_PER_POINT;
  let cy = Math.max(1, heightPt) * EMU_PER_POINT;
  const down = Math.min(1, MAX_SIDE / cx, MAX_SIDE / cy);
  cx *= down;
  cy *= down;
  const up = Math.max(1, MIN_SIDE / cx, MIN_SIDE / cy);
  cx = Math.min(MAX_SIDE, cx * up);
  cy = Math.min(MAX_SIDE, cy * up);
  return { cx: Math.round(cx), cy: Math.round(cy) };
}

/** Where a picture goes on the slide: as big as fits, keeping its shape, centred. */
export function fitPicture(
  slide: { cx: number; cy: number },
  page: { width: number; height: number },
): { x: number; y: number; cx: number; cy: number } {
  const k = Math.min(slide.cx / page.width, slide.cy / page.height);
  const cx = Math.round(page.width * k);
  const cy = Math.round(page.height * k);
  return { x: Math.round((slide.cx - cx) / 2), y: Math.round((slide.cy - cy) / 2), cx, cy };
}

const relationships = (rels: [string, string, string][]) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join("")}</Relationships>`;

/** An empty shape tree: every slide, layout and master starts with one. */
const EMPTY_TREE =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

function slideXml(n: number, place: { x: number; y: number; cx: number; cy: number }): string {
  return (
    `${XML}<p:sld ${NS}><p:cSld><p:spTree>${EMPTY_TREE}` +
    `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${n}" descr="Page ${n} of the original PDF"/>` +
    '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
    `<p:spPr><a:xfrm><a:off x="${place.x}" y="${place.y}"/><a:ext cx="${place.cx}" cy="${place.cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>' +
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"
  );
}

const THEME =
  `${XML}<a:theme xmlns:a="${NS_A}" name="Office Theme"><a:themeElements>` +
  '<a:clrScheme name="Office">' +
  '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>' +
  '<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>' +
  '<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>' +
  '<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>' +
  "</a:clrScheme>" +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office"><a:fillStyleLst>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  "</a:fillStyleLst><a:lnStyleLst>" +
  '<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
  '<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
  '<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
  "</a:lnStyleLst><a:effectStyleLst>" +
  "<a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>" +
  "</a:effectStyleLst><a:bgFillStyleLst>" +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  "</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>";

const MASTER =
  `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>` +
  `<p:spTree>${EMPTY_TREE}</p:spTree></p:cSld>` +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
  "<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>";

const LAYOUT =
  `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld>` +
  "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>";

/**
 * All the files inside the .pptx. Slide size comes from the first page;
 * pages of another shape are fitted and centred on white.
 */
export function pptxParts(slides: SlidePicture[], title: string, now = new Date()): Record<string, Uint8Array> {
  if (slides.length === 0) throw new Error("A presentation needs at least one slide");
  const size = slideSize(slides[0].width, slides[0].height);
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, text: string) => (files[path] = strToU8(text));
  const n = slides.length;
  const range = (f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i + 1)).join("");

  put(
    "[Content_Types].xml",
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>' +
      '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>' +
      '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      range((i) => `<Override PartName="/ppt/slides/slide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`) +
      "</Types>",
  );

  put(
    "_rels/.rels",
    relationships([
      ["rId1", `${REL}/officeDocument`, "ppt/presentation.xml"],
      ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
      ["rId3", `${REL}/extended-properties`, "docProps/app.xml"],
    ]),
  );

  const stamp = now.toISOString().replace(/\.\d+Z$/, "Z");
  put(
    "docProps/core.xml",
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${escapeXml(title)}</dc:title><dc:creator>filekoi</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
      "</cp:coreProperties>",
  );
  put(
    "docProps/app.xml",
    `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>filekoi</Application><Slides>${n}</Slides></Properties>`,
  );

  // Relationship ids in presentation.xml: rId1 master, rId2… slides, then the rest.
  const after = n + 2;
  put(
    "ppt/presentation.xml",
    `${XML}<p:presentation ${NS} saveSubsetFonts="1">` +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      `<p:sldIdLst>${range((i) => `<p:sldId id="${255 + i}" r:id="rId${i + 1}"/>`)}</p:sldIdLst>` +
      `<p:sldSz cx="${size.cx}" cy="${size.cy}"/><p:notesSz cx="6858000" cy="9144000"/>` +
      "</p:presentation>",
  );
  put(
    "ppt/_rels/presentation.xml.rels",
    relationships([
      ["rId1", `${REL}/slideMaster`, "slideMasters/slideMaster1.xml"],
      ...slides.map((_, i): [string, string, string] => [`rId${i + 2}`, `${REL}/slide`, `slides/slide${i + 1}.xml`]),
      [`rId${after}`, `${REL}/presProps`, "presProps.xml"],
      [`rId${after + 1}`, `${REL}/viewProps`, "viewProps.xml"],
      [`rId${after + 2}`, `${REL}/theme`, "theme/theme1.xml"],
      [`rId${after + 3}`, `${REL}/tableStyles`, "tableStyles.xml"],
    ]),
  );
  put("ppt/presProps.xml", `${XML}<p:presentationPr ${NS}/>`);
  put("ppt/viewProps.xml", `${XML}<p:viewPr ${NS}/>`);
  put("ppt/tableStyles.xml", `${XML}<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  put("ppt/theme/theme1.xml", THEME);
  put("ppt/slideMasters/slideMaster1.xml", MASTER);
  put(
    "ppt/slideMasters/_rels/slideMaster1.xml.rels",
    relationships([
      ["rId1", `${REL}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
      ["rId2", `${REL}/theme`, "../theme/theme1.xml"],
    ]),
  );
  put("ppt/slideLayouts/slideLayout1.xml", LAYOUT);
  put("ppt/slideLayouts/_rels/slideLayout1.xml.rels", relationships([["rId1", `${REL}/slideMaster`, "../slideMasters/slideMaster1.xml"]]));

  slides.forEach((s, i) => {
    const k = i + 1;
    put(`ppt/slides/slide${k}.xml`, slideXml(k, fitPicture(size, s)));
    put(
      `ppt/slides/_rels/slide${k}.xml.rels`,
      relationships([
        ["rId1", `${REL}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
        ["rId2", `${REL}/image`, `../media/image${k}.jpeg`],
      ]),
    );
    files[`ppt/media/image${k}.jpeg`] = s.jpeg;
  });
  return files;
}

/** The finished .pptx bytes. Pictures are stored as they are (JPEG doesn't compress further). */
export function buildPptx(slides: SlidePicture[], title: string, now = new Date()): Uint8Array {
  const parts = pptxParts(slides, title, now);
  const zippable: Zippable = {};
  for (const [path, data] of Object.entries(parts)) {
    zippable[path] = [data, { level: path.startsWith("ppt/media/") ? 0 : 6 }];
  }
  return zipSync(zippable);
}
