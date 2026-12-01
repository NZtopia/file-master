import { isCustomColor, type AnnotationKind, type ColorId, type CustomColor, type NamedColor } from "./types";

/** Colours for highlights, underlines, strikethroughs and sticky notes (they have labels). */
export const MARKUP_COLORS: NamedColor[] = ["yellow", "green", "pink", "blue"];

/** Colours for the pen, shapes and text boxes. */
export const DRAW_COLORS: NamedColor[] = ["red", "blue", "black", "green", "orange", "purple"];

export const COLOR_NAMES: Record<NamedColor, string> = {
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
const LIGHT: Record<NamedColor, string> = {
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
const STRONG: Record<NamedColor, string> = {
  yellow: "#ca8a04",
  green: "#16a34a",
  pink: "#db2777",
  blue: "#2563eb",
  red: "#dc2626",
  black: "#18181b",
  orange: "#ea580c",
  purple: "#7c3aed",
};

/** Extra highlighter-style colours offered under "More colours". */
export const MORE_SOFT: { hex: CustomColor; name: string }[] = [
  { hex: "#fef08a", name: "Lemon" },
  { hex: "#fcd34d", name: "Amber" },
  { hex: "#fdba74", name: "Orange" },
  { hex: "#fca5a5", name: "Salmon" },
  { hex: "#fda4af", name: "Rose" },
  { hex: "#f0abfc", name: "Orchid" },
  { hex: "#d8b4fe", name: "Lavender" },
  { hex: "#a5b4fc", name: "Periwinkle" },
  { hex: "#7dd3fc", name: "Sky" },
  { hex: "#67e8f9", name: "Aqua" },
  { hex: "#5eead4", name: "Teal" },
  { hex: "#a7f3d0", name: "Mint" },
  { hex: "#bef264", name: "Lime" },
  { hex: "#d6d3d1", name: "Stone" },
  { hex: "#d4d4d8", name: "Grey" },
  { hex: "#e7c9a9", name: "Sand" },
];

/** Extra strong colours (pen, shapes, text, underline) offered under "More colours". */
export const MORE_STRONG: { hex: CustomColor; name: string }[] = [
  { hex: "#b91c1c", name: "Dark red" },
  { hex: "#e11d48", name: "Rose" },
  { hex: "#db2777", name: "Pink" },
  { hex: "#c026d3", name: "Magenta" },
  { hex: "#4f46e5", name: "Indigo" },
  { hex: "#1e3a8a", name: "Navy" },
  { hex: "#0284c7", name: "Sky blue" },
  { hex: "#0891b2", name: "Cyan" },
  { hex: "#0d9488", name: "Teal" },
  { hex: "#65a30d", name: "Lime" },
  { hex: "#166534", name: "Forest" },
  { hex: "#ca8a04", name: "Mustard" },
  { hex: "#92400e", name: "Brown" },
  { hex: "#71717a", name: "Grey" },
  { hex: "#3f3f46", name: "Charcoal" },
  { hex: "#ffffff", name: "White" },
];

/** A readable name for any colour ("Pink", or "Custom colour #12ab34"). */
export function colorName(c: ColorId): string {
  if (isCustomColor(c)) {
    const preset = [...MORE_SOFT, ...MORE_STRONG].find((p) => p.hex.toLowerCase() === c.toLowerCase());
    return preset ? preset.name : `Custom colour ${c.toUpperCase()}`;
  }
  return COLOR_NAMES[c];
}

const SOFT_KINDS = new Set<AnnotationKind>(["highlight", "sticky"]);

/**
 * The colour an annotation is actually drawn in. Named colours come in a
 * soft (highlighter) and a strong (ink) version; custom colours are used
 * exactly as picked.
 */
export function colorHex(kind: AnnotationKind, color: ColorId): string {
  if (isCustomColor(color)) return color;
  return SOFT_KINDS.has(kind) ? LIGHT[color] : STRONG[color];
}

/** The swatch to show for a colour choice in the toolbar. */
export function swatchHex(color: ColorId, forHighlight: boolean): string {
  if (isCustomColor(color)) return color;
  return forHighlight ? LIGHT[color] : STRONG[color];
}

/** The border of a sticky note: a darker version of its colour. */
export function edgeHex(color: ColorId): string {
  if (!isCustomColor(color)) return STRONG[color];
  const [r, g, b] = rgb01(color);
  const d = (v: number) => Math.round(v * 255 * 0.55).toString(16).padStart(2, "0");
  return `#${d(r)}${d(g)}${d(b)}`;
}

export function paletteFor(kind: AnnotationKind): NamedColor[] {
  return kind === "highlight" || kind === "underline" || kind === "strike" || kind === "sticky"
    ? MARKUP_COLORS
    : DRAW_COLORS;
}

/** "#rrggbb" to 0..1 channels (for PDF colours). */
export function rgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
