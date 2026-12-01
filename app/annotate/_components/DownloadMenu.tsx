"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { exportNotes } from "@/lib/annotate/actions";
import { ask } from "@/lib/annotate/client";
import { annotatedName, downloadBlob } from "@/lib/annotate/download";
import type { ImageFormat, SaveMode, SaveNote, WorkerFailure } from "@/lib/annotate/exportTypes";
import { annotateRuntime, annotateSession } from "@/lib/annotate/session";
import { DownloadIcon, Icon } from "./icons";
import Spinner from "./Spinner";

const FAILURES: Record<WorkerFailure, string> = {
  protected:
    "This PDF has protection settings that stop changes being saved. Remove the protection (for example by using “Print to PDF”), then try again.",
  broken: "Something went wrong saving your file. Please try again.",
  "too-big": "This picture is too big to save here. Try a smaller copy.",
  "heic-failed": "We couldn't read this HEIC photo again to save it. Try saving it as a JPG first.",
  "out-of-memory": "Your browser ran out of memory while saving. Try closing some tabs and saving again.",
};

const NOTES: Record<SaveNote, string> = {
  "unsupported-characters":
    "Some characters in your text boxes (like emoji or non-Latin letters) can't be shown in a PDF's standard font, so they appear as “?” on the page.",
};

type Choice = { id: SaveMode | ImageFormat; title: string; detail: string };

export default function DownloadMenu() {
  const s = useStore(annotateSession);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!s.doc) return null;
  const doc = s.doc;
  const isPdf = doc.kind === "pdf";

  const choices: Choice[] = isPdf
    ? [
        {
          id: "editable",
          title: "Editable PDF",
          detail: "Your highlights, notes and drawings stay editable in Acrobat, Preview and Edge.",
        },
        {
          id: "flat",
          title: "Flattened PDF",
          detail: "Everything is drawn into the pages, so everyone sees it the same way. Notes show as icons without their text.",
        },
      ]
    : [
        { id: "png", title: "PNG", detail: "Best quality. Bigger file." },
        { id: "jpeg", title: "JPG", detail: "Smaller file, great for photos." },
      ];

  async function save(choice: Choice) {
    const file = annotateRuntime.file;
    if (!file || busy) return;
    setBusy(choice.id);
    setMessage(null);
    const { annotations, labels } = annotateSession.get();
    try {
      const res = isPdf
        ? await ask({ type: "save-pdf", file, mode: choice.id as SaveMode, pages: doc.pages, annotations, labels })
        : await ask({ type: "save-image", file, format: choice.id as ImageFormat, page: doc.pages[0], annotations, labels });
      if (res.type === "error") {
        setMessage({ tone: "error", text: FAILURES[res.reason] });
      } else if (res.type === "saved") {
        const ext = isPdf ? "pdf" : choice.id === "png" ? "png" : "jpg";
        downloadBlob(res.blob, annotatedName(doc.name, ext));
        if (res.notes.length) setMessage({ tone: "info", text: res.notes.map((n) => NOTES[n]).join(" ") });
        else setOpen(false);
      }
    } catch {
      setMessage({ tone: "error", text: FAILURES["out-of-memory"] });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="true"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-white transition hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Icon className="size-4">{DownloadIcon}</Icon>
        Download
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Download"
          className="fixed right-3 left-3 top-32 z-50 rounded-2xl border border-zinc-200 bg-white p-2 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-80"
        >
          {choices.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => save(c)}
              disabled={busy !== null}
              className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-zinc-50 disabled:opacity-60"
            >
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-accent">
                {busy === c.id ? <Spinner className="size-4" /> : <Icon className="size-4">{DownloadIcon}</Icon>}
              </span>
              <span>
                <span className="block text-sm font-medium text-zinc-900">{c.title}</span>
                <span className="block text-xs text-zinc-500">{c.detail}</span>
              </span>
            </button>
          ))}
          <div className="mx-3 my-1 border-t border-zinc-100" />
          <button
            type="button"
            onClick={() => {
              const n = exportNotes();
              if (n === 0) setMessage({ tone: "info", text: "There are no highlights or notes yet, so the summary is empty." });
              else setOpen(false);
            }}
            disabled={busy !== null}
            className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-zinc-50 disabled:opacity-60"
          >
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-accent">
              <Icon className="size-4">{DownloadIcon}</Icon>
            </span>
            <span>
              <span className="block text-sm font-medium text-zinc-900">Notes summary (.md)</span>
              <span className="block text-xs text-zinc-500">
                All your highlights and notes as text, grouped by colour label and page. Handy for revision or an AI chat.
              </span>
            </span>
          </button>
          {isPdf && doc.existingAnnotations ? (
            <p className="mx-3 mt-1 mb-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
              This PDF already had {doc.existingAnnotations} comment{doc.existingAnnotations === 1 ? "" : "s"} from
              another app. They&apos;re kept exactly as they were (still editable, even in a Flattened copy).
            </p>
          ) : null}
          {!isPdf && (
            <p className="mx-3 mt-1 mb-2 text-xs text-zinc-500">
              Saved at full size ({doc.pixelWidth} × {doc.pixelHeight} px).
            </p>
          )}
          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className={`mx-1 mt-1 rounded-lg px-3 py-2 text-xs ${
                message.tone === "error" ? "bg-amber-50 text-amber-900" : "bg-zinc-50 text-zinc-600"
              }`}
            >
              {message.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
