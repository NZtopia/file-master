"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { blankLike, duplicate, insert, remove, rotate } from "@/lib/pdf-editor/model";
import { closeSearch, openSearch, search } from "@/lib/pdf-editor/search";
import {
  change,
  clearSelection,
  closeDocument,
  dismissToast,
  editor,
  insertFile,
  redo,
  selectAll,
  setNotice,
  setZoom,
  showToast,
  targetKeys,
  undo,
  type Zoom,
} from "@/lib/pdf-editor/session";
import { shownZoom, viewerBus } from "@/lib/pdf-editor/viewerBus";
import Bookmarks from "./Bookmarks";
import { CloseDialog, ExtractDialog, ResizeDialog, SaveDialog, SplitDialog } from "./Dialogs";
import { Icon, icons } from "./icons";
import SearchBar from "./SearchBar";
import Thumbnails from "./Thumbnails";
import Viewer from "./Viewer";
import "./pdf-editor.css";

type DialogName = "save" | "extract" | "split" | "close" | "resize" | null;

function typingInField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  children,
  pressed,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={`flex size-9 items-center justify-center rounded-lg transition focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-35 ${
        pressed ? "bg-accent-soft text-accent-strong" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      }`}
    >
      {children}
    </button>
  );
}

function PageTool({ label, icon, onClick, disabled }: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-35"
    >
      <Icon className="size-4">{icon}</Icon>
      {label}
    </button>
  );
}

const ZOOMS: [Zoom, string][] = [
  ["fit-width", "Fit width"],
  ["fit-page", "Fit page"],
  [0.5, "50%"],
  [0.75, "75%"],
  [1, "100%"],
  [1.25, "125%"],
  [1.5, "150%"],
  [2, "200%"],
  [3, "300%"],
  [4, "400%"],
];

export default function Editor() {
  const s = useStore(editor);
  const searching = useStore(search).open;
  const [dialog, setDialog] = useState<DialogName>(null);
  const [panel, setPanel] = useState<"pages" | "bookmarks">("pages");
  const [organize, setOrganize] = useState(false);
  const [pageInput, setPageInput] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const insertAt = useRef(0);

  const targets = targetKeys(s);
  const targetCount = targets.size;
  const lastTarget = Math.max(-1, ...s.pages.map((p, i) => (targets.has(p.key) ? i : -1)));
  const targetLabel =
    s.selected.length > 1 ? `${s.selected.length} pages selected` : `Page ${(lastTarget >= 0 ? lastTarget : s.current) + 1}`;
  const primary = Object.values(s.sources)[0];

  // Status messages close themselves after a while.
  const toast = s.toast;
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(dismissToast, 8000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- Page actions ----------
  const actions = {
    rotate(turns: number) {
      change((pages) => rotate(pages, targetKeys(), turns));
    },
    remove() {
      const keys = targetKeys();
      const ok = change((pages) => remove(pages, keys), []);
      if (ok) showToast({ message: `${keys.size === 1 ? "Page" : `${keys.size} pages`} deleted.`, action: { label: "Undo", run: undo } });
      else if (keys.size > 0) setNotice("A PDF needs at least one page, so that can't be deleted.");
    },
    duplicate() {
      const keys = targetKeys();
      let copies: string[] = [];
      change((pages) => {
        const r = duplicate(pages, keys);
        copies = r.copies;
        return r.items;
      });
      if (copies.length) editor.set((x) => ({ ...x, selected: copies }));
    },
    blank() {
      const st = editor.get();
      const after = Math.max(-1, ...st.pages.map((p, i) => (targetKeys(st).has(p.key) ? i : -1)));
      const page = blankLike(st.pages[after] ?? st.pages[st.current], st.sources);
      change((pages) => insert(pages, after + 1, [page]), [page.key]);
      requestAnimationFrame(() => viewerBus.scrollToPage(after + 1, true));
    },
    insertPdf() {
      const st = editor.get();
      insertAt.current = Math.max(-1, ...st.pages.map((p, i) => (targetKeys(st).has(p.key) ? i : -1))) + 1;
      fileInput.current?.click();
    },
  };

  const openPage = (position: number) => {
    if (organize) setOrganize(false);
    requestAnimationFrame(() => viewerBus.scrollToPage(position, false));
  };

  // ---------- Keyboard shortcuts ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || editor.get().password) return;
      if (typingInField(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const inPages = !!(e.target as HTMLElement | null)?.closest?.('[role="listbox"]');
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        redo();
      } else if (mod && key === "s") {
        e.preventDefault();
        setDialog("save");
      } else if (mod && key === "f") {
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
        setZoom("fit-width");
      } else if (mod && key === "d") {
        e.preventDefault();
        actions.duplicate();
      } else if (mod && key === "a" && inPages) {
        e.preventDefault();
        selectAll();
      } else if (mod || e.altKey) {
        return;
      } else if ((key === "delete" || key === "backspace") && editor.get().selected.length > 0) {
        e.preventDefault();
        actions.remove();
      } else if (key === "r") {
        e.preventDefault();
        actions.rotate(e.shiftKey ? -1 : 1);
      } else if (key === "escape") {
        if (search.get().open) closeSearch();
        else if (editor.get().selected.length) clearSelection();
        else if (organize) setOrganize(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const zoomPercent = useStore(shownZoom);

  return (
    <section className="flex h-[calc(100dvh-6rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-zinc-100 px-3 py-2">
        <div className="mr-2 min-w-0 flex-1 basis-40">
          <p className="truncate text-sm font-semibold text-zinc-900" title={s.name}>
            {s.name}
          </p>
          <p className="text-xs text-zinc-500">
            {s.pages.length} {s.pages.length === 1 ? "page" : "pages"}
            {primary?.encrypted ? " · password-protected" : ""}
            {s.clean ? "" : " · not yet downloaded"}
          </p>
        </div>

        <div className="flex items-center">
          <ToolButton label="Undo" shortcut="Ctrl+Z" onClick={undo} disabled={s.past.length === 0}>
            <Icon>{icons.undo}</Icon>
          </ToolButton>
          <ToolButton label="Redo" shortcut="Ctrl+Y" onClick={redo} disabled={s.future.length === 0}>
            <Icon>{icons.redo}</Icon>
          </ToolButton>
        </div>

        <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />

        <div className="flex items-center">
          <ToolButton label="Zoom out" shortcut="Ctrl+−" onClick={() => viewerBus.zoomBy(1 / 1.25)} disabled={organize}>
            <Icon>{icons.zoomOut}</Icon>
          </ToolButton>
          <select
            aria-label="Zoom"
            value={typeof s.zoom === "number" ? "custom" : s.zoom}
            disabled={organize}
            onChange={(e) => {
              const v = e.target.value;
              setZoom(v === "fit-width" || v === "fit-page" ? v : Number(v));
            }}
            className="h-9 rounded-lg bg-transparent px-1 text-sm tabular-nums text-zinc-700 outline-none hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-35"
          >
            {typeof s.zoom === "number" && <option value="custom">{Math.round(s.zoom * 100)}%</option>}
            {ZOOMS.map(([z, label]) => (
              <option key={String(z)} value={String(z)}>
                {typeof z === "string" ? `${label} (${zoomPercent}%)` : label}
              </option>
            ))}
          </select>
          <ToolButton label="Zoom in" shortcut="Ctrl++" onClick={() => viewerBus.zoomBy(1.25)} disabled={organize}>
            <Icon>{icons.zoomIn}</Icon>
          </ToolButton>
        </div>

        <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />

        <label className="flex items-center gap-1.5 text-sm text-zinc-500">
          <span className="sr-only">Go to page</span>
          <input
            value={pageInput || String(s.current + 1)}
            onFocus={(e) => {
              setPageInput(String(s.current + 1));
              e.target.select();
            }}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
            onBlur={() => setPageInput("")}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              const n = Number(pageInput);
              if (n >= 1 && n <= s.pages.length) openPage(n - 1);
              (e.target as HTMLInputElement).blur();
            }}
            inputMode="numeric"
            aria-label="Page number"
            className="h-8 w-12 rounded-lg border border-zinc-200 text-center tabular-nums text-zinc-900 outline-none focus:border-accent"
          />
          / {s.pages.length}
        </label>

        <span className="mx-1 h-6 w-px bg-zinc-200" aria-hidden="true" />

        <div className="flex items-center">
          <ToolButton label="Find" shortcut="Ctrl+F" onClick={() => (searching ? closeSearch() : openSearch())} pressed={searching}>
            <Icon>{icons.search}</Icon>
          </ToolButton>
          <ToolButton label="Organize pages" onClick={() => setOrganize(!organize)} pressed={organize}>
            <Icon>{icons.grid}</Icon>
          </ToolButton>
          <ToolButton label="Close" onClick={() => (s.clean ? void closeDocument() : setDialog("close"))}>
            <Icon>{icons.close}</Icon>
          </ToolButton>
        </div>

        <button
          type="button"
          onClick={() => setDialog("save")}
          title="Download (Ctrl+S)"
          className="ml-1 flex items-center gap-2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Icon className="size-4">{icons.download}</Icon>
          Download
        </button>
      </div>

      {/* Page tools */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-100 px-3 py-1.5">
        <span className="mr-2 shrink-0 text-xs font-medium text-zinc-500" aria-live="polite">
          {targetLabel}
        </span>
        <PageTool label="Rotate left" icon={icons.rotateLeft} onClick={() => actions.rotate(-1)} disabled={targetCount === 0} />
        <PageTool label="Rotate right" icon={icons.rotateRight} onClick={() => actions.rotate(1)} disabled={targetCount === 0} />
        <PageTool label="Duplicate" icon={icons.duplicate} onClick={actions.duplicate} disabled={targetCount === 0} />
        <PageTool label="Resize" icon={icons.resize} onClick={() => setDialog("resize")} disabled={targetCount === 0} />
        <PageTool
          label="Delete"
          icon={icons.trash}
          onClick={actions.remove}
          disabled={targetCount === 0 || targetCount >= s.pages.length}
        />
        <span className="mx-1 h-5 w-px shrink-0 bg-zinc-200" aria-hidden="true" />
        <PageTool label="Blank page" icon={icons.blankPage} onClick={actions.blank} />
        <PageTool label="Insert PDF" icon={icons.insertFile} onClick={actions.insertPdf} />
        <span className="mx-1 h-5 w-px shrink-0 bg-zinc-200" aria-hidden="true" />
        <PageTool label="Extract" icon={icons.extract} onClick={() => setDialog("extract")} />
        <PageTool label="Split" icon={icons.split} onClick={() => setDialog("split")} disabled={s.pages.length < 2} />
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* Sidebar */}
        {!organize && (
          <aside className="hidden w-[164px] shrink-0 flex-col border-r border-zinc-100 bg-zinc-50/60 sm:flex">
            <div className="flex border-b border-zinc-100 p-1" role="tablist">
              {(
                [
                  ["pages", "Pages", icons.pages],
                  ["bookmarks", "Bookmarks", icons.bookmark],
                ] as const
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={panel === id}
                  onClick={() => setPanel(id)}
                  className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium transition ${
                    panel === id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-900"
                  }`}
                >
                  <Icon className="size-3.5">{icon}</Icon>
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {panel === "pages" ? <Thumbnails onOpen={openPage} /> : <Bookmarks onOpen={openPage} />}
            </div>
          </aside>
        )}

        <div className="relative min-w-0 flex-1">
          {organize ? (
            <div className="h-full overflow-y-auto bg-zinc-50">
              <p className="px-5 pt-4 text-sm text-zinc-500">
                Drag pages to reorder them. Click to select, Ctrl+click or Shift+click to select several, double-click to open.
              </p>
              <Thumbnails grid onOpen={openPage} />
            </div>
          ) : (
            <Viewer />
          )}
          {!organize && <SearchBar />}
        </div>
      </div>

      {/* Status line */}
      <div className="flex min-h-8 items-center justify-between gap-3 border-t border-zinc-100 px-3 py-1.5 text-xs text-zinc-500">
        <span aria-live="polite" className="truncate">
          {s.notice ? (
            <span className="text-amber-800">
              {s.notice}{" "}
              <button type="button" onClick={() => setNotice(null)} className="underline underline-offset-2">
                Dismiss
              </button>
            </span>
          ) : toast ? (
            <span className="text-zinc-700">
              {toast.message}{" "}
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action!.run();
                    dismissToast();
                  }}
                  className="font-medium text-accent-strong underline underline-offset-2"
                >
                  {toast.action.label}
                </button>
              )}
            </span>
          ) : (
            "Everything happens on your device. Your PDF is never uploaded."
          )}
        </span>
        <span className="hidden shrink-0 sm:inline">R rotate · Delete remove · Ctrl+D duplicate · Ctrl+F find · Ctrl+S download</span>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void (async () => {
            let at = insertAt.current;
            for (const f of files) {
              const before = editor.get().pages.length;
              await insertFile(f, at);
              at += editor.get().pages.length - before;
            }
          })();
        }}
      />

      {dialog === "save" && <SaveDialog onClose={() => setDialog(null)} />}
      {dialog === "extract" && (
        <ExtractDialog
          initial={s.pages.flatMap((p, i) => (targets.has(p.key) ? [i + 1] : []))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "split" && <SplitDialog onClose={() => setDialog(null)} />}
      {dialog === "close" && <CloseDialog onClose={() => setDialog(null)} />}
      {dialog === "resize" && <ResizeDialog targets={targets} onClose={() => setDialog(null)} />}
    </section>
  );
}
