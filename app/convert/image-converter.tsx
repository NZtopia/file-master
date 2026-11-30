"use client";

import { useEffect, useId, useRef, useState } from "react";
import Dropzone from "@/components/Dropzone";
import { FileIcon } from "@/components/icons";
import { MB, formatBytes } from "@/lib/format";
import {
  ConversionError,
  DEFAULT_QUALITY,
  FORMATS,
  MAX_QUALITY,
  MIN_QUALITY,
  assertNotTooLarge,
  convertImage,
  formatDimensions,
  inspectImage,
  isLossy,
  outputName,
  targetsFor,
  type ImageFormat,
  type ImageInfo,
} from "./convert-image";

type Source = { file: File; info: ImageInfo };
type Result = {
  url: string;
  name: string;
  size: number;
  format: ImageFormat;
  /** The quality it was made at; null for PNG. */
  quality: number | null;
};

const MAX_BYTES = 200 * MB;

/** How long the slider must sit still before the image is re-converted. */
const RECONVERT_DELAY_MS = 400;

export default function ImageConverter() {
  const [source, setSource] = useState<Source | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [converting, setConverting] = useState<ImageFormat | null>(null);
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  // Bumped on every new file and every conversion, so only the latest
  // conversion's result is shown, even if an older one finishes later.
  const runId = useRef(0);
  const reconvertTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const qualityId = useId();
  const qualityHintId = useId();

  // Free the download URL when it's replaced or the page is left.
  useEffect(() => {
    if (!result) return;
    return () => URL.revokeObjectURL(result.url);
  }, [result]);

  // Don't let a pending re-conversion fire after the page is left.
  useEffect(() => () => clearTimeout(reconvertTimer.current), []);

  function reset() {
    clearTimeout(reconvertTimer.current);
    runId.current++;
    setSource(null);
    setResult(null);
    setConverting(null);
  }

  function handleQualityChange(value: number) {
    setQuality(value);
    // Once the slider settles, redo the current JPEG/WebP at the new quality.
    clearTimeout(reconvertTimer.current);
    if (result && isLossy(result.format) && result.quality !== value) {
      const format = result.format;
      reconvertTimer.current = setTimeout(
        () => handleConvert(format, value),
        RECONVERT_DELAY_MS,
      );
    }
  }

  async function handleFile(file: File) {
    reset();
    const id = runId.current;
    const info = await inspectImage(file);
    if (id !== runId.current) return;
    // Files that aren't a readable image, or are too large, are ignored.
    if (!info) return;
    try {
      // Refuse oversized images now, before the user picks a format.
      assertNotTooLarge(info);
    } catch {
      return;
    }
    setSource({ file, info });
  }

  async function handleConvert(target: ImageFormat, atQuality = quality) {
    if (!source) return;
    clearTimeout(reconvertTimer.current);
    const id = ++runId.current;
    setConverting(target);
    // Re-doing the same format keeps the old result on screen until the
    // new one is ready; switching format clears it straight away.
    if (result?.format !== target) setResult(null);
    try {
      const blob = await convertImage(source.file, source.info, target, atQuality);
      if (id !== runId.current) return;
      setResult({
        url: URL.createObjectURL(blob),
        name: outputName(source.file.name, target),
        size: blob.size,
        format: target,
        quality: isLossy(target) ? atQuality : null,
      });
    } catch (err) {
      // Failures leave the page as it was, with the buttons usable again.
      // Unexpected ones are logged so bugs don't go unnoticed in development.
      if (!(err instanceof ConversionError)) console.error(err);
    } finally {
      if (id === runId.current) setConverting(null);
    }
  }

  // The format being made or last made. Quality means nothing for PNG,
  // so the slider is switched off while PNG is the chosen output.
  const activeFormat = converting ?? result?.format ?? null;
  const qualityOff = activeFormat !== null && !isLossy(activeFormat);

  if (!source) {
    return (
      <Dropzone
        accepted={["png", "jpg", "webp"]}
        multiple={false}
        maxBytes={MAX_BYTES}
        showErrors={false}
        onFiles={([file]) => handleFile(file)}
      />
    );
  }

  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-6 text-left shadow-[0_20px_50px_-30px_rgba(24,24,27,0.25)] sm:p-8">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-600">
          <FileIcon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-zinc-900">
            {source.file.name}
          </p>
          <p className="text-sm text-zinc-500">
            {FORMATS[source.info.format].label} ·{" "}
            {formatDimensions(source.info.width, source.info.height)} ·{" "}
            {formatBytes(source.file.size)}
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="shrink-0 text-sm text-zinc-500 transition hover:text-zinc-900"
        >
          Choose another
        </button>
      </div>

      <p className="mt-6 text-sm font-medium text-zinc-900">Convert to</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {targetsFor(source.info.format).map((target) => {
          const selected = result?.format === target || converting === target;
          return (
            <button
              key={target}
              type="button"
              disabled={converting !== null}
              onClick={() => handleConvert(target)}
              aria-pressed={selected}
              className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait ${
                selected
                  ? "border-accent bg-accent-soft/40 text-accent-strong"
                  : "border-zinc-200 text-zinc-900 hover:border-zinc-300 disabled:opacity-60"
              }`}
            >
              {converting === target
                ? `Converting to ${FORMATS[target].label}…`
                : FORMATS[target].label}
            </button>
          );
        })}
      </div>

      <div
        className={`mt-6 transition ${qualityOff ? "opacity-50" : ""}`}
      >
        <div className="flex items-baseline justify-between">
          <label
            htmlFor={qualityId}
            className="text-sm font-medium text-zinc-900"
          >
            Quality
          </label>
          <output
            htmlFor={qualityId}
            className="text-sm font-medium tabular-nums text-zinc-900"
          >
            {quality}
          </output>
        </div>
        <input
          id={qualityId}
          type="range"
          min={MIN_QUALITY}
          max={MAX_QUALITY}
          step={1}
          value={quality}
          disabled={qualityOff}
          onChange={(e) => handleQualityChange(Number(e.target.value))}
          aria-describedby={qualityHintId}
          className="mt-3 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
        />
        <div
          aria-hidden="true"
          className="mt-1 flex justify-between text-xs text-zinc-400"
        >
          <span>Smaller file</span>
          <span>Best quality</span>
        </div>
        <p id={qualityHintId} className="mt-2 text-xs text-zinc-500">
          {qualityOff
            ? "Not used for PNG, which is always lossless."
            : "Applies to JPEG and WebP. PNG is always lossless."}
        </p>
      </div>

      <div aria-live="polite">
        {result && (
          <ResultPanel
            result={result}
            updating={converting === result.format}
          />
        )}
      </div>
    </div>
  );
}

function ResultPanel({ result, updating }: { result: Result; updating: boolean }) {
  const details = [
    FORMATS[result.format].label,
    result.quality !== null && `quality ${result.quality}`,
    updating ? "Updating…" : formatBytes(result.size),
  ].filter(Boolean);

  return (
    <div
      className={`mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-zinc-50 p-4 transition ${
        updating ? "opacity-60" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-zinc-900">
          {result.name}
        </p>
        <p className="text-sm text-zinc-500">{details.join(" · ")}</p>
      </div>
      {/* While re-converting, the old file isn't offered, to avoid
          downloading the previous quality by mistake. */}
      <a
        href={updating ? undefined : result.url}
        download={result.name}
        aria-disabled={updating}
        className={`rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          updating ? "pointer-events-none" : ""
        }`}
      >
        Download
      </a>
    </div>
  );
}
