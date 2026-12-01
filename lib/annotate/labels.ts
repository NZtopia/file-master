import { MARKUP_COLORS } from "./colors";
import { isCustomColor, type Annotation, type NamedColor } from "./types";

/**
 * What each highlight colour means, named by the person (e.g. Yellow =
 * "Important"). Shared by every file on this device. Used for highlights,
 * underlines, strikethroughs and sticky notes.
 */
export type Labels = Record<NamedColor, string>;

export const DEFAULT_LABELS: Labels = {
  yellow: "Important",
  green: "Definition",
  pink: "Question",
  blue: "Example",
  // Pen/shape colours don't have labels; these are just their names.
  red: "Red",
  black: "Black",
  orange: "Orange",
  purple: "Purple",
};

export const MAX_LABEL_LENGTH = 30;

/** Marks whose colour carries a label. */
export function hasLabel(a: Annotation): boolean {
  return a.kind === "highlight" || a.kind === "underline" || a.kind === "strike" || a.kind === "sticky";
}

/** The label for a mark's colour, or null (marks that don't use labels, or custom colours). */
export function labelOf(a: Annotation, labels: Labels): string | null {
  if (!hasLabel(a) || isCustomColor(a.color)) return null;
  return labels[a.color] || DEFAULT_LABELS[a.color];
}

/** Cleans up a label someone typed (trimmed, not empty, not too long). */
export function cleanLabel(text: string, color: NamedColor): string {
  const t = text.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH);
  return t || DEFAULT_LABELS[color];
}

/** Keeps only the four label colours from saved data, falling back to the defaults. */
export function readLabels(saved: unknown): Labels {
  const out = { ...DEFAULT_LABELS };
  if (saved && typeof saved === "object") {
    for (const c of MARKUP_COLORS) {
      const v = (saved as Record<string, unknown>)[c];
      if (typeof v === "string") out[c] = cleanLabel(v, c);
    }
  }
  return out;
}
