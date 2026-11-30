"use client";

import { useEffect, useRef, useState } from "react";
import Dropzone from "@/components/Dropzone";
import { CloseIcon, FileIcon } from "@/components/icons";
import { MB, formatBytes } from "@/lib/format";
import { CompressPool } from "@/lib/image/compressPool";
import type {
  CompressErrorCode,
  CompressNote,
  CompressSettings,
  CompressSuccess,
  OutputFormat,
} from "@/lib/image/compressTypes";
import { downloadBlob, makeZip, outputName } from "@/lib/image/zip";
import CompareSlider from "../_components/CompareSlider";

// ---------- Settings ----------

type Preset = "smallest" | "balanced" | "best";

const PRESETS: { id: Preset; label: string; hint: string; quality: number }[] = [
  { id: "smallest", label: "Smallest file", hint: "Great for email and messages", quality: 0.5 },
  { id: "balanced", label: "Balanced", hint: "Looks the same, much smaller", quality: 0.75 },
  { id: "best", label: "Best quality", hint: "Hardly any change", quality: 0.9 },
];

const FORMATS: { id: OutputFormat; label: string }[] = [
  { id: "original", label: "Keep the same type" },
  { id: "jpeg", label: "JPG: best for photos, opens anywhere" },
  { id: "webp", label: "WebP: smallest, works in modern apps" },
  { id: "png", label: "PNG: keeps every detail, bigger files" },
];

const DEFAULT_SETTINGS: CompressSettings = {
  quality: 0.75,
  maxWidth: null,
  maxHeight: null,
  format: "original",
  stripMetadata: true,
};

const MAX_FILE_BYTES = 100 * MB;
const MAX_SIDE = 20_000;

// ---------- Friendly wording ----------

const ERROR_TEXT: Record<CompressErrorCode, string> = {
  "not-image":
    "This doesn't look like a picture. It may have the wrong file ending.",
  broken: "We couldn't open this picture. It may be damaged or only partly downloaded.",
  "too-big":
    "This picture is too big to handle in your browser (over 50 megapixels). Try a smaller copy.",
  "heic-failed":
    "We couldn't open this HEIC photo. Try saving it as a JPG on your phone first.",
  "out-of-memory":
    "Your device ran out of memory on this one. Try closing other tabs, or use a smaller copy.",
};

function noteText(note: CompressNote, ext: string): string {
  switch (note) {
    case "kept-original":
      return "This was already as small as it gets, so we kept your original.";
    case "kept-original-cleaned":
      return "This was already as small as it gets, so we kept your original and just removed the location and camera info.";
    case "kept-original-has-info":
      return "This was already as small as it gets, so we kept your original. It still has its location and camera info. Choose JPG under More options to remove it.";
    case "bigger-after-convert":
      return `Heads up: the ${ext.toUpperCase()} version is bigger than your original.`;
    case "png-lossless":
      return "PNG keeps every detail, so the quality setting doesn't change it. For a much smaller file, choose WebP or JPG under More options.";
    case "webp-unsupported":
      return "Your browser can't make WebP files, so we made a JPG instead.";
    case "heic-to-jpeg":
      return "Saved as JPG so it opens on any device.";
    case "info-not-kept":
      return "Camera info can only be kept when a JPG is saved as a JPG.";
    case "transparency-filled":
      return "JPG can't be see-through, so clear areas were filled with white.";
  }
}

// ---------- Items ----------

type Result = CompressSuccess & { url: string; previewUrl?: string };

type Item = {
  id: string;
  file: File;
  /** "working" also covers waiting in the queue. */
  status: "working" | "done" | "error";
  originalUrl: string | null;
  result?: Result;
  error?: CompressErrorCode;
};

let idCounter = 0;
const newId = () => `img-${++idCounter}`;

function isHeicName(name: string): boolean {
  return /\.(heic|heif)$/i.test(name);
}

function parseSide(value: string): number | null {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_SIDE) : null;
}

export default function CompressTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<CompressSettings>(DEFAULT_SETTINGS);
  const [preset, setPreset] = useState<Preset | "custom">("balanced");
  const [widthText, setWidthText] = useState("");
  const [heightText, setHeightText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const poolRef = useRef<CompressPool | null>(null);
  const filesRef = useRef(new Map<string, File>());
  /** Latest job per picture, so late answers from old settings are ignored. */
  const tokenRef = useRef(new Map<string, number>());
  const urlsRef = useRef(new Map<string, string[]>());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenCounter = useRef(0);

  // Free memory and stop workers when leaving the page.
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      poolRef.current?.destroy();
      poolRef.current = null;
      for (const list of urls.values()) list.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  function setUrls(id: string, key: "original" | "result", next: string[]) {
    const all = urlsRef.current.get(`${id}:${key}`);
    all?.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current.set(`${id}:${key}`, next);
  }

  function process(ids: string[], s: CompressSettings) {
    poolRef.current ??= new CompressPool();
    const pool = poolRef.current;

    for (const id of ids) {
      const file = filesRef.current.get(id);
      if (!file) continue;
      const token = ++tokenCounter.current;
      tokenRef.current.set(id, token);

      pool.run(file, s).then((res) => {
        // Ignore answers for removed pictures or old settings.
        if (!res || tokenRef.current.get(id) !== token) return;

        if (!res.ok) {
          setItems((prev) =>
            prev.map((it) =>
              it.id === id ? { ...it, status: "error", error: res.error, result: undefined } : it,
            ),
          );
          return;
        }

        const url = URL.createObjectURL(res.blob);
        const previewUrl = res.previewBlob ? URL.createObjectURL(res.previewBlob) : undefined;
        setUrls(id, "result", previewUrl ? [url, previewUrl] : [url]);
        const result: Result = { ...res, url, previewUrl };
        setItems((prev) =>
          prev.map((it) =>
            it.id === id ? { ...it, status: "done", result, error: undefined } : it,
          ),
        );
      });
    }
  }

  function addFiles(files: File[]) {
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
      setNotice(
        "Your browser is too old for this tool. Please update it, or try the latest Chrome, Edge, Firefox or Safari.",
      );
      return;
    }
    setNotice(null);

    const added: Item[] = files.map((file) => {
      const id = newId();
      filesRef.current.set(id, file);
      // Most browsers can't show HEIC, so wait for the converted preview.
      const originalUrl = isHeicName(file.name) ? null : URL.createObjectURL(file);
      if (originalUrl) setUrls(id, "original", [originalUrl]);
      return { id, file, status: "working", originalUrl };
    });

    setItems((prev) => [...prev, ...added]);
    process(
      added.map((it) => it.id),
      settings,
    );
  }

  /** Apply new settings now, and redo every picture shortly after. */
  function updateSettings(patch: Partial<CompressSettings>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (items.length === 0) return;

    setItems((prev) =>
      prev.map((it) => (it.status === "done" ? { ...it, status: "working" } : it)),
    );
    // Forget jobs started with the old settings, so their answers are ignored.
    tokenRef.current.clear();
    poolRef.current?.cancelQueued();
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      process([...filesRef.current.keys()], next);
    }, 350);
  }

  function removeItem(id: string) {
    filesRef.current.delete(id);
    tokenRef.current.delete(id);
    setUrls(id, "original", []);
    setUrls(id, "result", []);
    if (selectedId === id) setSelectedId(null);
    setItems((prev) => prev.filter((it) => it.id !== id));
  }

  function clearAll() {
    for (const id of [...filesRef.current.keys()]) removeItem(id);
    poolRef.current?.cancelQueued();
    setSelectedId(null);
  }

  async function downloadAll() {
    const done = items.filter((it) => it.status === "done" && it.result);
    if (done.length === 0) return;
    setZipping(true);
    try {
      const zip = await makeZip(
        done.map((it) => ({
          name: outputName(it.file.name, it.result!.ext),
          blob: it.result!.blob,
        })),
      );
      downloadBlob(zip, "compressed-pictures.zip");
    } catch {
      setNotice("Sorry, we couldn't make the zip file. Try downloading the pictures one by one.");
    } finally {
      setZipping(false);
    }
  }

  const done = items.filter((it) => it.status === "done" && it.result);
  const working = items.filter((it) => it.status === "working").length;
  const before = done.reduce((n, it) => n + it.file.size, 0);
  const after = done.reduce((n, it) => n + it.result!.blob.size, 0);
  const savedPct = before > 0 ? Math.round((1 - after / before) * 100) : 0;
  const pngOnly = settings.format === "png";

  return (
    <div className="space-y-6">
      <Dropzone
        onFiles={addFiles}
        accepted={["jpg", "png", "webp", "heic"]}
        maxBytes={MAX_FILE_BYTES}
      />

      {notice && (
        <p
          role="alert"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {notice}
        </p>
      )}

      {/* ---------- Settings ---------- */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold tracking-tight text-zinc-900">
          How small should they be?
        </h2>
        <div role="radiogroup" aria-label="Compression level" className="mt-4 grid gap-2 sm:grid-cols-3">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setPreset(p.id);
                  updateSettings({ quality: p.quality });
                }}
                className={`rounded-xl border px-4 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  active
                    ? "border-accent bg-accent-soft/50"
                    : "border-zinc-200 hover:border-zinc-300"
                }`}
              >
                <span className={`block text-sm font-semibold ${active ? "text-accent-strong" : "text-zinc-900"}`}>
                  {p.label}
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500">{p.hint}</span>
              </button>
            );
          })}
        </div>

        <label className="mt-5 flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={settings.stripMetadata}
            onChange={(e) => updateSettings({ stripMetadata: e.target.checked })}
            className="mt-0.5 size-4 accent-accent"
          />
          <span>
            <span className="font-medium text-zinc-900">Remove location and camera info</span>
            <span className="block text-zinc-500">
              Recommended. Photos can secretly include where they were taken.
            </span>
          </span>
        </label>

        <details className="group mt-5 border-t border-zinc-100 pt-4">
          <summary className="cursor-pointer text-sm font-medium text-zinc-700 hover:text-zinc-900">
            More options
          </summary>

          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="quality" className="flex justify-between text-sm font-medium text-zinc-900">
                Quality
                <span className="tabular-nums text-zinc-500">
                  {Math.round(settings.quality * 100)}%
                </span>
              </label>
              <input
                id="quality"
                type="range"
                min={10}
                max={100}
                step={1}
                value={Math.round(settings.quality * 100)}
                disabled={pngOnly}
                onChange={(e) => {
                  const q = Number(e.target.value) / 100;
                  setPreset(PRESETS.find((p) => p.quality === q)?.id ?? "custom");
                  updateSettings({ quality: q });
                }}
                className="mt-2 w-full accent-accent disabled:opacity-40"
              />
              <p className="mt-1 text-xs text-zinc-500">
                {pngOnly
                  ? "PNG keeps every detail, so quality doesn't apply."
                  : "Lower means a smaller file. Most people can't see a difference above 70%."}
              </p>
            </div>

            <div>
              <label htmlFor="max-width" className="text-sm font-medium text-zinc-900">
                Max width (pixels)
              </label>
              <input
                id="max-width"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SIDE}
                placeholder="No limit"
                value={widthText}
                onChange={(e) => {
                  setWidthText(e.target.value);
                  updateSettings({ maxWidth: parseSide(e.target.value) });
                }}
                className="mt-2 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="max-height" className="text-sm font-medium text-zinc-900">
                Max height (pixels)
              </label>
              <input
                id="max-height"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SIDE}
                placeholder="No limit"
                value={heightText}
                onChange={(e) => {
                  setHeightText(e.target.value);
                  updateSettings({ maxHeight: parseSide(e.target.value) });
                }}
                className="mt-2 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-accent focus:outline-none"
              />
            </div>
            <p className="-mt-3 text-xs text-zinc-500 sm:col-span-2">
              Pictures keep their shape and are never made bigger.
            </p>

            <div className="sm:col-span-2">
              <label htmlFor="format" className="text-sm font-medium text-zinc-900">
                Save as
              </label>
              <select
                id="format"
                value={settings.format}
                onChange={(e) => updateSettings({ format: e.target.value as OutputFormat })}
                className="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-accent focus:outline-none"
              >
                {FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </details>
      </section>

      {/* ---------- Results ---------- */}
      {items.length > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
            <div aria-live="polite">
              <p className="text-sm font-semibold text-zinc-900">
                {items.length} {items.length === 1 ? "picture" : "pictures"}
                {working > 0 && <span className="font-normal text-zinc-500"> · shrinking {working}…</span>}
              </p>
              {done.length > 0 && (
                <p className="text-sm text-zinc-500">
                  {formatBytes(before)} → {formatBytes(after)}
                  {savedPct > 0 && (
                    <span className="font-medium text-emerald-700"> · {savedPct}% smaller</span>
                  )}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearAll}
                className="rounded-lg px-3 py-2 text-sm text-zinc-500 transition hover:text-zinc-900"
              >
                Clear all
              </button>
              {done.length > 1 && (
                <button
                  type="button"
                  onClick={downloadAll}
                  disabled={zipping || working > 0}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-strong disabled:opacity-50"
                >
                  {zipping ? "Making zip…" : `Download all (${done.length}) as .zip`}
                </button>
              )}
            </div>
          </div>

          <p className="px-5 pt-3 text-xs text-zinc-400">
            Click a picture to compare before and after.
          </p>

          <ul className="divide-y divide-zinc-100">
            {items.map((item) => (
              <ResultRow
                key={item.id}
                item={item}
                selected={selectedId === item.id}
                onSelect={() => setSelectedId(selectedId === item.id ? null : item.id)}
                onRemove={() => removeItem(item.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ResultRow({
  item,
  selected,
  onSelect,
  onRemove,
}: {
  item: Item;
  selected: boolean;
  onSelect: () => void;
  onRemove: () => void;
}) {
  const { file, result, status, error } = item;
  const thumb = item.originalUrl ?? result?.previewUrl ?? result?.url ?? null;
  const beforeSrc = item.originalUrl ?? result?.previewUrl;
  const kept = result?.notes.some((n) => n.startsWith("kept-original"));
  const pct = result ? Math.round((1 - result.blob.size / file.size) * 100) : 0;
  const resized =
    result && (result.width !== result.originalWidth || result.height !== result.originalHeight);
  const canCompare = status !== "error" && !!result && !!beforeSrc;

  return (
    <li>
      <div className="flex items-center gap-3 px-5 py-3">
        <button
          type="button"
          onClick={onSelect}
          disabled={!canCompare}
          aria-expanded={canCompare ? selected : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default"
        >
          <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100">
            {thumb ? (
              // eslint-disable-next-line @next/next/no-img-element -- local blob: URL
              <img src={thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            ) : (
              <FileIcon className="size-5 text-zinc-400" />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-zinc-900">{file.name}</span>
            <span className="block text-sm text-zinc-500">
              {status === "error" ? (
                <span className="text-amber-800">{error ? ERROR_TEXT[error] : ERROR_TEXT.broken}</span>
              ) : result ? (
                <span className={status === "working" ? "opacity-50" : undefined}>
                  <span className="tabular-nums">
                    {formatBytes(file.size)} → {formatBytes(result.blob.size)}
                  </span>
                  {resized && (
                    <span className="text-zinc-400">
                      {" "}· {result.originalWidth}×{result.originalHeight} → {result.width}×{result.height}
                    </span>
                  )}
                </span>
              ) : (
                <span className="tabular-nums">{formatBytes(file.size)} · shrinking…</span>
              )}
            </span>
          </span>
        </button>

        {result && status !== "error" && (
          <span
            className={`hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline ${
              kept || pct <= 0
                ? "bg-zinc-100 text-zinc-600"
                : "bg-emerald-50 text-emerald-700"
            }`}
          >
            {kept ? "Kept original" : pct > 0 ? `${pct}% smaller` : `${-pct}% bigger`}
          </span>
        )}

        {result && status === "done" && (
          <a
            href={result.url}
            download={outputName(file.name, result.ext)}
            className="shrink-0 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:border-zinc-300"
          >
            Download
          </a>
        )}

        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${file.name}`}
          className="shrink-0 rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
        >
          <CloseIcon className="size-4" />
        </button>
      </div>

      {result && status !== "error" && result.notes.length > 0 && (
        <ul className="-mt-1 space-y-0.5 px-5 pb-3 pl-20 text-xs text-zinc-500">
          {result.notes.map((n) => (
            <li key={n}>{noteText(n, result.ext)}</li>
          ))}
        </ul>
      )}

      {selected && canCompare && (
        <div className="px-5 pb-5">
          <CompareSlider
            beforeSrc={beforeSrc}
            afterSrc={result.url}
            width={result.originalWidth}
            height={result.originalHeight}
            beforeLabel={`Before · ${formatBytes(file.size)}`}
            afterLabel={`After · ${formatBytes(result.blob.size)}`}
          />
        </div>
      )}
    </li>
  );
}
