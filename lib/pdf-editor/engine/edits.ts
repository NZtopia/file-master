/**
 * Changes made to a page's content. Shared by the page and the engine, so
 * kept free of the engine itself (importing this doesn't load PDFium).
 */

/**
 * A new page size, in points, in the orientation the page is shown (its own
 * rotation applied, the editor's not). "scale": the content is scaled to
 * fit, centred. "canvas": the content keeps its size, centred, and the
 * paper around it grows or shrinks.
 */
export type PageSize = { width: number; height: number; fit: "scale" | "canvas" };

/** Changes made to a page's content. Applied in this order when building. */
export type PageEdits = { size?: PageSize };

export const hasEdits = (e: PageEdits | undefined): e is PageEdits => !!e && e.size !== undefined;

/** A stable text for a set of edits (identical edits, identical text). */
export const editsKey = (e: PageEdits | undefined) => (hasEdits(e) ? JSON.stringify([e.size]) : "");
