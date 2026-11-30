"use client";

import { useId, useState, type CSSProperties } from "react";

type CompareSliderProps = {
  beforeSrc: string;
  afterSrc: string;
  /** Picture size, used to keep the frame the right shape. */
  width: number;
  height: number;
  beforeLabel?: string;
  afterLabel?: string;
  /**
   * Show only part of the picture, enlarged, so small differences are
   * easy to see. 1 = whole picture. `focus` picks which part (0–1).
   */
  zoom?: number;
  focus?: { x: number; y: number };
  /** Draw pixels crisply instead of smoothing them (for the "before" of an upscale). */
  pixelatedBefore?: boolean;
};

// Light grey checks so see-through areas are visible.
const CHECKERS: CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "conic-gradient(#f4f4f5 25%, transparent 0 50%, #f4f4f5 0 75%, transparent 0)",
  backgroundSize: "16px 16px",
};

export default function CompareSlider({
  beforeSrc,
  afterSrc,
  width,
  height,
  beforeLabel = "Before",
  afterLabel = "After",
  zoom = 1,
  focus = { x: 0.5, y: 0.5 },
  pixelatedBefore = false,
}: CompareSliderProps) {
  const [position, setPosition] = useState(50);
  const labelId = useId();
  const ratio = width / height;

  // When zoomed, both pictures are enlarged the same way around `focus`.
  const imageStyle: CSSProperties = {
    transform: zoom > 1 ? `scale(${zoom})` : undefined,
    transformOrigin: `${focus.x * 100}% ${focus.y * 100}%`,
  };

  return (
    <div>
      <div
        className="relative mx-auto overflow-hidden rounded-2xl border border-zinc-200 select-none"
        style={{
          ...CHECKERS,
          aspectRatio: `${width} / ${height}`,
          width: `min(100%, calc(65vh * ${ratio}))`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URLs, not optimisable */}
        <img
          src={afterSrc}
          alt={afterLabel}
          draggable={false}
          className="absolute inset-0 size-full object-contain"
          style={imageStyle}
        />
        <div
          className="absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob: URLs, not optimisable */}
          <img
            src={beforeSrc}
            alt={beforeLabel}
            draggable={false}
            className="absolute inset-0 size-full object-contain"
            style={{
              ...CHECKERS,
              ...imageStyle,
              imageRendering: pixelatedBefore ? "pixelated" : undefined,
            }}
          />
        </div>

        {/* Divider line and handle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(24,24,27,0.15)]"
          style={{ left: `${position}%` }}
        >
          <span className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-zinc-700 shadow-md">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />
            </svg>
          </span>
        </div>

        <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-zinc-900/70 px-2.5 py-1 text-xs font-medium text-white">
          {beforeLabel}
        </span>
        <span className="pointer-events-none absolute top-3 right-3 rounded-full bg-zinc-900/70 px-2.5 py-1 text-xs font-medium text-white">
          {afterLabel}
        </span>

        {/* An invisible slider on top does the dragging, and works with the keyboard too. */}
        <label id={labelId} className="sr-only">
          Drag to compare {beforeLabel.toLowerCase()} and {afterLabel.toLowerCase()}
        </label>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value))}
          aria-labelledby={labelId}
          className="absolute inset-0 size-full cursor-ew-resize opacity-0"
        />
      </div>
      <p className="mt-2 text-center text-xs text-zinc-400">
        Drag the slider to compare
      </p>
    </div>
  );
}
