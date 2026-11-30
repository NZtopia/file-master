"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { CloseIcon } from "@/components/icons";
import { formatBytes } from "@/lib/format";
import Spinner from "../_components/Spinner";
import AnimatedBytes from "./AnimatedBytes";

export type ViewerItem = {
  id: string;
  name: string;
  originalSize: number;
  beforeSrc: string;
  afterSrc: string;
  /** Size of the original picture; both sides are shown at this size. */
  width: number;
  height: number;
  /** Size to show for the compressed side: exact, estimated, or unknown. */
  compressed: { size: number; approx: boolean; kept: boolean } | null;
  /** A new version is being made (e.g. the quality slider just moved). */
  working: boolean;
  download: { url: string; name: string } | null;
};

type Props = {
  items: ViewerItem[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  quality: number;
  qualityMin: number;
  qualityMax: number;
  qualityDisabled: boolean;
  onQuality: (quality: number) => void;
};

/** How the picture sits in the viewer: scale (screen px per picture px) and offset. */
type Transform = { s: number; x: number; y: number };
type View = { mode: "fit" } | ({ mode: "free" } & Transform);
type Size = { w: number; h: number };
type Point = { x: number; y: number };
type Gesture =
  | { kind: "divider" }
  | { kind: "pan"; from: Point; start: Transform }
  | { kind: "pinch"; dist: number; mid: Point; start: Transform };

const MAX_ZOOM = 8;

const CHECKERS: CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "conic-gradient(#f4f4f5 25%, transparent 0 50%, #f4f4f5 0 75%, transparent 0)",
  backgroundSize: "16px 16px",
};

function fitTransform(stage: Size, iw: number, ih: number): Transform {
  const s = Math.min(stage.w / iw, stage.h / ih);
  return { s, x: (stage.w - iw * s) / 2, y: (stage.h - ih * s) / 2 };
}

/** Keeps the picture covering the viewer when zoomed in, and centred when it's smaller. */
function clampTransform(t: Transform, stage: Size, iw: number, ih: number): Transform {
  const dw = iw * t.s;
  const dh = ih * t.s;
  const x = dw <= stage.w ? (stage.w - dw) / 2 : Math.min(0, Math.max(stage.w - dw, t.x));
  const y = dh <= stage.h ? (stage.h - dh) / 2 : Math.min(0, Math.max(stage.h - dh, t.y));
  return { s: t.s, x, y };
}

/** Zooms to scale `s`, keeping the point (cx, cy) on screen still. */
function zoomAround(cur: Transform, s: number, cx: number, cy: number, stage: Size, iw: number, ih: number): View {
  const fit = fitTransform(stage, iw, ih);
  const ns = Math.min(MAX_ZOOM, Math.max(Math.min(fit.s, 1), s));
  if (Math.abs(ns - fit.s) <= fit.s * 0.01) return { mode: "fit" };
  const x = cx - (cx - cur.x) * (ns / cur.s);
  const y = cy - (cy - cur.y) * (ns / cur.s);
  return { mode: "free", ...clampTransform({ s: ns, x, y }, stage, iw, ih) };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Full-screen before/after viewer with zoom and pan. Both sides always
 * show exactly the same spot, so differences are easy to find.
 */
export default function CompareViewer({
  items,
  index,
  onIndex,
  onClose,
  quality,
  qualityMin,
  qualityMax,
  qualityDisabled,
  onQuality,
}: Props) {
  const item = items[index];
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ mode: "fit" });
  const [divider, setDivider] = useState(0.5);
  const [grabbing, setGrabbing] = useState(false);

  const iw = item.width;
  const ih = item.height;
  const ready = stage.w > 0 && stage.h > 0;
  const fit = ready ? fitTransform(stage, iw, ih) : { s: 1, x: 0, y: 0 };
  const t: Transform = view.mode === "fit" ? fit : clampTransform(view, stage, iw, ih);
  const zoomedIn = ready && (iw * t.s > stage.w + 1 || ih * t.s > stage.h + 1);

  // Latest values for event handlers that live outside React's render.
  const live = useRef({ t, stage, iw, ih, zoomedIn });
  useLayoutEffect(() => {
    live.current = { t, stage, iw, ih, zoomedIn };
  });

  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const downOnBackdrop = useRef(false);

  // Open as a modal (moves focus in, makes the page behind inert) and
  // stop the page behind from scrolling without losing its position.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Start on the Close button, so Esc/Enter/Tab all behave as expected.
    closeRef.current?.focus();
    const html = document.documentElement;
    const before = { overflow: html.style.overflow, paddingRight: html.style.paddingRight };
    const scrollbar = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    if (scrollbar > 0) html.style.paddingRight = `${scrollbar}px`;
    return () => {
      dialog.close();
      html.style.overflow = before.overflow;
      html.style.paddingRight = before.paddingRight;
    };
  }, []);

  // Track the viewer's size so "Fit" always fills it.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setStage({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function zoomTo(getScale: (cur: Transform) => number, cx?: number, cy?: number) {
    setView((prev) => {
      const { stage, iw, ih } = live.current;
      const cur = prev.mode === "fit" ? fitTransform(stage, iw, ih) : prev;
      return zoomAround(cur, getScale(cur), cx ?? stage.w / 2, cy ?? stage.h / 2, stage, iw, ih);
    });
  }

  // Scroll-wheel / trackpad zoom. Needs a non-passive listener so the page doesn't scroll.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault();
    const rect = stageRef.current!.getBoundingClientRect();
    // Trackpad pinches arrive as wheel events with ctrlKey and small deltas.
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    zoomTo((cur) => cur.s * factor, e.clientX - rect.left, e.clientY - rect.top);
  });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => onWheel(e);
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  function goTo(next: number) {
    if (next < 0 || next >= items.length || next === index) return;
    setView({ mode: "fit" });
    setDivider(0.5);
    onIndex(next);
  }

  // ---------- Mouse / touch ----------

  function localPoint(e: PointerEvent): Point {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return; // previous / next arrows
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = localPoint(e);
    pointers.current.set(e.pointerId, p);
    const cur = live.current.t;

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", dist: distance(a, b), mid: midpoint(a, b), start: cur };
      setGrabbing(false);
    } else if (target.closest("[data-divider]")) {
      gesture.current = { kind: "divider" };
    } else if (live.current.zoomedIn) {
      gesture.current = { kind: "pan", from: p, start: cur };
      setGrabbing(true);
    } else {
      gesture.current = { kind: "divider" };
      setDivider(clamp01(p.x / live.current.stage.w));
    }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    const p = localPoint(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    const { stage, iw, ih } = live.current;
    if (!g) return;

    if (g.kind === "divider") {
      setDivider(clamp01(p.x / stage.w));
    } else if (g.kind === "pan") {
      const moved = { s: g.start.s, x: g.start.x + p.x - g.from.x, y: g.start.y + p.y - g.from.y };
      setView({ mode: "free", ...clampTransform(moved, stage, iw, ih) });
    } else if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = midpoint(a, b);
      const s = g.start.s * (distance(a, b) / g.dist);
      // Zoom around where the fingers started, and follow them as they move.
      const anchored = zoomAround(g.start, s, g.mid.x, g.mid.y, stage, iw, ih);
      if (anchored.mode === "fit") {
        setView(anchored);
      } else {
        const shifted = { s: anchored.s, x: anchored.x + mid.x - g.mid.x, y: anchored.y + mid.y - g.mid.y };
        setView({ mode: "free", ...clampTransform(shifted, stage, iw, ih) });
      }
    }
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      gesture.current = null;
      setGrabbing(false);
    } else if (gesture.current?.kind === "pinch") {
      // One finger lifted: carry on panning with the other.
      const [rest] = [...pointers.current.values()];
      gesture.current = { kind: "pan", from: rest, start: live.current.t };
    }
  }

  // ---------- Keyboard ----------

  function onDividerKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    let next: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = divider - step;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = divider + step;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation(); // don't also switch pictures
    setDivider(clamp01(next));
  }

  function onDialogKey(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    if (el.closest("[data-divider]") || el.tagName === "INPUT" || el.tagName === "SELECT") return;
    if (e.key === "ArrowLeft") goTo(index - 1);
    else if (e.key === "ArrowRight") goTo(index + 1);
    else if (e.key === "+" || e.key === "=") zoomTo((cur) => cur.s * 1.25);
    else if (e.key === "-" || e.key === "_") zoomTo((cur) => cur.s / 1.25);
    else if (e.key === "0") setView({ mode: "fit" });
    else return;
    e.preventDefault();
  }

  // ---------- Drawing ----------

  const imageStyle: CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    width: iw * t.s,
    height: ih * t.s,
    maxWidth: "none",
    transform: `translate(${t.x}px, ${t.y}px)`,
    // From 200% up, show real pixels so compression blockiness is visible.
    imageRendering: t.s >= 2 ? "pixelated" : "auto",
  };

  const zoomButtons = [
    { label: "Fit", active: view.mode === "fit", onClick: () => setView({ mode: "fit" }) },
    { label: "100%", active: Math.abs(t.s - 1) < 0.005, onClick: () => zoomTo(() => 1) },
    { label: "200%", active: Math.abs(t.s - 2) < 0.005, onClick: () => zoomTo(() => 2) },
  ];

  const c = item.compressed;
  const pct = Math.round(quality * 100);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // Esc: let the page close it, so state stays in sync
        onClose();
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && downOnBackdrop.current) onClose();
      }}
      onKeyDown={onDialogKey}
      className="fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none bg-transparent p-2 backdrop:bg-zinc-950/70 sm:p-6"
    >
      <div className="mx-auto flex h-full max-w-[1600px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* ---------- Top bar ---------- */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-zinc-100 px-4 py-3">
          {/* On phones: name, Download, Close on top; zoom buttons on a second row. */}
          <div className="order-1 min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-sm font-semibold text-zinc-900">
              {item.name}
            </h2>
            {items.length > 1 && (
              <p className="text-xs text-zinc-500">
                {index + 1} of {items.length}
              </p>
            )}
          </div>

          <div className="order-4 flex basis-full items-center gap-3 sm:order-2 sm:basis-auto">
          <div role="group" aria-label="Zoom" className="flex items-center rounded-lg border border-zinc-200 p-0.5">
            {zoomButtons.map((b) => (
              <button
                key={b.label}
                type="button"
                aria-pressed={b.active}
                onClick={b.onClick}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-accent ${
                  b.active ? "bg-accent-soft text-accent-strong" : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
          <span className="w-11 text-xs tabular-nums text-zinc-500 sm:text-right" aria-live="polite">
            {Math.round(t.s * 100)}%
          </span>
          </div>

          {item.download ? (
            <a
              href={item.download.url}
              download={item.download.name}
              className="order-2 shrink-0 sm:order-3 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-900 transition hover:border-zinc-300"
            >
              Download
            </a>
          ) : (
            <button
              type="button"
              disabled
              aria-label="Download (getting it ready)"
              className="relative order-2 shrink-0 cursor-wait sm:order-3 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-400"
            >
              <span className="invisible">Download</span>
              <span className="absolute inset-0 flex items-center justify-center">
                <Spinner className="size-4" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            ref={closeRef}
            aria-label="Close"
            className="order-3 shrink-0 sm:order-4 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>

        {/* ---------- Picture ---------- */}
        <div
          ref={stageRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`relative min-h-0 flex-1 touch-none overflow-hidden select-none ${
            zoomedIn ? (grabbing ? "cursor-grabbing" : "cursor-grab") : "cursor-ew-resize"
          }`}
          style={CHECKERS}
        >
          {ready && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URL */}
              <img src={item.afterSrc} alt={`Compressed ${item.name}`} draggable={false} style={imageStyle} />
              <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - divider) * 100}% 0 0)` }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URL */}
                <img
                  src={item.beforeSrc}
                  alt={`Original ${item.name}`}
                  draggable={false}
                  style={{ ...imageStyle, ...CHECKERS }}
                />
              </div>
            </>
          )}

          {/* Divider: drag it, or focus it and use the arrow keys. */}
          <div
            data-divider
            role="slider"
            tabIndex={0}
            aria-label="Divider between original and compressed"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(divider * 100)}
            aria-valuetext={`${Math.round(divider * 100)}% original`}
            onKeyDown={onDividerKey}
            className="group absolute inset-y-0 z-10 w-8 -translate-x-1/2 cursor-ew-resize focus-visible:outline-none"
            style={{ left: `${divider * 100}%` }}
          >
            <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(24,24,27,0.2)]" />
            <span className="absolute top-1/2 left-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-zinc-700 shadow-md group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />
              </svg>
            </span>
          </div>

          {/* Labels */}
          <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-zinc-900/75 px-3 py-1 text-xs font-medium text-white">
            Original · {formatBytes(item.originalSize)}
          </span>
          <span className="pointer-events-none absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-full bg-zinc-900/75 px-3 py-1 text-xs font-medium text-white">
            {item.working && <Spinner className="size-3" />}
            Compressed ·{" "}
            {c ? (
              c.kept ? (
                "kept original"
              ) : (
                <span>
                  {c.approx && "~"}
                  <AnimatedBytes value={c.size} animate={!c.approx} />
                </span>
              )
            ) : (
              "working…"
            )}
          </span>

          {/* Previous / next */}
          {items.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index === 0}
                aria-label="Previous picture"
                className="absolute top-1/2 left-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-700 shadow-md transition hover:bg-white disabled:opacity-0"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={index === items.length - 1}
                aria-label="Next picture"
                className="absolute top-1/2 right-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-700 shadow-md transition hover:bg-white disabled:opacity-0"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </>
          )}
        </div>

        {/* ---------- Bottom bar: quality ---------- */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-zinc-100 px-4 py-3">
          <div className={`flex min-w-[260px] flex-1 items-center gap-3 ${qualityDisabled ? "opacity-50" : ""}`}>
            <label htmlFor="viewer-quality" className="text-sm font-medium text-zinc-900">
              Quality
            </label>
            <span className="hidden text-xs text-zinc-500 sm:inline">Smaller file</span>
            <input
              id="viewer-quality"
              type="range"
              min={qualityMin}
              max={qualityMax}
              step={1}
              value={pct}
              disabled={qualityDisabled}
              aria-valuetext={`${pct}% quality`}
              onChange={(e) => onQuality(Number(e.target.value) / 100)}
              className="min-w-0 flex-1 accent-accent disabled:cursor-not-allowed"
            />
            <span className="hidden text-xs text-zinc-500 sm:inline">Better quality</span>
            <span className="w-10 text-right text-sm font-semibold tabular-nums text-zinc-900">
              {qualityDisabled ? "—" : `${pct}%`}
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            {qualityDisabled
              ? "PNG keeps every detail, so quality can't be changed."
              : "Scroll or pinch to zoom · drag to look around"}
            {items.length > 1 && " · ← → for other pictures"}
          </p>
        </div>
      </div>
    </dialog>
  );
}
