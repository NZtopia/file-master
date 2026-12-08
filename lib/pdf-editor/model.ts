/**
 * The edited document's page list, and the page operations on it. Pure
 * functions returning new lists, so undo/redo is just keeping old lists.
 */
import type { PlanPage, Quarter, SourcePage } from "./engine/core";
import type { PageSize } from "./engine/edits";

export type PageItem =
  | { key: string; src: string; index: number; rotate: Quarter; size?: PageSize }
  | { key: string; blank: { width: number; height: number }; rotate: Quarter };

export type Sources = Record<string, { pages: SourcePage[] }>;

let nextKey = 0;
export const newKey = () => `p${++nextKey}`;

/** All pages of a source, in order, unrotated. */
export function pagesOf(src: string, count: number): PageItem[] {
  return Array.from({ length: count }, (_, index) => ({ key: newKey(), src, index, rotate: 0 as Quarter }));
}

/** The page's size before the editor's rotation: its new size, or its own. */
export function baseSize(item: PageItem, sources: Sources): { width: number; height: number } {
  if ("blank" in item) return item.blank;
  if (item.size) return { width: item.size.width, height: item.size.height };
  return sources[item.src]?.pages[item.index] ?? { width: 612, height: 792 };
}

/** The page's size as shown, with the editor's rotation applied. */
export function shownSize(item: PageItem, sources: Sources): { width: number; height: number } {
  const base = baseSize(item, sources);
  return item.rotate % 2 === 1 ? { width: base.height, height: base.width } : { width: base.width, height: base.height };
}

/**
 * Where the page's original content sits on its (possibly resized) page,
 * before the editor's rotation: scaled by `s`, then moved by (x, y) points.
 */
export function contentPlacement(item: PageItem, sources: Sources): { s: number; x: number; y: number } {
  if ("blank" in item || !item.size) return { s: 1, x: 0, y: 0 };
  const own = sources[item.src]?.pages[item.index];
  if (!own) return { s: 1, x: 0, y: 0 };
  const { width: W, height: H, fit } = item.size;
  const s = fit === "scale" ? Math.min(W / own.width, H / own.height) : 1;
  return { s, x: (W - own.width * s) / 2, y: (H - own.height * s) / 2 };
}

/**
 * Gives the chosen pages a new size (as shown: a page turned on its side
 * gets it turned too), or their own size back with null.
 */
export function resize(items: PageItem[], keys: Set<string>, size: PageSize | null): PageItem[] {
  return items.map((p) => {
    if (!keys.has(p.key)) return p;
    const turned = p.rotate % 2 === 1;
    if ("blank" in p) {
      if (!size) return p;
      return { ...p, blank: turned ? { width: size.height, height: size.width } : { width: size.width, height: size.height } };
    }
    if (!size) {
      const { size: _drop, ...rest } = p;
      void _drop;
      return rest;
    }
    return { ...p, size: { fit: size.fit, ...(turned ? { width: size.height, height: size.width } : { width: size.width, height: size.height }) } };
  });
}

/** Whether two sizes are the same, to within half a point. */
export const sameSize = (a: { width: number; height: number }, b: { width: number; height: number }) =>
  Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Turns the chosen pages `turns` quarter turns clockwise (negative: anticlockwise). */
export function rotate(items: PageItem[], keys: Set<string>, turns: number): PageItem[] {
  return items.map((p) => (keys.has(p.key) ? { ...p, rotate: ((((p.rotate + turns) % 4) + 4) % 4) as Quarter } : p));
}

/** Removes the chosen pages; null if that would leave no pages. */
export function remove(items: PageItem[], keys: Set<string>): PageItem[] | null {
  const left = items.filter((p) => !keys.has(p.key));
  return left.length > 0 && left.length < items.length ? left : null;
}

/** Puts a copy of each chosen page right after it. Returns the list and the copies' keys. */
export function duplicate(items: PageItem[], keys: Set<string>): { items: PageItem[]; copies: string[] } {
  const copies: string[] = [];
  const out = items.flatMap((p) => {
    if (!keys.has(p.key)) return [p];
    const copy = { ...p, key: newKey() };
    copies.push(copy.key);
    return [p, copy];
  });
  return { items: out, copies };
}

/**
 * Moves the chosen pages, in their current order, so they sit before the
 * page now at `before` (items.length = at the end).
 */
export function move(items: PageItem[], keys: Set<string>, before: number): PageItem[] {
  const moving = items.filter((p) => keys.has(p.key));
  if (moving.length === 0) return items;
  const anchor = items.slice(before).find((p) => !keys.has(p.key)) ?? null;
  const rest = items.filter((p) => !keys.has(p.key));
  const at = anchor ? rest.indexOf(anchor) : rest.length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** Inserts pages before position `at`. */
export function insert(items: PageItem[], at: number, added: PageItem[]): PageItem[] {
  const i = Math.max(0, Math.min(items.length, at));
  return [...items.slice(0, i), ...added, ...items.slice(i)];
}

/** A blank page the size of `like` as shown (so it matches its neighbour). */
export function blankLike(like: PageItem | undefined, sources: Sources): PageItem {
  const size = like ? shownSize(like, sources) : { width: 612, height: 792 }; // US Letter
  return { key: newKey(), blank: { width: size.width, height: size.height }, rotate: 0 };
}

/** What the engine needs to build these pages. */
export function toPlan(items: PageItem[]): PlanPage[] {
  return items.map((p) =>
    "blank" in p
      ? { blank: p.blank, rotate: p.rotate }
      : { src: p.src, index: p.index, rotate: p.rotate, ...(p.size ? { edits: { size: p.size } } : {}) },
  );
}

/** Splits into groups of `size` pages (the last may be shorter). */
export function chunks<T>(items: T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** "1-3, 5, 7-8" for page numbers (1-based). */
export function describePages(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : `${sorted[i]}`);
    i = j;
  }
  return parts.join(", ");
}

/**
 * Reads a list like "1-3, 5" (1-based) into page numbers within 1..max, in
 * the order given. Null if it isn't a valid list.
 */
export function parsePages(text: string, max: number): number[] | null {
  const out: number[] = [];
  const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > max || b > max) return null;
    const step = a <= b ? 1 : -1;
    for (let n = a; n !== b + step; n += step) out.push(n);
  }
  return out;
}
