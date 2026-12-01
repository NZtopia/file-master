"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { MB, formatBytes } from "@/lib/format";
import { UploadIcon } from "./icons";

export const DEFAULT_ACCEPTED = [
  "pdf",
  "pptx",
  "heic",
  "png",
  "jpg",
  "webp",
  "mp4",
  "txt",
  "md",
];

// Extensions that are accepted as aliases of a badge above.
const ALIASES: Record<string, string> = { jpeg: "jpg", markdown: "md", htm: "html" };

const GB = 1024 * MB;

/** Per-file size limit when a page doesn't set its own. */
export const DEFAULT_MAX_BYTES = GB;

/** A size limit for messages: "1 GB", "50 MB". */
export function formatLimit(bytes: number): string {
  return bytes >= GB && bytes % GB === 0
    ? `${bytes / GB} GB`
    : `${Math.round(bytes / MB)} MB`;
}

export type RejectedFile = { file: File; reason: "type" | "size" };

type DropzoneProps = {
  /** Called with the files that passed validation. Nothing is uploaded. */
  onFiles: (files: File[]) => void;
  /** Called with the files that failed validation, and why. */
  onReject?: (rejected: RejectedFile[]) => void;
  /** Maximum size per file, in bytes. Defaults to 1 GB. */
  maxBytes?: number;
  /** Allowed extensions, lowercase, without the dot. */
  accepted?: string[];
  multiple?: boolean;
  /** Show a message for rejected files. Defaults to true. */
  showErrors?: boolean;
};

function extensionOf(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return ALIASES[ext] ?? ext;
}

export default function Dropzone({
  onFiles,
  onReject,
  maxBytes = DEFAULT_MAX_BYTES,
  accepted = DEFAULT_ACCEPTED,
  multiple = true,
  showErrors = true,
}: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const errorId = useId();
  const maxLabel = formatLimit(maxBytes);

  const acceptAttr = [
    ...accepted,
    ...Object.keys(ALIASES).filter((a) => accepted.includes(ALIASES[a])),
  ]
    .map((ext) => `.${ext}`)
    .join(",");

  function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const incoming = multiple ? Array.from(list) : [list[0]];

    const ok: File[] = [];
    const problems: string[] = [];
    const rejected: RejectedFile[] = [];

    for (const file of incoming) {
      if (!accepted.includes(extensionOf(file.name))) {
        problems.push(
          `“${file.name}” isn't a file type we support yet.`,
        );
        rejected.push({ file, reason: "type" });
      } else if (file.size > maxBytes) {
        problems.push(
          `“${file.name}” is ${formatBytes(file.size)}, which is over the ${maxLabel} limit. Try a smaller copy.`,
        );
        rejected.push({ file, reason: "size" });
      } else {
        ok.push(file);
      }
    }

    setErrors(problems);
    if (rejected.length > 0) onReject?.(rejected);
    if (ok.length > 0) onFiles(ok);
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  }

  function onDragLeave(e: DragEvent) {
    // Ignore leave events fired when moving between child elements.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        aria-describedby={showErrors && errors.length > 0 ? errorId : undefined}
        className={`flex w-full flex-col items-center rounded-3xl border-2 border-dashed px-6 py-12 text-center shadow-[0_20px_50px_-30px_rgba(24,24,27,0.25)] transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent sm:py-14 ${
          dragging
            ? "border-accent bg-accent-soft/40"
            : "border-zinc-200 bg-white hover:border-zinc-300"
        }`}
      >
        <span
          className={`flex size-14 items-center justify-center rounded-2xl transition ${
            dragging ? "bg-accent text-white" : "bg-zinc-100 text-zinc-700"
          }`}
        >
          <UploadIcon className="size-6" />
        </span>
        <span className="mt-5 text-lg font-semibold tracking-tight text-zinc-900">
          {dragging ? "Drop to add" : multiple ? "Drop files here" : "Drop a file here"}
        </span>
        <span className="mt-2 text-sm text-zinc-500">
          or click to browse — up to {maxLabel} per file
        </span>
        <span className="mt-5 flex flex-wrap justify-center gap-1.5">
          {accepted.map((ext) => (
            <span
              key={ext}
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500"
            >
              {ext}
            </span>
          ))}
        </span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={acceptAttr}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          handleFiles(e.target.files);
          // Reset so picking the same file again still fires onChange.
          e.target.value = "";
        }}
      />

      <div id={errorId} aria-live="polite">
        {showErrors && errors.length > 0 && (
          <ul className="mt-4 space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900">
            {errors.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
