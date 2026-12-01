"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import Dropzone from "@/components/Dropzone";
import { FileIcon } from "@/components/icons";
import { createFilePolicy, filenameForDisplay } from "@/lib/files";
import { formatBytes } from "@/lib/format";
import {
  inspectPdf,
  MAX_MERGE_BYTES,
  MAX_MERGE_FILES,
  mergePdfs,
  pdfMessages,
  safeOutputName,
} from "@/lib/pdf/merge";

const pdfPolicy = createFilePolicy(["pdf"]);

type Item = {
  id: number;
  file: File;
  /** null while the page count is still being read. */
  pages: number | null;
  error: string | null;
};

type Result = { url: string; pages: number; size: number };

export default function CombinePdfs() {
  const nextId = useRef(1);
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [outputName, setOutputName] = useState("combined");
  const [working, setWorking] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const resultUrl = useRef<string | null>(null);

  // Drag-to-reorder state: the item being dragged, and the gap it would drop into.
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  // Free the merged file's memory when leaving the page.
  useEffect(() => () => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
  }, []);

  function setMerged(next: Result | null) {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = next?.url ?? null;
    setResult(next);
  }

  /** Any change to the list makes a previous result out of date. */
  function listChanged() {
    setMerged(null);
    setMergeError(null);
  }

  function addFiles(files: File[]) {
    const room = MAX_MERGE_FILES - items.length;
    const accepted = files.slice(0, Math.max(0, room));
    const left = files.length - accepted.length;
    setNotice(
      left > 0
        ? `You can combine up to ${MAX_MERGE_FILES} files at once, so ${left} ${left === 1 ? "file was" : "files were"} left out.`
        : null,
    );
    if (accepted.length === 0) return;

    const added = accepted.map((file) => ({ id: nextId.current++, file, pages: null, error: null }));
    setItems((prev) => [...prev, ...added]);
    listChanged();

    // Read each page count in the background; this also catches
    // password-protected and damaged PDFs before the user hits Combine.
    for (const item of added) {
      item.file
        .arrayBuffer()
        .then((buffer) => inspectPdf(new Uint8Array(buffer)))
        .then((r) => updateItem(item.id, r.ok ? { pages: r.pageCount } : { pages: 0, error: r.message }))
        .catch(() => updateItem(item.id, { pages: 0, error: pdfMessages.unreadable }));
    }
  }

  function updateItem(id: number, patch: Partial<Item>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  function remove(id: number) {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setNotice(null);
    listChanged();
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });
    listChanged();
  }

  function clearAll() {
    setItems([]);
    setNotice(null);
    listChanged();
  }

  // --- Drag to reorder -------------------------------------------------------

  function onItemDragOver(e: DragEvent<HTMLLIElement>, index: number) {
    if (dragId === null) return; // not one of our rows (e.g. a file from the desktop)
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = e.currentTarget.getBoundingClientRect();
    setDropAt(e.clientY > rect.top + rect.height / 2 ? index + 1 : index);
  }

  function onItemDrop(e: DragEvent<HTMLLIElement>) {
    if (dragId === null) return;
    e.preventDefault();
    const from = items.findIndex((it) => it.id === dragId);
    if (from !== -1 && dropAt !== null) move(from, dropAt > from ? dropAt - 1 : dropAt);
    endDrag();
  }

  function endDrag() {
    setDragId(null);
    setDropAt(null);
  }

  // --- Combine ---------------------------------------------------------------

  const totalBytes = items.reduce((n, it) => n + it.file.size, 0);
  const totalPages = items.reduce((n, it) => n + (it.pages ?? 0), 0);
  const reading = items.some((it) => it.pages === null);
  const hasProblems = items.some((it) => it.error);
  const overLimit = totalBytes > MAX_MERGE_BYTES;
  const canCombine = items.length >= 2 && !reading && !hasProblems && !overLimit && !working;

  const hint =
    items.length < 2
      ? "Add at least two PDFs to combine."
      : reading
        ? "Reading your files…"
        : hasProblems
          ? "Remove the files marked with a problem to continue."
          : overLimit
            ? pdfMessages.tooLarge(MAX_MERGE_BYTES)
            : null;

  async function combine() {
    const snapshot = items;
    setWorking(true);
    setMergeError(null);
    setMerged(null);
    try {
      const buffers = await Promise.all(
        snapshot.map(async (it) => new Uint8Array(await it.file.arrayBuffer())),
      );
      const r = await mergePdfs(buffers);
      if (!r.ok) {
        const who = r.index !== undefined ? `“${filenameForDisplay(snapshot[r.index].file.name)}” ` : "";
        setMergeError(`${who}${r.message}`);
        return;
      }
      const url = URL.createObjectURL(new Blob([r.bytes as BlobPart], { type: "application/pdf" }));
      setMerged({ url, pages: r.pageCount, size: r.bytes.byteLength });
    } catch {
      setMergeError(pdfMessages.mergeFailed);
    } finally {
      setWorking(false);
    }
  }

  const fileName = safeOutputName(outputName);

  return (
    <div className="space-y-6">
      <Dropzone policy={pdfPolicy} onFiles={addFiles} />

      {notice && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {notice}
        </p>
      )}

      {items.length > 0 && (
        <section aria-labelledby="combine-order" className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="combine-order" className="text-sm font-semibold text-zinc-900">
              Order
              <span className="ml-2 font-normal text-zinc-500">
                {items.length} {items.length === 1 ? "file" : "files"} · {totalPages}{" "}
                {totalPages === 1 ? "page" : "pages"} · {formatBytes(totalBytes)}
              </span>
            </h2>
            <button
              type="button"
              onClick={clearAll}
              className="text-sm text-zinc-500 transition hover:text-zinc-900"
            >
              Clear all
            </button>
          </div>
          <p className="mt-1 text-xs text-zinc-500">Drag the rows, or use the arrows, to set the order.</p>

          <ol className="mt-3" onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
          }}>
            {items.map((it, index) => {
              const name = filenameForDisplay(it.file.name);
              const dropBefore = dropAt === index;
              const dropAfter = dropAt === items.length && index === items.length - 1;
              return (
                <li
                  key={it.id}
                  draggable
                  onDragStart={(e) => {
                    setDragId(it.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(it.id)); // Firefox needs data set
                  }}
                  onDragOver={(e) => onItemDragOver(e, index)}
                  onDrop={onItemDrop}
                  onDragEnd={endDrag}
                  className={`flex items-center gap-3 border-y-2 border-transparent py-2 text-sm transition ${
                    dropBefore ? "border-t-accent" : ""
                  } ${dropAfter ? "border-b-accent" : ""} ${dragId === it.id ? "opacity-40" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className="cursor-grab select-none text-zinc-300 active:cursor-grabbing"
                    title="Drag to reorder"
                  >
                    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
                      <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
                      <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" />
                      <circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
                    </svg>
                  </span>
                  <span className="w-5 shrink-0 text-right tabular-nums text-zinc-400">{index + 1}</span>
                  <FileIcon className="size-4 shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-zinc-800">{name}</span>
                    {it.error ? (
                      <span className="block text-xs text-red-700">{it.error}</span>
                    ) : (
                      <span className="block text-xs text-zinc-500">
                        {it.pages === null ? "Reading…" : `${it.pages} ${it.pages === 1 ? "page" : "pages"}`}
                        {" · "}
                        {formatBytes(it.file.size)}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center">
                    <IconButton label={`Move ${name} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                      <path d="M12 19V5M6 11l6-6 6 6" />
                    </IconButton>
                    <IconButton
                      label={`Move ${name} down`}
                      disabled={index === items.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      <path d="M12 5v14M6 13l6 6 6-6" />
                    </IconButton>
                    <IconButton label={`Remove ${name}`} onClick={() => remove(it.id)}>
                      <path d="M6 6l12 12M18 6 6 18" />
                    </IconButton>
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="mt-5 flex flex-col gap-3 border-t border-zinc-100 pt-5 sm:flex-row sm:items-end">
            <label className="flex-1 text-sm">
              <span className="font-medium text-zinc-900">File name</span>
              <span className="mt-1.5 flex items-center rounded-xl border border-zinc-200 bg-white focus-within:border-accent">
                <input
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  maxLength={200}
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-xl bg-transparent px-3 py-2.5 text-zinc-900 outline-none"
                />
                <span className="pr-3 text-zinc-400">.pdf</span>
              </span>
            </label>
            <button
              type="button"
              onClick={combine}
              disabled={!canCombine}
              className="rounded-full bg-zinc-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              {working ? "Combining…" : "Combine PDFs"}
            </button>
          </div>

          <div aria-live="polite" className="mt-3 text-sm">
            {hint && !working && <p className="text-zinc-500">{hint}</p>}
            {mergeError && <p className="text-red-700">{mergeError}</p>}
          </div>
        </section>
      )}

      {result && (
        <section className="flex flex-col items-start gap-4 rounded-2xl border border-accent/30 bg-accent-soft/40 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-zinc-900">Your PDF is ready</p>
            <p className="mt-0.5 text-sm text-zinc-600">
              {fileName} · {result.pages} {result.pages === 1 ? "page" : "pages"} · {formatBytes(result.size)}
            </p>
          </div>
          <a
            href={result.url}
            download={fileName}
            className="rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white transition hover:bg-accent-strong"
          >
            Download
          </a>
        </section>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex size-8 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-30"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}
