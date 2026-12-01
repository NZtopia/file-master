/**
 * A list of images being converted to one chosen format. Files are
 * converted one at a time: each large image can need hundreds of MB while
 * it converts, so doing several at once could crash the tab.
 *
 * Kept outside React so the queue can't be confused by re-renders; the
 * component reads it with useSyncExternalStore.
 */

import {
  ConversionError,
  DEFAULT_QUALITY,
  assertNotTooLarge,
  convertImage,
  inspectImage,
  isLossy,
  outputName,
  type OutputFormat,
  type ImageInfo,
} from "./convert-image";

export const MAX_FILES = 50;

export type ItemStatus =
  | "idle" // no format chosen yet
  | "pending" // waiting its turn
  | "converting"
  | "done"
  | "skipped" // already in the chosen format
  | "failed";

export type ConvertedFile = {
  blob: Blob;
  url: string;
  name: string;
  format: OutputFormat;
  /** The quality it was made at; null for PNG. */
  quality: number | null;
};

export type BatchItem = {
  id: number;
  file: File;
  info: ImageInfo;
  status: ItemStatus;
  /** The latest finished conversion. Kept while a re-conversion runs. */
  result: ConvertedFile | null;
  /** Bumped whenever the item is queued again, so stale work is dropped. */
  job: number;
  /** Why the last conversion failed, if it did. */
  error: string | null;
};

/** A file that couldn't be added or converted, and why. */
export type FileProblem = {
  name: string;
  message: string;
  /** How many files this covers, when one message stands for several. */
  count?: number;
};

const UNREADABLE =
  "Not a PNG, JPEG, WebP or AVIF image we can read. It may be damaged, or a different kind of file with an image name.";
const UNEXPECTED = "Something went wrong converting this image. Please try again.";

export type BatchState = {
  items: readonly BatchItem[];
  target: OutputFormat | null;
  quality: number;
};

export function createBatch() {
  let state: BatchState = { items: [], target: null, quality: DEFAULT_QUALITY };
  const listeners = new Set<() => void>();
  const failureListeners = new Set<(problem: FileProblem) => void>();
  let nextId = 1;
  let running = false;
  // Bumped by clear(), so files still being read from an earlier drop
  // don't reappear after the list was emptied.
  let epoch = 0;
  let adding: Promise<void> = Promise.resolve();

  function setState(next: Partial<BatchState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  function release(item: BatchItem) {
    if (item.result) URL.revokeObjectURL(item.result.url);
  }

  /** The item reset for the current target, ready to (re)convert. */
  function requeue(item: BatchItem): BatchItem {
    const { target } = state;
    if (!target) return { ...item, status: "idle" };
    // A result in the same format stays visible until its replacement is
    // ready; a result in another format is no longer relevant.
    const keep = item.result?.format === target && item.info.format !== target;
    if (!keep) release(item);
    return {
      ...item,
      status: item.info.format === target ? "skipped" : "pending",
      result: keep ? item.result : null,
      job: item.job + 1,
    };
  }

  /** Applies a change to one item, unless it was removed or re-queued since. */
  function updateItem(id: number, job: number, change: (item: BatchItem) => BatchItem) {
    setState({
      items: state.items.map((item) =>
        item.id === id && item.job === job ? change(item) : item,
      ),
    });
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const next = state.items.find((item) => item.status === "pending");
        const { target, quality } = state;
        if (!next || !target) break;
        const { id, job } = next;
        updateItem(id, job, (item) => ({ ...item, status: "converting" }));

        let blob: Blob | null = null;
        let error: string | null = null;
        try {
          blob = await convertImage(next.file, next.info, target, quality);
        } catch (err) {
          if (err instanceof ConversionError) {
            error = err.message;
          } else {
            // Unexpected errors are logged so bugs don't go unnoticed.
            console.error(err);
            error = UNEXPECTED;
          }
        }

        const current = state.items.find((item) => item.id === id);
        // Removed, or settings changed while converting: drop this result.
        if (!current || current.job !== job) continue;
        release(current);
        // Report a failure once, not again on every re-conversion that
        // fails the same way (e.g. each move of the quality slider).
        if (error && error !== current.error) {
          const problem = { name: current.file.name, message: error };
          failureListeners.forEach((listener) => listener(problem));
        }
        updateItem(id, job, (item) => ({
          ...item,
          status: blob ? "done" : "failed",
          error,
          result: blob && {
            blob,
            url: URL.createObjectURL(blob),
            name: outputName(item.file.name, target),
            format: target,
            quality: isLossy(target) ? quality : null,
          },
        }));
      }
    } finally {
      running = false;
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot: () => state,

    /** Calls the listener whenever a file fails to convert. */
    onFailure(listener: (problem: FileProblem) => void) {
      failureListeners.add(listener);
      return () => {
        failureListeners.delete(listener);
      };
    },

    /**
     * Adds files in order. Files that aren't a readable PNG, JPEG, WebP or AVIF,
     * that are too large, or that go past MAX_FILES are left out; the
     * returned promise resolves with what was left out and why.
     */
    add(files: File[]): Promise<FileProblem[]> {
      const startEpoch = epoch;
      const added = adding.then(async () => {
        const problems: FileProblem[] = [];
        for (const [index, file] of files.entries()) {
          if (epoch !== startEpoch) break;
          if (state.items.length >= MAX_FILES) {
            const extra = files.length - index;
            problems.push({
              name: extra === 1 ? file.name : `${extra} more files`,
              message: `Only ${MAX_FILES} files can be converted at a time. Clear some and add the rest after.`,
              count: extra,
            });
            break;
          }
          const info = await inspectImage(file).catch(() => null);
          if (epoch !== startEpoch) break;
          if (!info) {
            problems.push({ name: file.name, message: UNREADABLE });
            continue;
          }
          try {
            assertNotTooLarge(info);
          } catch (err) {
            problems.push({ name: file.name, message: (err as Error).message });
            continue;
          }
          const item = requeue({
            id: nextId++,
            file,
            info,
            status: "idle",
            result: null,
            job: 0,
            error: null,
          });
          setState({ items: [...state.items, item] });
        }
        void run();
        return problems;
      });
      // Keep the chain going even if this add somehow fails.
      adding = added.then(
        () => undefined,
        () => undefined,
      );
      return added;
    },

    remove(id: number) {
      const item = state.items.find((i) => i.id === id);
      if (item) release(item);
      setState({ items: state.items.filter((i) => i.id !== id) });
    },

    /** Empties the list and forgets the chosen format. */
    clear() {
      epoch++;
      state.items.forEach(release);
      setState({ items: [], target: null });
    },

    /** Converts everything to this format, at this quality. */
    convertAll(target: OutputFormat, quality: number) {
      setState({ target, quality });
      setState({ items: state.items.map(requeue) });
      void run();
    },

    /** Changes the quality, re-converting JPEG/WebP results to match. */
    setQuality(quality: number) {
      if (quality === state.quality) return;
      setState({ quality });
      if (state.target && isLossy(state.target)) {
        setState({ items: state.items.map(requeue) });
        void run();
      }
    },
  };
}

export type Batch = ReturnType<typeof createBatch>;
