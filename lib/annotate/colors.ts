import type { AnnotationKind, ColorId } from "./types";

/** Colours for highlights, underlines and strikethroughs (they get labels in Phase 2). */
export const MARKUP_COLORS: ColorId[] = ["yellow", "green", "pink", "blue"];

/** Colours for the pen, shapes and text boxes. (Sticky notes use the soft ones.) */
export const DRAW_COLORS: ColorId[] = ["red", "blue", "black", "green", "orange", "purple"];

export const COLOR_NAMES: Record<ColorId, string> = {
  yellow: "Yellow",
  green: "Green",
  pink: "Pink",
  blue: "Blue",
  red: "Red",
  black: "Black",
  orange: "Orange",
  purple: "Purple",
};

/** Soft colours, drawn underneath text like a highlighter pen. */
const LIGHT: Record<ColorId, string> = {
  yellow: "#fde047",
  green: "#86efac",
  pink: "#f9a8d4",
  blue: "#93c5fd",
  red: "#fca5a5",
  black: "#d4d4d8",
  orange: "#fdba74",
  purple: "#d8b4fe",
};

/** Strong colours, for lines and text. */
const STRONG: Record<ColorId, string> = {
  yellow: "#ca8a04",
  green: "#16a34a",
  pink: "#db2777",
  blue: "#2563eb",
  red: "#dc2626",
  black: "#18181b",
  orange: "#ea580c",
  purple: "#7c3aed",
};

/** The colour an annotation is actually drawn in. */
export function colorHex(kind: AnnotationKind, color: ColorId): string {
  return kind === "highlight" || kind === "sticky" ? LIGHT[color] : STRONG[color];
}

/** The swatch to show for a colour choice in the toolbar. */
export function swatchHex(color: ColorId, forHighlight: boolean): string {
  return forHighlight ? LIGHT[color] : STRONG[color];
}

export function paletteFor(kind: AnnotationKind): ColorId[] {
  return kind === "highlight" || kind === "underline" || kind === "strike" || kind === "sticky"
    ? MARKUP_COLORS
    : DRAW_COLORS;
}

/** "#rrggbb" to 0..1 channels (for PDF colours). */
export function rgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
