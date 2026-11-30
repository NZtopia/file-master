/**
 * In-browser image conversion between PNG, JPEG and WebP.
 * Nothing is uploaded: decoding and encoding happen on the user's device.
 */

export type ImageFormat = "png" | "jpeg" | "webp";

export const FORMATS: Record<
  ImageFormat,
  { label: string; mime: string; extension: string }
> = {
  png: { label: "PNG", mime: "image/png", extension: "png" },
  jpeg: { label: "JPEG", mime: "image/jpeg", extension: "jpg" },
  webp: { label: "WebP", mime: "image/webp", extension: "webp" },
};

export const ALL_FORMATS = Object.keys(FORMATS) as ImageFormat[];

/** Image facts read from the file's header, without decoding it. */
export type ImageInfo = { format: ImageFormat; width: number; height: number };

/**
 * Upper limit on image size. Decoding needs about 4 bytes per pixel and the
 * canvas needs as much again, so 50 MP is roughly 400 MB of memory.
 */
const MAX_PIXELS = 50_000_000;

/** Quality range for the lossy formats (JPEG and WebP), as a percentage. */
export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;
export const DEFAULT_QUALITY = 92;

/** Whether the format discards detail, so quality applies to it. */
export function isLossy(format: ImageFormat): boolean {
  return format !== "png";
}

/** A problem worth showing to the user as-is. */
export class ConversionError extends Error {}

export function formatDimensions(width: number, height: number): string {
  return `${width.toLocaleString()} × ${height.toLocaleString()}`;
}

async function readBytes(file: File, start: number, length: number) {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

const ascii = (view: DataView, start: number, length: number) =>
  view.byteLength < start + length
    ? ""
    : String.fromCharCode(
        ...new Uint8Array(view.buffer, view.byteOffset + start, length),
      );

/**
 * Works out the real format and the pixel size from the file's header.
 * Returns null for anything that isn't a readable PNG, JPEG or WebP,
 * including a renamed non-image or a file whose header is damaged.
 */
export async function inspectImage(file: File): Promise<ImageInfo | null> {
  const head = await readBytes(file, 0, 32);
  const byte = (i: number) => (i < head.byteLength ? head.getUint8(i) : -1);

  // PNG: 8-byte signature, then the IHDR chunk holding width and height.
  if (byte(0) === 0x89 && ascii(head, 1, 3) === "PNG" && ascii(head, 12, 4) === "IHDR") {
    if (head.byteLength < 24) return null;
    return checked("png", head.getUint32(16), head.getUint32(20));
  }

  // JPEG: starts with an SOI marker; the size is in the first SOF segment.
  if (byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff) {
    const size = await jpegSize(file);
    return size && checked("jpeg", size.width, size.height);
  }

  // WebP: a RIFF container whose first chunk says which flavour it is.
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP") {
    const chunk = ascii(head, 12, 4);
    if (head.byteLength < 30) return null;
    if (chunk === "VP8 " && byte(23) === 0x9d && byte(24) === 0x01 && byte(25) === 0x2a) {
      return checked(
        "webp",
        head.getUint16(26, true) & 0x3fff,
        head.getUint16(28, true) & 0x3fff,
      );
    }
    if (chunk === "VP8L" && byte(20) === 0x2f) {
      const bits = head.getUint32(21, true);
      return checked("webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (chunk === "VP8X") {
      const u24 = (i: number) => byte(i) | (byte(i + 1) << 8) | (byte(i + 2) << 16);
      return checked("webp", u24(24) + 1, u24(27) + 1);
    }
    return null;
  }

  return null;
}

function checked(format: ImageFormat, width: number, height: number): ImageInfo | null {
  return width > 0 && height > 0 ? { format, width, height } : null;
}

/** Walks the JPEG's segments until it finds the frame header (SOFn). */
async function jpegSize(file: File) {
  let offset = 2;
  // Bounded so a damaged file can't keep us looping.
  for (let steps = 0; steps < 10_000 && offset + 4 <= file.size; steps++) {
    const view = await readBytes(file, offset, 9);
    if (view.byteLength < 4) return null;
    if (view.getUint8(0) !== 0xff) {
      offset++; // stray byte between segments; decoders skip these too
      continue;
    }
    const marker = view.getUint8(1);
    if (marker === 0xff) {
      offset++; // fill byte before a marker
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2; // markers with no length field
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // ended before a frame header
    const isFrameHeader =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      if (view.byteLength < 9) return null;
      return { height: view.getUint16(5), width: view.getUint16(7) };
    }
    const length = view.getUint16(2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

/** Throws a user-facing error if the image is too big to convert at all. */
export function assertNotTooLarge({ width, height }: { width: number; height: number }) {
  if (width * height > MAX_PIXELS) {
    const megapixels = Math.round((width * height) / 1_000_000);
    throw new ConversionError(
      `This image is ${formatDimensions(width, height)} pixels (${megapixels} megapixels), which is too large to convert in the browser. The limit is ${MAX_PIXELS / 1_000_000} megapixels; try a smaller copy.`,
    );
  }
}

function tooLargeForDevice(width: number, height: number) {
  return new ConversionError(
    `This image (${formatDimensions(width, height)} pixels) is too large for this device to convert. Try a smaller copy, or convert it on a computer.`,
  );
}

/** The formats a file of this format can be converted to. */
export function targetsFor(format: ImageFormat): ImageFormat[] {
  return ALL_FORMATS.filter((f) => f !== format);
}

/** "holiday.photo.png" + "webp" → "holiday.photo.webp" */
export function outputName(originalName: string, target: ImageFormat): string {
  const dot = originalName.lastIndexOf(".");
  const base = dot > 0 ? originalName.slice(0, dot) : originalName;
  return `${base || "image"}.${FORMATS[target].extension}`;
}

/**
 * Makes a canvas of the given size and checks it actually works. Some
 * browsers (notably Safari on iPhone and iPad, at about 16.7 MP) cap canvas
 * size, and past the cap they fail silently instead of throwing.
 */
function createWorkingCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    ctx.fillStyle = "#000";
    ctx.fillRect(width - 1, height - 1, 1, 1);
    const alpha = ctx.getImageData(width - 1, height - 1, 1, 1).data[3];
    ctx.clearRect(width - 1, height - 1, 1, 1);
    return alpha === 255 ? { canvas, ctx } : null;
  } catch {
    return null;
  }
}

export async function convertImage(
  file: File,
  info: ImageInfo,
  target: ImageFormat,
  /** Percentage, used only for JPEG and WebP. Clamped to the allowed range. */
  quality: number = DEFAULT_QUALITY,
): Promise<Blob> {
  const safeQuality = Number.isFinite(quality)
    ? Math.min(MAX_QUALITY, Math.max(MIN_QUALITY, Math.round(quality)))
    : DEFAULT_QUALITY;

  // Check size from the header before decoding, so an oversized image is
  // refused before it can use up the device's memory.
  assertNotTooLarge(info);

  // Probe the canvas before decoding, too, so a device that can't hold an
  // image this big says so without first decoding it.
  let surface = createWorkingCanvas(info.width, info.height);
  if (!surface) throw tooLargeForDevice(info.width, info.height);

  let bitmap: ImageBitmap;
  try {
    // Applies EXIF orientation, so phone photos come out the right way up.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ConversionError(
      "We couldn't read this image. It may be damaged or only partly downloaded.",
    );
  }

  try {
    const { width, height } = bitmap;
    // Backstop in case the header lied about the size.
    assertNotTooLarge({ width, height });

    // A rotated photo decodes with width and height swapped, so it needs
    // a canvas of the other shape. Free the first one before making it.
    if (surface.canvas.width !== width || surface.canvas.height !== height) {
      surface.canvas.width = 0;
      surface = createWorkingCanvas(width, height);
      if (!surface) throw tooLargeForDevice(width, height);
    }
    const { canvas, ctx } = surface;

    if (target === "jpeg") {
      // JPEG has no transparency; without this, see-through areas turn black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0);

    const { mime, label } = FORMATS[target];
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, isLossy(target) ? safeQuality / 100 : undefined),
    );

    // No file at all means the browser ran out of room for this image.
    if (!blob) throw tooLargeForDevice(width, height);
    // Browsers that can't encode a format silently fall back to PNG,
    // so check what we actually got before offering it as a download.
    if (blob.type !== mime) {
      throw new ConversionError(
        `Your browser can't create ${label} files. Try Chrome, Edge or Firefox.`,
      );
    }
    return blob;
  } finally {
    bitmap.close();
  }
}
