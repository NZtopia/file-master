"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { closeSearch, find, hits, search, stepHit, type Hit } from "@/lib/pdf-editor/search";
import { editor } from "@/lib/pdf-editor/session";
import { viewerBus } from "@/lib/pdf-editor/viewerBus";
import { Icon, icons } from "./icons";
import { shownRect } from "./Viewer";

function show(hit: Hit | null) {
  if (!hit) return;
  const r = hit.rects[0];
  viewerBus.reveal(hit.position, shownRect(hit.position, r));
}

/** Find in the document (Ctrl+F). */
export default function SearchBar() {
  const s = useStore(search);
  useStore(editor); // results follow pages as they move
  const [text, setText] = useState(s.query);
  const input = useRef<HTMLInputElement>(null);
  const all = hits();

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [s.open]);

  // Search shortly after typing stops.
  useEffect(() => {
    if (text === search.get().query) return;
    const t = setTimeout(() => void find(text), 250);
    return () => clearTimeout(t);
  }, [text]);

  // Show the first match as soon as there is one.
  const firstShown = useRef("");
  useEffect(() => {
    if (all.length > 0 && firstShown.current !== s.query) {
      firstShown.current = s.query;
      show(all[0]);
    }
  }, [all, s.query]);

  if (!s.open) return null;
  const status = !s.query.trim()
    ? ""
    : all.length > 0
      ? `${s.active + 1} of ${all.length}${s.searching ? "+" : ""}`
      : s.searching
        ? "Searching…"
        : "No matches";

  return (
    <div className="absolute right-4 top-3 z-20 flex items-center gap-1 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg">
      <Icon className="ml-1 size-4 text-zinc-400">{icons.search}</Icon>
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (text !== s.query) void find(text);
            else show(stepHit(e.shiftKey ? -1 : 1));
          } else if (e.key === "Escape") {
            e.preventDefault();
            closeSearch();
          }
        }}
        placeholder="Find in document"
        aria-label="Find in document"
        className="w-48 bg-transparent px-1 py-1 text-sm text-zinc-900 outline-none"
      />
      <span aria-live="polite" className="min-w-20 text-right text-xs tabular-nums text-zinc-500">
        {status}
      </span>
      <button
        type="button"
        onClick={() => show(stepHit(-1))}
        disabled={all.length === 0}
        aria-label="Previous match"
        className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
      >
        <Icon className="size-4">{icons.chevronUp}</Icon>
      </button>
      <button
        type="button"
        onClick={() => show(stepHit(1))}
        disabled={all.length === 0}
        aria-label="Next match"
        className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
      >
        <Icon className="size-4">{icons.chevronDown}</Icon>
      </button>
      <button type="button" onClick={closeSearch} aria-label="Close search" className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100">
        <Icon className="size-4">{icons.close}</Icon>
      </button>
    </div>
  );
}
