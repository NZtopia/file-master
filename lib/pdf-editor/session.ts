/**
 * The PDF editor's state and actions. Kept outside React (read with
 * useStore) so the viewer, thumbnails and toolbar always agree.
 */
import { createStore } from "@/lib/image/sessionStore";
import type { Bookmark, SourcePage } from "./engine/core";
import { engine, EngineError } from "./engine/client";
import { insert, newKey, pagesOf, resize, sameSize, shownSize, type PageItem } from "./model";

export type Source = {
  id: string;
  name: string;
  file: File;
  pages: SourcePage[];
  bookmarks: Bookmark[];
  title: string | null;
  encrypted: boolean;
  /** Kept in memory only, never saved to the device. */
  password?: string;
};

export type Zoom = number | "fit-width" | "fit-page";

/** A file waiting for its password, and what to do with it once open. */
export type PasswordPrompt = { file: File; wrong: boolean; then: { kind: "open" } | { kind: "insert"; at: number } };

/** A short message in the status line, with an optional action ("Undo"…). */
export type Toast = { message: string; action?: { label: string; run: () => void } };

export type EditorState = {
  status: "empty" | "opening" | "ready";
  /** A problem to show (opening, saving…), or null. */
  notice: string | null;
  toast: Toast | null;
  password: PasswordPrompt | null;
  sources: Record<string, Source>;
  /** The first file opened: the name used when saving. */
  name: string;
  pages: PageItem[];
  past: PageItem[][];
  future: PageItem[][];
  /** Chosen pages, by key. */
  selected: string[];
  /** Page index shown in the middle of the viewer. */
  current: number;
  zoom: Zoom;
  /** Saved since the last change (nothing to lose). */
  clean: boolean;
};

const INITIAL: EditorState = {
  status: "empty",
  notice: null,
  toast: null,
  password: null,
  sources: {},
  name: "document.pdf",
  pages: [],
  past: [],
  future: [],
  selected: [],
  current: 0,
  zoom: "fit-width",
  clean: true,
};

export const editor = createStore<EditorState>(INITIAL);

const HISTORY_LIMIT = 200;
let nextSource = 0;

/** Turns an engine failure into a message for the person. */
export function messageFor(err: unknown): string {
  if (err instanceof EngineError) return err.message;
  return "Something went wrong. Please try again.";
}

async function openSource(file: File, password?: string): Promise<Source> {
  const id = `s${++nextSource}-${Date.now().toString(36)}`;
  const r = await engine.open(id, file, password);
  return { id, name: file.name, file, password, ...r };
}

/** Opens a PDF as the document to edit (replacing any open one). */
export async function openFile(file: File, password?: string): Promise<void> {
  editor.set((s) => ({ ...s, status: "opening", notice: null, password: null }));
  try {
    const source = await openSource(file, password);
    await closeAll();
    editor.set({
      ...INITIAL,
      status: "ready",
      sources: { [source.id]: source },
      name: file.name,
      pages: pagesOf(source.id, source.pages.length),
    });
  } catch (err) {
    const needs = err instanceof EngineError && (err.code === "password-required" || err.code === "wrong-password");
    editor.set((s) => ({
      ...s,
      status: s.pages.length ? "ready" : "empty",
      notice: needs ? null : messageFor(err),
      password: needs ? { file, wrong: err.code === "wrong-password", then: { kind: "open" } } : null,
    }));
  }
}

/** Adds every page of another PDF before position `at`. */
export async function insertFile(file: File, at: number, password?: string): Promise<void> {
  editor.set((s) => ({ ...s, notice: null, password: null }));
  try {
    const source = await openSource(file, password);
    const added = pagesOf(source.id, source.pages.length);
    editor.set((s) => ({ ...s, sources: { ...s.sources, [source.id]: source } }));
    change((pages) => insert(pages, at, added), added.map((p) => p.key));
    offerToMatch(added.map((p) => p.key));
  } catch (err) {
    const needs = err instanceof EngineError && (err.code === "password-required" || err.code === "wrong-password");
    editor.set((s) => ({
      ...s,
      notice: needs ? null : messageFor(err),
      password: needs ? { file, wrong: err.code === "wrong-password", then: { kind: "insert", at } } : null,
    }));
  }
}

/**
 * If newly added pages are a different size from the page before them (or
 * after, at the start), offers to make them that size.
 */
function offerToMatch(keys: string[]): void {
  const s = editor.get();
  const added = new Set(keys);
  const first = s.pages.findIndex((p) => added.has(p.key));
  const neighbourAt = first > 0 ? first - 1 : s.pages.findIndex((p, i) => i > first && !added.has(p.key));
  const neighbour = s.pages[neighbourAt];
  if (!neighbour) return;
  const target = shownSize(neighbour, s.sources);
  const differ = s.pages.some((p) => added.has(p.key) && !sameSize(shownSize(p, s.sources), target));
  if (!differ) return;
  showToast({
    message: `The new pages are a different size from page ${neighbourAt + 1}.`,
    action: {
      label: "Make them match",
      run: () => change((pages) => resize(pages, added, { width: target.width, height: target.height, fit: "scale" })),
    },
  });
}

export const showToast = (toast: Toast) => editor.set((s) => ({ ...s, toast }));
export const dismissToast = () => editor.set((s) => (s.toast ? { ...s, toast: null } : s));

/** Answers the password prompt. */
export function submitPassword(password: string): void {
  const p = editor.get().password;
  if (!p) return;
  if (p.then.kind === "open") void openFile(p.file, password);
  else void insertFile(p.file, p.then.at, password);
}

export function cancelPassword(): void {
  editor.set((s) => ({ ...s, password: null }));
}

/** Applies a page change as one undoable step, choosing `select` afterwards. */
export function change(update: (pages: PageItem[]) => PageItem[] | null, select?: string[]): boolean {
  const s = editor.get();
  const next = update(s.pages);
  if (!next || next === s.pages) return false;
  const keys = new Set(next.map((p) => p.key));
  editor.set({
    ...s,
    pages: next,
    past: [...s.past, s.pages].slice(-HISTORY_LIMIT),
    future: [],
    selected: (select ?? s.selected).filter((k) => keys.has(k)),
    clean: false,
  });
  return true;
}

function step(from: "past" | "future") {
  const s = editor.get();
  const stack = s[from];
  if (stack.length === 0) return;
  const pages = stack[stack.length - 1];
  const keys = new Set(pages.map((p) => p.key));
  editor.set({
    ...s,
    pages,
    past: from === "past" ? s.past.slice(0, -1) : [...s.past, s.pages],
    future: from === "future" ? s.future.slice(0, -1) : [...s.future, s.pages],
    selected: s.selected.filter((k) => keys.has(k)),
    current: Math.min(s.current, pages.length - 1),
    clean: false,
  });
}

export const undo = () => step("past");
export const redo = () => step("future");

/** Click on a page: plain picks it alone, Ctrl/Cmd adds or removes it, Shift picks a range. */
export function select(key: string, how: { toggle?: boolean; range?: boolean } = {}): void {
  editor.set((s) => {
    if (how.range && s.selected.length > 0) {
      const from = s.pages.findIndex((p) => p.key === s.selected[s.selected.length - 1]);
      const to = s.pages.findIndex((p) => p.key === key);
      const [a, b] = from < to ? [from, to] : [to, from];
      const range = s.pages.slice(a, b + 1).map((p) => p.key);
      return { ...s, selected: [...new Set([...s.selected, ...range])] };
    }
    if (how.toggle) {
      return {
        ...s,
        selected: s.selected.includes(key) ? s.selected.filter((k) => k !== key) : [...s.selected, key],
      };
    }
    return { ...s, selected: [key] };
  });
}

export const selectAll = () => editor.set((s) => ({ ...s, selected: s.pages.map((p) => p.key) }));
export const clearSelection = () => editor.set((s) => (s.selected.length ? { ...s, selected: [] } : s));
export const setCurrent = (current: number) => editor.set((s) => (s.current === current ? s : { ...s, current }));
export const setZoom = (zoom: Zoom) => editor.set((s) => ({ ...s, zoom }));
export const setNotice = (notice: string | null) => editor.set((s) => ({ ...s, notice }));
export const markSaved = () => editor.set((s) => ({ ...s, clean: true }));

/** The chosen pages, or the current page if none is chosen. */
export function targetKeys(s: EditorState = editor.get()): Set<string> {
  if (s.selected.length > 0) return new Set(s.selected);
  const current = s.pages[s.current];
  return new Set(current ? [current.key] : []);
}

async function closeAll(): Promise<void> {
  const ids = Object.keys(editor.get().sources);
  await Promise.all(ids.map((id) => engine.close(id).catch(() => {})));
}

/** Closes the document (after the person has confirmed, if there were changes). */
export async function closeDocument(): Promise<void> {
  await closeAll();
  editor.set(INITIAL);
}

/** Restores a saved session: sources are reopened from their stored files. */
export async function restore(saved: {
  name: string;
  sources: { id: string; name: string; file: File }[];
  pages: PageItem[];
}): Promise<boolean> {
  editor.set((s) => ({ ...s, status: "opening" }));
  const opened: Record<string, Source> = {};
  try {
    for (const src of saved.sources) {
      const r = await engine.open(src.id, src.file);
      opened[src.id] = { id: src.id, name: src.name, file: src.file, ...r };
    }
  } catch {
    // A file needs a password (never stored) or can't be read: start fresh.
    await Promise.all(Object.keys(opened).map((id) => engine.close(id).catch(() => {})));
    editor.set(INITIAL);
    return false;
  }
  const valid = saved.pages.filter((p) => "blank" in p || (opened[p.src] && p.index < opened[p.src].pages.length));
  if (valid.length === 0) {
    editor.set(INITIAL);
    return false;
  }
  editor.set({
    ...INITIAL,
    status: "ready",
    sources: opened,
    name: saved.name,
    // Fresh keys, so they can't clash with pages added from now on.
    pages: valid.map((p) => ({ ...p, key: newKey() })),
    clean: false,
  });
  return true;
}
