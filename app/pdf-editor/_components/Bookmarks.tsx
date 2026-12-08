"use client";

import { useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import type { Bookmark } from "@/lib/pdf-editor/engine/core";
import { editor } from "@/lib/pdf-editor/session";
import { Icon, icons } from "./icons";

/** Where a page of a source document is now (it may have moved or been deleted). */
function positionOf(src: string, page: number | null): number {
  if (page === null) return -1;
  return editor.get().pages.findIndex((p) => "src" in p && p.src === src && p.index === page);
}

function Node({ b, src, depth, onOpen }: { b: Bookmark; src: string; depth: number; onOpen: (position: number) => void }) {
  const [open, setOpen] = useState(depth === 0);
  const position = positionOf(src, b.page);
  const gone = b.page !== null && position < 0;
  return (
    <li>
      <div className="flex items-start gap-0.5" style={{ paddingLeft: depth * 12 }}>
        {b.children.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? `Collapse ${b.title}` : `Expand ${b.title}`}
            aria-expanded={open}
            className="mt-1 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Icon className={`size-3.5 transition ${open ? "rotate-90" : ""}`}>{icons.chevronRight}</Icon>
          </button>
        ) : (
          <span className="w-[18px] shrink-0" />
        )}
        <button
          type="button"
          disabled={position < 0}
          onClick={() => onOpen(position)}
          title={gone ? "This page was removed" : undefined}
          className="min-w-0 flex-1 rounded-md px-1.5 py-1 text-left text-sm text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-default disabled:text-zinc-400 disabled:hover:bg-transparent"
        >
          <span className="line-clamp-2">{b.title || "Untitled"}</span>
        </button>
        {position >= 0 && <span className="mt-1 shrink-0 text-xs tabular-nums text-zinc-400">{position + 1}</span>}
      </div>
      {open && b.children.length > 0 && (
        <ul>
          {b.children.map((c, i) => (
            <Node key={i} b={c} src={src} depth={depth + 1} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The bookmarks (outline) of the PDF that was opened. */
export default function Bookmarks({ onOpen }: { onOpen: (position: number) => void }) {
  const s = useStore(editor);
  const primary = Object.values(s.sources)[0];
  if (!primary || primary.bookmarks.length === 0) {
    return <p className="px-4 py-6 text-sm text-zinc-500">This PDF has no bookmarks.</p>;
  }
  return (
    <ul className="px-2 py-3">
      {primary.bookmarks.map((b, i) => (
        <Node key={i} b={b} src={primary.id} depth={0} onOpen={onOpen} />
      ))}
    </ul>
  );
}
