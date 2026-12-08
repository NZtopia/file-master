/**
 * Find in the document. Each source page is searched once per query;
 * results follow the pages when they're moved, rotated or deleted.
 */
import { createStore } from "@/lib/image/sessionStore";
import type { Rect } from "./engine/core";
import { engine } from "./engine/client";
import { editor } from "./session";

export type Hit = { key: string; position: number; rects: Rect[] };

export type SearchState = {
  open: boolean;
  query: string;
  /** Matches per source page, "src:index" → one list of boxes per match. */
  found: Record<string, Rect[][]>;
  searching: boolean;
  /** Which hit is selected (index into hits()). */
  active: number;
};

export const search = createStore<SearchState>({ open: false, query: "", found: {}, searching: false, active: 0 });

let run = 0;

export const pageId = (src: string, index: number) => `${src}:${index}`;

/** Every match, in document order. */
export function hits(): Hit[] {
  const { found } = search.get();
  const out: Hit[] = [];
  editor.get().pages.forEach((p, position) => {
    if ("blank" in p) return;
    for (const rects of found[pageId(p.src, p.index)] ?? []) out.push({ key: p.key, position, rects });
  });
  return out;
}

/** Searches every page for `query` (empty clears). */
export async function find(query: string): Promise<void> {
  const mine = ++run;
  search.set((s) => ({ ...s, query, found: {}, active: 0, searching: query.trim() !== "" }));
  if (!query.trim()) return;
  const seen = new Set<string>();
  for (const p of editor.get().pages) {
    if ("blank" in p) continue;
    const id = pageId(p.src, p.index);
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      const rects = await engine.search(p.src, p.index, query);
      if (run !== mine) return;
      if (rects.length) search.set((s) => ({ ...s, found: { ...s.found, [id]: rects } }));
    } catch {
      // A page that can't be searched is skipped.
    }
  }
  if (run === mine) search.set((s) => ({ ...s, searching: false }));
}

export function stepHit(by: number): Hit | null {
  const all = hits();
  if (all.length === 0) return null;
  const active = (((search.get().active + by) % all.length) + all.length) % all.length;
  search.set((s) => ({ ...s, active }));
  return all[active];
}

export function openSearch(): void {
  search.set((s) => ({ ...s, open: true }));
}

export function closeSearch(): void {
  run++;
  search.set({ open: false, query: "", found: {}, searching: false, active: 0 });
}
