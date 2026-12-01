"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { markSelection } from "@/lib/annotate/actions";
import { canMove, moved } from "@/lib/annotate/geometry";
import { searchSession } from "@/lib/annotate/searchSession";
import {
  annotateSession,
  changeAnnotations,
  closeDocument,
  deleteAnnotation,
  redo,
  setTool,
  undo,
} from "@/lib/annotate/session";
import { TEXT_TOOLS } from "@/lib/annotate/types";
import { helpStore } from "./HelpPopover";
import { viewerBus } from "./layout";
import NotesPanel from "./NotesPanel";
import SearchBar, { openSearch } from "./SearchBar";
import Thumbnails from "./Thumbnails";
import { FileBar, ToolBar } from "./Toolbar";
import { TOOL_BY_KEY } from "./toolInfo";
import Viewer from "./Viewer";
import "./annotate.css";

function typingInField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

export default function Editor() {
  const s = useStore(annotateSession);
  const [touchSelection, setTouchSelection] = useState<{ x: number; y: number } | null>(null);
  const doc = s.doc!;

  // ---------- Keyboard shortcuts ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typingInField(e.target)) return;
      const st = annotateSession.get();
      const key = e.key;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (mod && key.toLowerCase() === "f") {
        if (st.doc?.kind !== "pdf") return;
        e.preventDefault();
        openSearch();
      } else if (mod && (key === "=" || key === "+")) {
        e.preventDefault();
        viewerBus.zoomBy(1.25);
      } else if (mod && key === "-") {
        e.preventDefault();
        viewerBus.zoomBy(1 / 1.25);
      } else if (mod && key === "0") {
        e.preventDefault();
        annotateSession.set((x) => ({ ...x, zoom: "fit-width" }));
      } else if (mod || e.altKey) {
        return;
      } else if ((key === "Delete" || key === "Backspace") && st.selectedId) {
        e.preventDefault();
        deleteAnnotation(st.selectedId);
      } else if (key === "Escape") {
        if (searchSession.get().open) searchSession.set((x) => ({ ...x, open: false }));
        else if (st.selectedId) annotateSession.set((x) => ({ ...x, selectedId: null }));
        else setTool("select");
      } else if (key.startsWith("Arrow") && st.selectedId) {
        const a = st.annotations.find((x) => x.id === st.selectedId);
        if (!a || !canMove(a)) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
        const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
        changeAnnotations((list) => list.map((x) => (x.id === a.id ? moved(x, dx, dy) : x)), `nudge-${a.id}`);
      } else if (key === "?") {
        e.preventDefault();
        helpStore.set((h) => ({ open: !h.open }));
      } else {
        const tool = TOOL_BY_KEY[key.toLowerCase()];
        if (!tool) return;
        if (TEXT_TOOLS.has(tool) && st.doc?.kind === "image") return;
        e.preventDefault();
        setTool(tool);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------- Text tools: select text, and it's marked when you let go ----------
  useEffect(() => {
    let lastPointer = "mouse";
    const onDown = (e: PointerEvent) => {
      lastPointer = e.pointerType;
    };
    const onUp = (e: PointerEvent) => {
      const tool = annotateSession.get().tool;
      if (!TEXT_TOOLS.has(tool) || e.pointerType === "touch") return;
      // Let the browser finish the selection first.
      setTimeout(() => markSelection(tool), 0);
    };
    // On touch screens the selection is adjusted with handles, so offer a button instead.
    const onSelection = () => {
      const tool = annotateSession.get().tool;
      const sel = window.getSelection();
      if (lastPointer !== "touch" || !TEXT_TOOLS.has(tool) || !sel || sel.isCollapsed || !sel.rangeCount) {
        setTouchSelection(null);
        return;
      }
      const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
      if (!anchor?.closest("[data-text-layer]")) return setTouchSelection(null);
      const r = sel.getRangeAt(0).getBoundingClientRect();
      setTouchSelection({ x: r.left + r.width / 2, y: r.bottom });
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("selectionchange", onSelection);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, []);

  const toolName =
    s.tool === "underline" ? "Underline" : s.tool === "strike" ? "Cross out" : s.tool === "note-highlight" ? "Highlight + note" : "Highlight";

  return (
    <section className="flex h-[calc(100dvh-6rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <FileBar />
      <ToolBar />
      <div className="relative flex min-h-0 flex-1">
        {s.showThumbs && doc.pages.length > 1 && (
          <div className="hidden md:block">
            <Thumbnails pages={doc.pages} />
          </div>
        )}
        <div className={`relative min-w-0 flex-1 ${TEXT_TOOLS.has(s.tool) || s.tool === "select" ? "" : "fm-annotate-notext"}`}>
          <Viewer pages={doc.pages} />
          {doc.kind === "pdf" && <SearchBar numPages={doc.pages.length} />}
        </div>
        {s.showNotes && (
          <div className="absolute inset-y-0 right-0 z-30 shadow-xl sm:static sm:shadow-none">
            <NotesPanel />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-3 py-1.5 text-xs text-zinc-500">
        <span>Everything stays on your device. Nothing is uploaded.</span>
        <button
          type="button"
          onClick={() => {
            const unsaved = annotateSession.get().annotations.length > 0;
            if (!unsaved || window.confirm("Close this file? Your marks will be lost unless you've downloaded a copy.")) {
              searchSession.set((x) => ({ ...x, open: false, query: "", matches: [] }));
              closeDocument();
            }
          }}
          className="rounded-md px-2 py-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        >
          Close file
        </button>
      </div>

      {touchSelection && (
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            markSelection(annotateSession.get().tool);
            setTouchSelection(null);
          }}
          className="fixed z-50 -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white shadow-lg"
          style={{ left: touchSelection.x, top: touchSelection.y + 12 }}
        >
          {toolName}
        </button>
      )}
    </section>
  );
}
