"use client";

import { useEffect, useRef, useState } from "react";
import type { TextRun } from "@/lib/pdf-editor/engine/core";
import { engine } from "@/lib/pdf-editor/engine/client";
import { cappedScale, quarterTransform } from "@/lib/pdf-editor/geometry";
import { cached, request } from "@/lib/pdf-editor/renderCache";
import { baseSize, contentPlacement, type PageItem, type Sources } from "@/lib/pdf-editor/model";
import { hits, pageId, search } from "@/lib/pdf-editor/search";
import { useStore } from "@/lib/image/sessionStore";

/**
 * The page drawn at `scale` CSS pixels per point. Asks for a sharp image
 * only while `active` (on screen); keeps showing the last one meanwhile.
 */
export function PageImage({
  item,
  sources,
  scale,
  active,
  className = "",
}: {
  item: PageItem;
  sources: Sources;
  scale: number;
  active: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const base = baseSize(item, sources);
  const turned = item.rotate % 2 === 1;
  const width = (turned ? base.height : base.width) * scale;
  const height = (turned ? base.width : base.height) * scale;
  const src = "src" in item ? item.src : null;
  const index = "src" in item ? item.index : -1;
  const size = "src" in item ? item.size : undefined;

  useEffect(() => {
    if (!active || src === null) return;
    const edits = size ? { size } : undefined;
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    // Rounded so small zoom changes reuse the same image.
    const want = Math.round(cappedScale(base.width, base.height, scale * dpr) * 100) / 100;
    const draw = (bitmap: ImageBitmap) => {
      const c = canvas.current;
      if (!c) return;
      c.width = bitmap.width;
      c.height = bitmap.height;
      c.getContext("2d")?.drawImage(bitmap, 0, 0);
    };
    const hit = cached(src, index, item.rotate, want, edits);
    if (hit) {
      draw(hit);
      return;
    }
    const job = request(src, index, item.rotate, want, edits);
    let live = true;
    job.promise.then((b) => live && draw(b)).catch(() => {});
    return () => {
      live = false;
      job.cancel();
    };
  }, [active, src, index, item.rotate, scale, base.width, base.height, size]);

  if (src === null) {
    return <div className={`bg-white ${className}`} style={{ width, height }} aria-label="Blank page" />;
  }
  return <canvas ref={canvas} className={`block bg-white ${className}`} style={{ width, height }} />;
}

const textCache = new Map<string, Promise<TextRun[]>>();
let measurer: CanvasRenderingContext2D | null = null;

function textWidth(text: string, fontPx: number): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return 0;
  measurer.font = `${fontPx}px sans-serif`;
  return measurer.measureText(text).width;
}

/**
 * Invisible text over the page image, so text can be selected and copied
 * (and found by the browser's own tools), plus search highlights.
 */
export function PageOverlay({
  item,
  sources,
  scale,
  position,
}: {
  item: PageItem;
  sources: Sources;
  scale: number;
  position: number;
}) {
  const [runs, setRuns] = useState<TextRun[] | null>(null);
  const s = useStore(search);
  const src = "src" in item ? item.src : null;
  const index = "src" in item ? item.index : -1;

  useEffect(() => {
    if (src === null) return;
    const key = pageId(src, index);
    let p = textCache.get(key);
    if (!p) {
      p = engine.text(src, index).catch(() => []);
      textCache.set(key, p);
    }
    let live = true;
    void p.then((r) => live && setRuns(r));
    return () => {
      live = false;
    };
  }, [src, index]);

  if (src === null) return null;
  const base = baseSize(item, sources);
  const w = base.width * scale;
  const h = base.height * scale;
  const own = sources[src]?.pages[index] ?? base;
  const place = contentPlacement(item, sources);
  const matches = s.found[pageId(src, index)] ?? [];
  // Which of this page's matches is the selected one, if any.
  let activeMatch = -1;
  if (matches.length) {
    const all = hits();
    const first = all.findIndex((h) => h.key === item.key);
    if (all[s.active]?.key === item.key) activeMatch = s.active - first;
  }

  return (
    <div
      className="absolute left-0 top-0 origin-top-left"
      style={{ width: w, height: h, transform: quarterTransform(item.rotate, w, h) }}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: own.width * scale,
          height: own.height * scale,
          transform: place.s === 1 && place.x === 0 && place.y === 0 ? undefined : `translate(${place.x * scale}px, ${place.y * scale}px) scale(${place.s})`,
        }}
      >
      {matches.map((rects, m) =>
        rects.map((r, k) => (
          <div
            key={`${m}-${k}`}
            data-match={m}
            className={`pdf-editor-hit absolute rounded-[2px] ${m === activeMatch ? "pdf-editor-hit-active" : ""}`}
            style={{ left: r.x * scale - 1, top: r.y * scale - 1, width: r.w * scale + 2, height: r.h * scale + 2 }}
          />
        )),
      )}
      <div className="pdf-editor-text absolute inset-0" data-page={position}>
        {runs?.map((r, i) => {
          const fontPx = Math.max(1, r.h * scale);
          const measured = textWidth(r.text, fontPx);
          const sx = measured > 0 ? (r.w * scale) / measured : 1;
          return (
            <span
              key={i}
              style={{
                left: r.x * scale,
                top: r.y * scale,
                fontSize: fontPx,
                transform: `scaleX(${sx})`,
              }}
            >
              {r.text}
              {r.endsLine ? "\n" : " "}
            </span>
          );
        })}
      </div>
      </div>
    </div>
  );
}
