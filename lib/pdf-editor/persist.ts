/**
 * Keeps the PDF editor's work on this device (IndexedDB), so a refresh or a
 * closed tab doesn't lose it. Stores the opened files and the page list;
 * passwords are never stored (a protected file simply isn't restored).
 */
import type { PageItem } from "./model";
import { editor, restore, type EditorState } from "./session";

const DB = "filemaster-pdf-editor";
const FILES = "files";
const WORK = "work";
const WORK_KEY = "current";
const SAVE_DELAY_MS = 600;

type SavedWork = { name: string; sourceIds: string[]; pages: PageItem[] };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("unavailable"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(FILES);
      req.result.createObjectStore(WORK);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let storedFiles = new Set<string>();
let started = false;

async function save(s: EditorState): Promise<void> {
  try {
    if (s.status !== "ready") return;
    const ids = Object.keys(s.sources);
    // A password-protected file can't be reopened without its password, which we don't keep.
    if (ids.some((id) => s.sources[id].encrypted)) {
      await clearSaved();
      return;
    }
    for (const id of ids) {
      if (storedFiles.has(id)) continue;
      const src = s.sources[id];
      await run(FILES, "readwrite", (st) => st.put({ name: src.name, file: src.file }, id));
      storedFiles.add(id);
    }
    const work: SavedWork = { name: s.name, sourceIds: ids, pages: s.pages };
    await run(WORK, "readwrite", (st) => st.put(work, WORK_KEY));
    // Forget files no longer used.
    const keys = ((await run(FILES, "readonly", (st) => st.getAllKeys())) ?? []) as string[];
    for (const key of keys) {
      if (!ids.includes(key)) {
        await run(FILES, "readwrite", (st) => st.delete(key));
        storedFiles.delete(key);
      }
    }
  } catch {
    // Storage full or unavailable: the editor still works, it just won't be remembered.
  }
}

/** Starts saving changes as they happen. */
export function startAutosave(): void {
  if (started) return;
  started = true;
  let last = editor.get();
  editor.subscribe(() => {
    const s = editor.get();
    const changed = s.pages !== last.pages || s.sources !== last.sources || s.status !== last.status;
    last = s;
    if (!changed) return;
    clearTimeout(timer);
    if (s.status === "empty") {
      void clearSaved();
      return;
    }
    timer = setTimeout(() => void save(editor.get()), SAVE_DELAY_MS);
  });
}

/** Brings back the last session, if there is one. */
export async function restoreSaved(): Promise<boolean> {
  try {
    const work = (await run(WORK, "readonly", (st) => st.get(WORK_KEY))) as SavedWork | undefined;
    if (!work?.sourceIds?.length || !Array.isArray(work.pages)) return false;
    const sources = [];
    for (const id of work.sourceIds) {
      const f = (await run(FILES, "readonly", (st) => st.get(id))) as { name: string; file: Blob } | undefined;
      if (!f?.file) return false;
      const file = f.file instanceof File ? f.file : new File([f.file], f.name, { type: "application/pdf" });
      sources.push({ id, name: f.name, file });
    }
    const ok = await restore({ name: work.name, sources, pages: work.pages });
    storedFiles = ok ? new Set(work.sourceIds) : new Set();
    return ok;
  } catch {
    return false;
  }
}

export async function clearSaved(): Promise<void> {
  storedFiles = new Set();
  try {
    await run(WORK, "readwrite", (st) => st.clear());
    await run(FILES, "readwrite", (st) => st.clear());
  } catch {
    // Nothing saved, or storage unavailable.
  }
}
