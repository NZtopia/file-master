"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/lib/image/sessionStore";
import { PX_PER_POINT, turnRect } from "@/lib/pdf-editor/geometry";
import { baseSize, contentPlacement, shownSize } from "@/lib/pdf-editor/model";
import { editor, insertFile, setCurrent, setZoom, type Zoom } from "@/lib/pdf-editor/session";
import { shownZoom, viewerBus } from "@/lib/pdf-editor/viewerBus";
import { PageImage, PageOverlay } from "./PageView";

const GAP = 16;
const PAD = 24;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** CSS pixels per point for a zoom setting, given the area to fill. */
export function scaleFor(zoom: Zoom, sizes: { width: number; height: number }[], current: number, view: { w: number; h: number }) {
  if (typeof zoom === "number") return zoom * PX_PER_POINT;
  const widest = Math.max(1, ...sizes.map((p) => p.width));
  const fitWidth = Math.max(0.05, (view.w - 2 * PAD) / widest);
  if (zoom === "fit-width") return fitWidth;
  const page = sizes[current] ?? sizes[0] ?? { width: 612, height: 792 };
  return Math.max(0.05, Math.min((view.w - 2 * PAD) / page.width, (view.h - 2 * PAD) / page.height));
}

function isPdfDrag(e: React.DragEvent) {
  return [...e.dataTransfer.items].some((i) => i.kind === "file");
}

export default function Viewer() {
  const s = useStore(editor);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 800, h: 600 });
  const [scrollTop, setScrollTop] = useState(0);
  const [dropping, setDropping] = useState(false);

  const sizes = useMemo(() => s.pages.map((p) => shownSize(p, s.sources)), [s.pages, s.sources]);
  const scale = scaleFor(s.zoom, sizes, s.current, view);

  const layout = useMemo(() => {
    const widest = Math.max(0, ...sizes.map((p) => p.width)) * scale;
    const width = Math.max(view.w, widest + 2 * PAD);
    const tops: number[] = [];
    let y = PAD;
    for (const p of sizes) {
      tops.push(y);
      y += p.height * scale + GAP;
    }
    return { tops, width, height: y - GAP + PAD };
  }, [sizes, scale, view.w]);

  useEffect(() => {
    shownZoom.set(Math.round((scale / PX_PER_POINT) * 100));
  }, [scale]);

  // Size of the scrolling area.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setView({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const pageAt = useCallback(
    (y: number) => {
      let lo = 0;
      let hi = layout.tops.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (layout.tops[mid] <= y) lo = mid;
        else hi = mid - 1;
      }
      return Math.max(0, lo);
    },
    [layout],
  );

  // Keep the same spot in view when the zoom (scale) changes.
  const anchor = useRef<{ page: number; offset: number } | null>(null);
  const lastScale = useRef(scale);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || lastScale.current === scale) return;
    const a = anchor.current;
    lastScale.current = scale;
    if (!a || layout.tops[a.page] === undefined) return;
    el.scrollTop = layout.tops[a.page] + a.offset * scale - el.clientHeight / 2;
  }, [scale, layout]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    const mid = el.scrollTop + el.clientHeight / 2;
    const page = pageAt(mid);
    anchor.current = { page, offset: (mid - layout.tops[page]) / scale };
    setCurrent(page);
  };

  // Things other parts of the editor can ask for.
  useEffect(() => {
    viewerBus.scrollToPage = (position, smooth) => {
      const el = scroller.current;
      if (!el || layout.tops[position] === undefined) return;
      el.scrollTo({ top: layout.tops[position] - PAD / 2, behavior: smooth ? "smooth" : "auto" });
      setCurrent(position);
    };
    viewerBus.reveal = (position, rect) => {
      const el = scroller.current;
      if (!el || layout.tops[position] === undefined) return;
      const top = layout.tops[position] + rect.y * scale;
      const bottom = top + rect.h * scale;
      if (top < el.scrollTop + 40 || bottom > el.scrollTop + el.clientHeight - 40) {
        el.scrollTo({ top: top - el.clientHeight / 3, behavior: "smooth" });
      }
      const left = (layout.width - sizes[position].width * scale) / 2 + rect.x * scale;
      if (left < el.scrollLeft || left > el.scrollLeft + el.clientWidth - 40) el.scrollTo({ left: left - el.clientWidth / 3 });
    };
    viewerBus.zoomBy = (factor) => {
      const current = scale / PX_PER_POINT;
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(current * factor * 100) / 100)));
    };
  }, [layout, scale, sizes]);

  // Ctrl + mouse wheel / trackpad pinch zooms.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      viewerBus.zoomBy(Math.exp(-e.deltaY / 300));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Draw pages near the screen only.
  const first = pageAt(scrollTop - view.h);
  const last = pageAt(scrollTop + 2 * view.h);

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      onDragOver={(e) => {
        if (!isPdfDrag(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!isPdfDrag(e)) return;
        e.preventDefault();
        setDropping(false);
        const files = [...e.dataTransfer.files].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
        // Insert after the page in view, keeping the order they were dropped in.
        let at = editor.get().current + 1;
        void (async () => {
          for (const f of files) {
            const before = editor.get().pages.length;
            await insertFile(f, at);
            at += editor.get().pages.length - before;
          }
        })();
      }}
      className={`pdf-editor-viewer relative h-full overflow-auto bg-zinc-100 ${dropping ? "ring-4 ring-inset ring-accent/40" : ""}`}
      tabIndex={-1}
      aria-label="Document"
    >
      <div className="relative" style={{ width: layout.width, height: layout.height }}>
        {s.pages.map((item, i) => {
          if (i < first || i > last) return null;
          const size = sizes[i];
          return (
            <div
              key={item.key}
              data-position={i}
              className="absolute bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_24px_-12px_rgba(0,0,0,0.25)]"
              style={{
                top: layout.tops[i],
                left: (layout.width - size.width * scale) / 2,
                width: size.width * scale,
                height: size.height * scale,
              }}
            >
              <PageImage item={item} sources={s.sources} scale={scale} active />
              <PageOverlay item={item} sources={s.sources} scale={scale} position={i} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A search match's box, turned the way its page is shown (for scrolling to it). */
export function shownRect(position: number, rect: { x: number; y: number; w: number; h: number }) {
  const s = editor.get();
  const item = s.pages[position];
  if (!item || "blank" in item) return rect;
  const p = contentPlacement(item, s.sources);
  const placed = { x: rect.x * p.s + p.x, y: rect.y * p.s + p.y, w: rect.w * p.s, h: rect.h * p.s };
  const base = baseSize(item, s.sources);
  return turnRect(placed, item.rotate, base.width, base.height);
}
