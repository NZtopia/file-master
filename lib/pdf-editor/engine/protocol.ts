/** Messages between the editor page (engine/client.ts) and its worker (engine/worker.ts). */
import type { AssembleOptions, EditorErrorCode, OpenResult, PageEdits, PlanPage, Quarter, Rect, TextRun } from "./core";

export type Request =
  | { op: "open"; id: string; file: Blob; password?: string }
  | { op: "close"; id: string }
  | { op: "render"; id: string; index: number; scale: number; rotate: Quarter; edits?: PageEdits }
  | { op: "text"; id: string; index: number }
  | { op: "search"; id: string; index: number; query: string }
  | { op: "assemble"; plan: PlanPage[]; options: AssembleOptions };

export type Rendered = { bitmap: ImageBitmap; width: number; height: number };

export type Result<R extends Request> = R extends { op: "open" }
  ? OpenResult
  : R extends { op: "render" }
    ? Rendered
    : R extends { op: "text" }
      ? TextRun[]
      : R extends { op: "search" }
        ? Rect[][]
        : R extends { op: "assemble" }
          ? ArrayBuffer
          : void;

/** Page → worker: a request, or "drop request n if it hasn't started". */
export type ToWorker = { n: number; request: Request } | { cancel: number };

/** Worker → page. `error.code` is an EditorErrorCode, or "failed" for anything unexpected. */
export type FromWorker =
  | { n: number; ok: true; value: unknown }
  | { n: number; ok: false; error: { code: EditorErrorCode | "failed" | "cancelled"; message: string } };
