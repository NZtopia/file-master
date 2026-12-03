/**
 * The formats the converter reads and creates, and which conversions make
 * sense: images convert to other image formats or to an HTML page, HTML
 * pages to images, MP4 videos to MP3 audio, and PDFs to PowerPoint (each
 * page becomes a picture on a slide). HEIC photos (from iPhones) become PNG,
 * JPEG or WebP only.
 */

/** Image formats that can be converted from. "heic" covers .heic and .heif files. */
export type ImageFormat = "png" | "jpeg" | "webp" | "avif" | "heic";
/** Image formats that can be created (browsers can't create AVIF or HEIC files). */
export type ImageOutputFormat = Exclude<ImageFormat, "avif" | "heic">;

/** Everything that can be converted from. */
export type SourceFormat = ImageFormat | "mp4" | "html" | "pdf";
/** Everything that can be converted to. */
export type OutputFormat = ImageOutputFormat | "html" | "mp3" | "pptx";

export const FORMATS: Record<
  SourceFormat | OutputFormat,
  { label: string; mime: string; extension: string }
> = {
  png: { label: "PNG", mime: "image/png", extension: "png" },
  jpeg: { label: "JPEG", mime: "image/jpeg", extension: "jpg" },
  webp: { label: "WebP", mime: "image/webp", extension: "webp" },
  avif: { label: "AVIF", mime: "image/avif", extension: "avif" },
  heic: { label: "HEIC", mime: "image/heic", extension: "heic" },
  html: { label: "HTML", mime: "text/html", extension: "html" },
  mp4: { label: "MP4", mime: "video/mp4", extension: "mp4" },
  mp3: { label: "MP3", mime: "audio/mpeg", extension: "mp3" },
  pdf: { label: "PDF", mime: "application/pdf", extension: "pdf" },
  pptx: {
    label: "PowerPoint",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: "pptx",
  },
};

export const OUTPUT_FORMATS: OutputFormat[] = ["png", "jpeg", "webp", "html", "mp3", "pptx"];

export function isVideo(format: SourceFormat): format is "mp4" {
  return format === "mp4";
}

/** Whether a file in one format can be converted to the other. */
export function canConvert(from: SourceFormat, to: OutputFormat): boolean {
  if (from === to) return false;
  // Videos only become MP3, and only videos do.
  if (isVideo(from) || to === "mp3") return isVideo(from) && to === "mp3";
  // PDFs only become PowerPoint, and only PDFs do.
  if (from === "pdf" || to === "pptx") return from === "pdf" && to === "pptx";
  // HEIC photos only become other images: most browsers can't show HEIC, so
  // an HTML page with the photo inside wouldn't display.
  if (from === "heic") return to !== "html";
  // Images become other images or HTML; HTML pages become images.
  return true;
}

/** Whether the quality setting applies when creating this format. */
export function hasQuality(format: OutputFormat): boolean {
  // For PowerPoint, it's the quality of the page pictures on the slides.
  return format === "jpeg" || format === "webp" || format === "pptx";
}

/** "holiday.photo.png" + "webp" → "holiday.photo.webp" */
export function outputName(originalName: string, target: OutputFormat): string {
  const dot = originalName.lastIndexOf(".");
  const base = dot > 0 ? originalName.slice(0, dot) : originalName;
  const fallback = target === "mp3" ? "audio" : target === "pptx" ? "slides" : "image";
  return `${base || fallback}.${FORMATS[target].extension}`;
}

/** A problem worth showing to the user as-is. */
export class ConversionError extends Error {}
