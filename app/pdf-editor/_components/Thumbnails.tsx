"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { move, shownSize, type PageItem } from "@/lib/pdf-editor/model";
import { change, editor, insertFile, select } from "@/lib/pdf-editor/session";
import { PageImage } from "./PageView";

const DRAG_TYPE = "application/x-filemaster-pages";

/** Becomes true once the element has scrolled near the visible area. */
function useNearScreen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), {
      rootMargin: "400px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, seen];
}

function Thumb({
  item,
  position,
  box,
  selected,
  current,
  dragging,
  onOpen,
  onDragStartItem,
}: {
  item: PageItem;
  position: number;
  box: { w: number; h: number };
  selected: boolean;
  current: boolean;
  dragging: boolean;
  onOpen: (position: number) => void;
  onDragStartItem: (e: React.DragEvent, item: PageItem) => void;
}) {
  const s = useStore(editor);
  const [ref, near] = useNearScreen<HTMLButtonElement>();
  const size = shownSize(item, s.sources);
  const scale = Math.min(box.w / size.width, box.h / size.height);
  const label = `Page ${position + 1}${"blank" in item ? " (blank)" : ""}`;

  return (
    <button
      ref={ref}
      type="button"
      draggable
      data-key={item.key}
      data-position={position}
      aria-label={label}
      aria-pressed={selected}
      onDragStart={(e) => onDragStartItem(e, item)}
      onClick={(e) => select(item.key, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })}
      onDoubleClick={() => onOpen(position)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(position);
      }}
      className={`group flex flex-col items-center gap-1.5 rounded-xl p-2 outline-none transition focus-visible:ring-2 focus-visible:ring-accent ${
        selected ? "bg-accent-soft/60" : "hover:bg-zinc-100"
      } ${dragging ? "opacity-40" : ""}`}
    >
      <span className="flex items-center justify-center" style={{ width: box.w, height: box.h }}>
        <span
          className={`block shadow-[0_1px_3px_rgba(0,0,0,0.15)] ring-offset-2 transition ${
            selected ? "ring-2 ring-accent" : current ? "ring-2 ring-zinc-300" : ""
          }`}
        >
          <PageImage item={item} sources={s.sources} scale={scale} active={near} />
        </span>
      </span>
      <span className={`text-xs tabular-nums ${selected ? "font-semibold text-accent-strong" : "text-zinc-500"}`}>{position + 1}</span>
    </button>
  );
}

/**
 * Page thumbnails: a column in the sidebar, or a grid for organising.
 * Drag to reorder (several at once if several are selected), or drop PDF
 * files between pages to insert them there.
 */
export default function Thumbnails({ grid = false, onOpen }: { grid?: boolean; onOpen: (position: number) => void }) {
  const s = useStore(editor);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [draggingKeys, setDraggingKeys] = useState<Set<string>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const box = grid ? { w: 150, h: 196 } : { w: 104, h: 136 };
  const selected = new Set(s.selected);

  // Keep the current page's thumbnail in view as the document scrolls.
  const current = s.current;
  useEffect(() => {
    if (grid) return;
    const el = list.current?.querySelector<HTMLElement>(`[data-position="${current}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [current, grid]);

  function startDrag(e: React.DragEvent, item: PageItem) {
    const keys = selected.has(item.key) ? new Set(s.selected) : new Set([item.key]);
    if (!selected.has(item.key)) select(item.key);
    setDraggingKeys(keys);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_TYPE, [...keys].join(","));
  }

  /** Where a drop at this pointer position would go (before which page). */
  function dropIndex(e: React.DragEvent): number | null {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-position]");
    if (!target) return s.pages.length;
    const position = Number(target.dataset.position);
    const r = target.getBoundingClientRect();
    const after = grid ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    return position + (after ? 1 : 0);
  }

  const isOurs = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE);
  const isFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  function onDrop(e: React.DragEvent) {
    const at = dropIndex(e);
    setDropAt(null);
    setDraggingKeys(new Set());
    if (at === null) return;
    if (isOurs(e)) {
      e.preventDefault();
      const keys = new Set(e.dataTransfer.getData(DRAG_TYPE).split(",").filter(Boolean));
      change((pages) => move(pages, keys, at), [...keys]);
    } else if (isFiles(e)) {
      e.preventDefault();
      const files = [...e.dataTransfer.files].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
      void (async () => {
        let next = at;
        for (const f of files) {
          const before = editor.get().pages.length;
          await insertFile(f, next);
          next += editor.get().pages.length - before;
        }
      })();
    }
  }

  // Arrow keys move between pages (Shift extends the selection).
  function onKeyDown(e: React.KeyboardEvent) {
    const focused = (e.target as HTMLElement).closest<HTMLElement>("[data-position]");
    if (!focused) return;
    const position = Number(focused.dataset.position);
    const perRow = grid && list.current ? Math.max(1, Math.round(list.current.clientWidth / (box.w + 24))) : 1;
    const step: Record<string, number> = grid
      ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow }
      : { ArrowUp: -1, ArrowDown: 1 };
    let next = position + (step[e.key] ?? 0);
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = s.pages.length - 1;
    if (next === position || next < 0 || next >= s.pages.length) return;
    e.preventDefault();
    const key = s.pages[next].key;
    select(key, { range: e.shiftKey });
    list.current?.querySelector<HTMLElement>(`[data-position="${next}"]`)?.focus();
    if (!grid) onOpen(next);
  }

  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Pages"
      aria-multiselectable="true"
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        if (!isOurs(e) && !isFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = isOurs(e) ? "move" : "copy";
        setDropAt(dropIndex(e));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
      }}
      onDrop={onDrop}
      onDragEnd={() => {
        setDropAt(null);
        setDraggingKeys(new Set());
      }}
      className={grid ? "flex flex-wrap content-start gap-3 p-4" : "flex flex-col items-center gap-1 px-2 py-3"}
    >
      {s.pages.map((item, i) => (
        <div key={item.key} className="relative">
          {dropAt === i && (
            <span
              aria-hidden="true"
              className={`absolute z-10 rounded-full bg-accent ${grid ? "-left-2 top-2 bottom-2 w-1" : "-top-1 left-2 right-2 h-1"}`}
            />
          )}
          <Thumb
            item={item}
            position={i}
            box={box}
            selected={selected.has(item.key)}
            current={i === s.current}
            dragging={draggingKeys.has(item.key)}
            onOpen={onOpen}
            onDragStartItem={startDrag}
          />
          {dropAt === s.pages.length && i === s.pages.length - 1 && (
            <span
              aria-hidden="true"
              className={`absolute z-10 rounded-full bg-accent ${grid ? "-right-2 top-2 bottom-2 w-1" : "-bottom-1 left-2 right-2 h-1"}`}
            />
          )}
        </div>
      ))}
    </div>
  );
}
