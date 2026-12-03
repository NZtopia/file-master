/**
 * HEIC/HEIF detection on the Convert page. HEIC, AVIF and MP4 are all ISO
 * media files (an "ftyp" box first), so these check each is recognised as
 * itself, by its contents rather than its name.
 */
import { describe, expect, it } from "vitest";
import { ftypBrands, imageKindFromBrands, inspectImage } from "../convert-image";
import { canConvert } from "../formats";
import { inspectVideo } from "../mp4";

// ---------- Tiny ISO media file builder ----------

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));

function box(type: string, ...parts: number[][]): number[] {
  const body = parts.flat();
  return [...u32(8 + body.length), ...text(type), ...body];
}
/** A "full box": version and flags before the body. */
const fullBox = (type: string, ...parts: number[][]) => box(type, [0, 0, 0, 0], ...parts);

function ftyp(major: string, ...compatible: string[]) {
  return box("ftyp", text(major), u32(0), ...compatible.map(text));
}

/** A still picture: item 1 is the primary image, with an "ispe" size property. */
function meta(width: number, height: number) {
  return fullBox(
    "meta",
    fullBox("pitm", u16(1)),
    box(
      "iprp",
      box("ipco", fullBox("ispe", u32(width), u32(height))),
      // one entry: item 1 has property 1
      fullBox("ipma", u32(1), u16(1), [1], [0x81]),
    ),
  );
}

const file = (bytes: number[], name: string) => new File([new Uint8Array(bytes)], name);

const heicPhoto = (name = "IMG_0001.HEIC") =>
  file([...ftyp("heic", "mif1", "heic", "miaf"), ...meta(4032, 3024), ...box("mdat", [1, 2, 3, 4])], name);

// ---------- Brands ----------

describe("imageKindFromBrands", () => {
  it.each([
    [["heic", "mif1", "heic"], "heic"],
    [["heix", "mif1"], "heic"],
    [["mif1", "heic"], "heic"], // generic HEIF major brand, HEIC compatible
    [["mif1", "miaf"], "heic"], // plain .heif
    [["msf1", "hevs"], "heic"], // a burst / image sequence
    [["avif", "mif1", "miaf"], "avif"], // AVIF also lists mif1, and must stay AVIF
    [["mif1", "avif"], "avif"],
    [["avis", "msf1"], "avif"],
    [["isom", "iso2", "avc1", "mp41"], null], // MP4 video
    [["mp42", "isom"], null],
    [["qt  "], null], // MOV
    [["M4A ", "isom"], null], // audio
    [[], null],
  ] as [string[], "heic" | "avif" | null][])("%j → %s", (brands, kind) => {
    expect(imageKindFromBrands(brands)).toBe(kind);
  });

  it("reads the major and compatible brands, skipping the minor version", () => {
    const bytes = new Uint8Array(ftyp("heic", "mif1", "miaf"));
    expect(ftypBrands(new DataView(bytes.buffer))).toEqual(["heic", "mif1", "miaf"]);
  });
});

// ---------- Whole files ----------

describe("inspectImage", () => {
  it("recognises a HEIC photo and reads its size", async () => {
    expect(await inspectImage(heicPhoto())).toEqual({ format: "heic", width: 4032, height: 3024 });
  });

  it("recognises a .heif file (generic HEIF brand)", async () => {
    const heif = file([...ftyp("mif1", "heic", "miaf"), ...meta(1200, 800)], "photo.heif");
    expect(await inspectImage(heif)).toEqual({ format: "heic", width: 1200, height: 800 });
  });

  it("goes by contents, not the name", async () => {
    expect(await inspectImage(heicPhoto("holiday.jpg"))).toMatchObject({ format: "heic" });
    const png = file([0x89, ...text("PNG"), 13, 10, 26, 10, ...u32(13), ...text("IHDR"), ...u32(10), ...u32(20)], "fake.heic");
    expect(await inspectImage(png)).toMatchObject({ format: "png" });
  });

  it("still recognises AVIF, even though it lists mif1 too", async () => {
    const avif = file([...ftyp("avif", "mif1", "miaf"), ...meta(640, 480)], "a.avif");
    expect(await inspectImage(avif)).toEqual({ format: "avif", width: 640, height: 480 });
  });

  it("doesn't treat an MP4 video as a picture", async () => {
    const mp4 = file([...ftyp("isom", "iso2", "mp41"), ...box("mdat", [0, 0, 0, 0])], "clip.mp4");
    expect(await inspectImage(mp4)).toBeNull();
  });

  it("rejects a HEIC with no size information (damaged or cut short)", async () => {
    expect(await inspectImage(file(ftyp("heic", "mif1"), "cut.heic"))).toBeNull();
    expect(await inspectImage(file(text("....ftypheic-but-garbage"), "broken.heic"))).toBeNull();
  });
});

describe("inspectVideo", () => {
  it("never treats a HEIC (even a burst with a movie inside) as a video", async () => {
    const burst = file([...ftyp("msf1", "hevs", "mif1"), ...meta(4032, 3024), ...box("moov", box("mvhd", u32(0)))], "burst.heic");
    expect(await inspectVideo(burst)).toBeNull();
    expect(await inspectVideo(heicPhoto())).toBeNull();
  });
});

describe("conversions", () => {
  it("HEIC becomes PNG, JPEG or WebP, but not HTML or MP3", () => {
    expect(canConvert("heic", "png")).toBe(true);
    expect(canConvert("heic", "jpeg")).toBe(true);
    expect(canConvert("heic", "webp")).toBe(true);
    expect(canConvert("heic", "html")).toBe(false);
    expect(canConvert("heic", "mp3")).toBe(false);
  });

  it("other images can still become HTML", () => {
    expect(canConvert("avif", "html")).toBe(true);
    expect(canConvert("png", "html")).toBe(true);
  });
});
