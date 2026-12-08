import type { Quarter, Rect } from "./engine/core";

/** CSS points → pixels at 100% zoom (a PDF point is 1/72 inch, a CSS pixel 1/96). */
export const PX_PER_POINT = 96 / 72;

/**
 * CSS transform that turns a box laid out in the page's own orientation
 * (width × height) by `q` quarter turns clockwise, keeping it in the
 * top-left corner. Used to line text and highlights up with a rotated page.
 */
export function quarterTransform(q: Quarter, width: number, height: number): string {
  switch (q) {
    case 1:
      return `translate(${height}px, 0) rotate(90deg)`;
    case 2:
      return `translate(${width}px, ${height}px) rotate(180deg)`;
    case 3:
      return `translate(0, ${width}px) rotate(270deg)`;
    default:
      return "none";
  }
}

/** A rect in a page of size w × h, after turning the page `q` quarter turns clockwise. */
export function turnRect(r: Rect, q: Quarter, w: number, h: number): Rect {
  switch (q) {
    case 1:
      return { x: h - r.y - r.h, y: r.x, w: r.h, h: r.w };
    case 2:
      return { x: w - r.x - r.w, y: h - r.y - r.h, w: r.w, h: r.h };
    case 3:
      return { x: r.y, y: w - r.x - r.w, w: r.h, h: r.w };
    default:
      return r;
  }
}

/** Largest scale (pixels per point) that keeps a page under `maxPixels`. */
export function cappedScale(width: number, height: number, scale: number, maxPixels = 16_000_000): number {
  const pixels = width * height * scale * scale;
  return pixels > maxPixels ? Math.sqrt(maxPixels / (width * height)) : scale;
}
