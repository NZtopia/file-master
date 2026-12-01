"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useStoreField } from "@/lib/image/sessionStore";
import { COLOR_NAMES, MARKUP_COLORS, swatchHex } from "@/lib/annotate/colors";
import { cleanLabel, DEFAULT_LABELS, MAX_LABEL_LENGTH, type Labels } from "@/lib/annotate/labels";
import { annotateSession } from "@/lib/annotate/session";
import ColorMenu from "./ColorMenu";
import type { ColorId } from "@/lib/annotate/types";

/**
 * The four highlight colours with what they mean (the legend), for
 * picking a colour. "Edit labels" lets the person rename the meanings.
 */
export default function LabelSwatches({
  value,
  forHighlight,
  onPick,
}: {
  value: ColorId;
  forHighlight: boolean;
  onPick: (c: ColorId) => void;
}) {
  const [labels] = useStoreField(annotateSession, "labels");
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div role="radiogroup" aria-label="Colour" className="flex flex-wrap items-center gap-1">
        {MARKUP_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={`${COLOR_NAMES[c]}: ${labels[c]}`}
            title={`${COLOR_NAMES[c]} = ${labels[c]}`}
            onClick={() => onPick(c)}
            className={`flex h-8 items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs transition focus-visible:outline-2 focus-visible:outline-accent ${
              value === c ? "border-zinc-900 bg-zinc-50 font-medium text-zinc-900" : "border-zinc-200 text-zinc-600 hover:border-zinc-300"
            }`}
          >
            <span className="size-5 rounded-full ring-1 ring-black/10" style={{ background: swatchHex(c, forHighlight) }} />
            <span className="max-w-24 truncate">{labels[c]}</span>
          </button>
        ))}
      </div>
      <ColorMenu value={value} tone={forHighlight ? "soft" : "strong"} onPick={onPick} />
      <LabelEditor />
    </div>
  );
}

function LabelEditor() {
  const [labels, setLabels] = useStoreField(annotateSession, "labels");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Labels>(labels);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const save = () => {
    const next = { ...labels };
    for (const c of MARKUP_COLORS) next[c] = cleanLabel(draft[c], c);
    setLabels(next);
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setDraft(labels);
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-controls={id}
        className="rounded-lg px-2 py-1.5 text-xs text-zinc-500 underline-offset-2 hover:bg-zinc-100 hover:text-zinc-900 hover:underline"
      >
        Edit labels
      </button>
      {open && (
        <form
          id={id}
          role="dialog"
          aria-label="Edit colour labels"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setOpen(false);
          }}
          className="fixed right-3 left-3 top-40 z-50 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-10 sm:w-72"
        >
          <h2 className="text-sm font-semibold text-zinc-900">What does each colour mean?</h2>
          <p className="mt-1 text-xs text-zinc-500">These names are used in the list of marks and in exported notes, for every file.</p>
          <div className="mt-3 space-y-2">
            {MARKUP_COLORS.map((c, i) => (
              <label key={c} className="flex items-center gap-2">
                <span className="size-5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: swatchHex(c, true) }} />
                <span className="w-14 shrink-0 text-xs text-zinc-500">{COLOR_NAMES[c]}</span>
                <input
                  value={draft[c]}
                  maxLength={MAX_LABEL_LENGTH}
                  autoFocus={i === 0}
                  onChange={(e) => setDraft({ ...draft, [c]: e.target.value })}
                  aria-label={`Label for ${COLOR_NAMES[c]}`}
                  className="min-w-0 flex-1 rounded-md border border-zinc-200 px-2 py-1 text-sm text-zinc-900 focus:border-accent focus:outline-none"
                />
              </label>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setDraft({ ...DEFAULT_LABELS })}
              className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline"
            >
              Reset to defaults
            </button>
            <button type="submit" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-strong">
              Save
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
