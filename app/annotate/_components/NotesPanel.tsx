"use client";

import { useEffect, useRef } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { COLOR_NAMES, colorHex } from "@/lib/annotate/colors";
import { bounds } from "@/lib/annotate/geometry";
import { measureText } from "@/lib/annotate/measure";
import { annotateSession, deleteAnnotation, updateAnnotation } from "@/lib/annotate/session";
import type { Annotation, Sticky, TextMarkup } from "@/lib/annotate/types";
import { CloseIcon, Icon, TrashIcon } from "./icons";
import { viewerBus } from "./layout";

type WithNote = (TextMarkup & { note: string }) | Sticky;

function hasNote(a: Annotation): a is WithNote {
  return a.kind === "sticky" || ((a.kind === "highlight" || a.kind === "underline" || a.kind === "strike") && a.note !== undefined);
}

const KIND_LABEL: Record<WithNote["kind"], string> = {
  highlight: "Highlight",
  underline: "Underline",
  strike: "Strikethrough",
  sticky: "Sticky note",
};

export default function NotesPanel() {
  const s = useStore(annotateSession);
  const notes = s.annotations
    .filter(hasNote)
    .map((a) => ({ a, box: bounds(a, measureText) }))
    .sort((x, y) => x.a.page - y.a.page || x.box.y - y.box.y || x.box.x - y.box.x);

  return (
    <aside aria-label="Notes" className="flex h-full w-72 shrink-0 flex-col border-l border-zinc-200 bg-white">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-zinc-900">
          Notes <span className="font-normal text-zinc-400">({notes.length})</span>
        </h2>
        <button
          type="button"
          onClick={() => annotateSession.set((x) => ({ ...x, showNotes: false }))}
          aria-label="Close notes"
          className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <Icon className="size-4">{CloseIcon}</Icon>
        </button>
      </div>
      {notes.length === 0 ? (
        <p className="px-4 py-6 text-sm text-zinc-500">
          No notes yet. Use <strong className="font-medium text-zinc-700">Highlight + note</strong> to write about
          some text, or <strong className="font-medium text-zinc-700">Sticky note</strong> to pin a note anywhere.
        </p>
      ) : (
        <ul className="flex-1 space-y-2 overflow-y-auto p-3">
          {notes.map(({ a, box }) => (
            <NoteItem
              key={a.id}
              a={a}
              selected={s.selectedId === a.id}
              focus={s.noteFocusId === a.id}
              onJump={() => {
                annotateSession.set((x) => ({ ...x, selectedId: a.id }));
                viewerBus.reveal(a.page, box);
              }}
            />
          ))}
        </ul>
      )}
    </aside>
  );
}

function NoteItem({ a, selected, focus, onJump }: { a: WithNote; selected: boolean; focus: boolean; onJump: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const itemRef = useRef<HTMLLIElement>(null);

  // Clicking a marker on the page (or making a new note) jumps here and puts the cursor in it.
  useEffect(() => {
    if (!focus) return;
    itemRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    ref.current?.focus({ preventScroll: true });
    annotateSession.set((x) => (x.noteFocusId === a.id ? { ...x, noteFocusId: null } : x));
  }, [focus, a.id]);

  // Grow the box to fit the note.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(240, el.scrollHeight)}px`;
  }, [a.note]);

  return (
    <li
      ref={itemRef}
      className={`rounded-xl border p-3 transition ${selected ? "border-accent bg-accent-soft/40" : "border-zinc-200 bg-white"}`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onJump}
          className="min-w-0 flex-1 text-left"
          title="Show it on the page"
        >
          <span className="flex items-center gap-1.5 text-xs text-zinc-500">
            <span
              className="inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10"
              style={{ background: colorHex(a.kind === "sticky" ? "sticky" : "highlight", a.color) }}
              aria-label={COLOR_NAMES[a.color]}
            />
            Page {a.page + 1} · {KIND_LABEL[a.kind]}
          </span>
          {a.kind !== "sticky" && (
            <span className="mt-1 line-clamp-3 block text-sm text-zinc-700 italic">“{a.text}”</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => deleteAnnotation(a.id)}
          aria-label="Delete this note"
          title="Delete"
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
        >
          <Icon className="size-4">{TrashIcon}</Icon>
        </button>
      </div>
      <textarea
        ref={ref}
        value={a.note}
        rows={2}
        placeholder="Write a note…"
        aria-label={`Note on page ${a.page + 1}`}
        onChange={(e) => updateAnnotation(a.id, { note: e.target.value }, `note-${a.id}`)}
        onKeyDown={(e) => e.stopPropagation()}
        className="mt-2 block w-full resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-accent focus:outline-none"
      />
    </li>
  );
}
