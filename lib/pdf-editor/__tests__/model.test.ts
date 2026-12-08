import { describe, expect, it } from "vitest";
import {
  blankLike,
  chunks,
  contentPlacement,
  describePages,
  duplicate,
  insert,
  move,
  pagesOf,
  parsePages,
  remove,
  resize,
  rotate,
  sameSize,
  shownSize,
  toPlan,
  type PageItem,
  type Sources,
} from "../model";

const sources: Sources = {
  a: { pages: [{ width: 300, height: 400 }, { width: 300, height: 400 }, { width: 500, height: 200 }, { width: 300, height: 400 }] },
};
const fresh = () => pagesOf("a", 4);
const idx = (items: PageItem[]) => items.map((p) => ("src" in p ? p.index : "blank"));
const keys = (items: PageItem[], ...positions: number[]) => new Set(positions.map((i) => items[i].key));

describe("page operations", () => {
  it("gives every page its own key", () => {
    const items = fresh();
    expect(new Set(items.map((p) => p.key)).size).toBe(4);
    expect(idx(items)).toEqual([0, 1, 2, 3]);
  });

  it("rotates the chosen pages either way, wrapping at 360°", () => {
    const items = fresh();
    let r = rotate(items, keys(items, 1), 1);
    expect(r.map((p) => p.rotate)).toEqual([0, 1, 0, 0]);
    r = rotate(r, keys(r, 1), -2);
    expect(r[1].rotate).toBe(3);
    r = rotate(r, keys(r, 1, 2), 1);
    expect(r.map((p) => p.rotate)).toEqual([0, 0, 1, 0]);
  });

  it("swaps width and height for pages turned a quarter", () => {
    const items = rotate(fresh(), new Set([fresh()[0].key]), 0);
    expect(shownSize(items[2], sources)).toEqual({ width: 500, height: 200 });
    const turned = rotate(items, keys(items, 2), 1);
    expect(shownSize(turned[2], sources)).toEqual({ width: 200, height: 500 });
  });

  it("removes pages, but never all of them", () => {
    const items = fresh();
    expect(idx(remove(items, keys(items, 0, 2))!)).toEqual([1, 3]);
    expect(remove(items, keys(items, 0, 1, 2, 3))).toBeNull();
    expect(remove(items, new Set())).toBeNull();
  });

  it("duplicates pages next to themselves", () => {
    const items = fresh();
    const { items: out, copies } = duplicate(items, keys(items, 1, 3));
    expect(idx(out)).toEqual([0, 1, 1, 2, 3, 3]);
    expect(copies).toEqual([out[2].key, out[5].key]);
    expect(out[2].key).not.toBe(out[1].key);
  });

  it("moves a group of pages, keeping their order", () => {
    const items = fresh();
    expect(idx(move(items, keys(items, 3), 0))).toEqual([3, 0, 1, 2]);
    expect(idx(move(items, keys(items, 0), 4))).toEqual([1, 2, 3, 0]);
    expect(idx(move(items, keys(items, 0, 2), 4))).toEqual([1, 3, 0, 2]);
    expect(idx(move(items, keys(items, 1, 3), 1))).toEqual([0, 1, 3, 2]); // before page 2, which is moving
    expect(idx(move(items, keys(items, 2), 1))).toEqual([0, 2, 1, 3]);
    expect(move(items, new Set(), 2)).toBe(items);
  });

  it("inserts pages and blank pages that match their neighbour", () => {
    const items = fresh();
    const blank = blankLike(rotate(items, keys(items, 2), 1)[2], sources);
    expect(blank).toMatchObject({ blank: { width: 200, height: 500 }, rotate: 0 });
    expect(idx(insert(items, 2, [blank]))).toEqual([0, 1, "blank", 2, 3]);
    expect(idx(insert(items, 99, [blank]))).toEqual([0, 1, 2, 3, "blank"]);
    expect(blankLike(undefined, sources)).toMatchObject({ blank: { width: 612, height: 792 } });
  });

  it("turns pages into the engine's plan", () => {
    const items = rotate(insert(fresh(), 1, [blankLike(undefined, sources)]), new Set(), 0);
    expect(toPlan(items).slice(0, 2)).toEqual([
      { src: "a", index: 0, rotate: 0 },
      { blank: { width: 612, height: 792 }, rotate: 0 },
    ]);
  });
});

describe("page sizes", () => {
  it("resizes pages as shown, and back to their own size", () => {
    const items = fresh();
    const big = resize(items, keys(items, 2), { width: 612, height: 792, fit: "scale" });
    expect(shownSize(big[2], sources)).toEqual({ width: 612, height: 792 });
    expect(shownSize(big[0], sources)).toEqual({ width: 300, height: 400 }); // others untouched
    expect(shownSize(resize(big, keys(big, 2), null)[2], sources)).toEqual({ width: 500, height: 200 });
  });

  it("keeps a resized page's size when it's rotated afterwards", () => {
    const items = fresh();
    const sized = resize(items, keys(items, 0), { width: 612, height: 792, fit: "scale" });
    expect(shownSize(rotate(sized, keys(sized, 0), 1)[0], sources)).toEqual({ width: 792, height: 612 });
  });

  it("takes the size as seen for a page that's turned on its side", () => {
    const items = rotate(fresh(), keys(fresh(), 0), 0);
    const turned = rotate(items, keys(items, 0), 1); // 300×400 shown as 400×300
    const sized = resize(turned, keys(turned, 0), { width: 800, height: 600, fit: "scale" });
    expect(shownSize(sized[0], sources)).toEqual({ width: 800, height: 600 });
    expect(toPlan(sized)[0]).toEqual({ src: "a", index: 0, rotate: 1, edits: { size: { width: 600, height: 800, fit: "scale" } } });
  });

  it("resizes blank pages directly", () => {
    const items = insert(fresh(), 0, [blankLike(undefined, sources)]);
    const sized = resize(items, keys(items, 0), { width: 400, height: 400, fit: "scale" });
    expect(sized[0]).toMatchObject({ blank: { width: 400, height: 400 } });
  });

  it("works out where the original content sits", () => {
    const items = fresh(); // page 3 is 500×200
    const scaled = resize(items, keys(items, 2), { width: 600, height: 800, fit: "scale" })[2];
    expect(contentPlacement(scaled, sources)).toEqual({ s: 1.2, x: 0, y: (800 - 240) / 2 });
    const canvas = resize(items, keys(items, 2), { width: 600, height: 300, fit: "canvas" })[2];
    expect(contentPlacement(canvas, sources)).toEqual({ s: 1, x: 50, y: 50 });
    expect(contentPlacement(items[0], sources)).toEqual({ s: 1, x: 0, y: 0 });
  });

  it("compares sizes loosely", () => {
    expect(sameSize({ width: 612, height: 792 }, { width: 612.2, height: 791.9 })).toBe(true);
    expect(sameSize({ width: 612, height: 792 }, { width: 595, height: 842 })).toBe(false);
  });
});

describe("page lists", () => {
  it("splits into groups", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([1, 2], 0)).toEqual([[1], [2]]);
  });

  it("describes page numbers compactly", () => {
    expect(describePages([5, 1, 2, 3, 8, 7])).toBe("1-3, 5, 7-8");
    expect(describePages([4])).toBe("4");
  });

  it("reads typed page ranges", () => {
    expect(parsePages("1-3, 5", 10)).toEqual([1, 2, 3, 5]);
    expect(parsePages(" 4 - 2 ", 10)).toEqual([4, 3, 2]);
    expect(parsePages("11", 10)).toBeNull();
    expect(parsePages("0", 10)).toBeNull();
    expect(parsePages("a", 10)).toBeNull();
    expect(parsePages("", 10)).toBeNull();
  });
});
