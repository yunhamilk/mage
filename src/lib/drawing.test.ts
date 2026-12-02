import { describe, expect, it } from "vitest";
import {
  PAGE_H,
  colorOf,
  contentBounds,
  imageAt,
  isEmpty,
  itemsOn,
  parseImages,
  parseStrokes,
  placeImage,
  readDrawing,
  strokePath,
  textAt,
  baseline,
  fitToPaper,
  touches,
  wrapText,
  writeDrawing,
} from "./drawing.ts";
import { BUILT_IN_PAPERS, cleanPaper, gridOffset, inkFor, lineYs, paperById } from "./paper.ts";

describe("drawings", () => {
  it("reads older drawings and new ones", () => {
    expect(parseStrokes('[{"c":"red","w":4,"p":[1,2,3,4]}]')).toHaveLength(1);
    expect(parseStrokes("nonsense")).toEqual([]);
    expect(parseStrokes('[{"c":"red"}]')).toEqual([]);
    expect(parseImages('[{"id":"a","url":"notebook://uploads/x.png","x":0,"y":0,"w":100,"h":50}]')).toHaveLength(1);
    expect(parseImages('[{"id":"a"}]')).toEqual([]);
  });

  it("paints named colors and any hex color", () => {
    expect(colorOf("ink")).toBe("currentColor");
    expect(colorOf("blue")).toBe("#2383e2");
    expect(colorOf("#ff00aa")).toBe("#ff00aa");
    expect(colorOf("url(evil)")).toBe("currentColor");
  });

  it("draws strokes, with or without pen pressure", () => {
    expect(strokePath({ c: "ink", w: 4, p: [0, 0, 10, 10, 20, 5] })).toMatch(/^M .* Z$/);
    expect(strokePath({ c: "ink", w: 4, p: [0, 0, 10, 10, 20, 5], r: [0.2, 0.8, 0.5] })).toMatch(/^M .* Z$/);
  });

  it("finds what's under the pointer", () => {
    expect(touches({ c: "ink", w: 2, p: [10, 10, 50, 50] }, 52, 50, 3)).toBe(true);
    expect(touches({ c: "ink", w: 2, p: [10, 10, 50, 50] }, 200, 200, 3)).toBe(false);
    const imgs = [
      { id: "a", url: "u", x: 0, y: 0, w: 100, h: 100 },
      { id: "b", url: "u", x: 50, y: 50, w: 100, h: 100 },
    ];
    expect(imageAt(imgs, 60, 60)?.id).toBe("b");
    expect(imageAt(imgs, 10, 10)?.id).toBe("a");
    expect(imageAt(imgs, 400, 400)).toBeNull();
  });

  it("knows the area with something on it, for the preview box", () => {
    expect(contentBounds({ strokes: [], images: [] })).toBeNull();
    expect(contentBounds({ strokes: [{ c: "ink", w: 2, p: [100, 100, 200, 150] }], images: [{ id: "a", url: "u", x: 300, y: 50, w: 100, h: 40 }] })).toEqual({
      x: 98,
      y: 50,
      w: 302,
      h: 102,
    });
  });

  it("places new pictures centred and in proportion", () => {
    expect(placeImage({ w: 1200, h: 600 }, 100)).toEqual({ x: 140, y: 100, w: 420, h: 210 });
    expect(placeImage({ w: 200, h: 100 }, 0)).toEqual({ x: 250, y: 20, w: 200, h: 100 });
    // Too tall for the page: made smaller to fit, and kept on it.
    expect(placeImage({ w: 100, h: 3000 }, 500)).toEqual({ x: 334, y: 20, w: 32, h: 950 });
  });

  it("cuts drawings from before pages into pages", () => {
    const doc = readDrawing({
      strokes: JSON.stringify([
        { c: "ink", w: 2, p: [10, 10, 20, 20] },
        { c: "ink", w: 2, p: [10, PAGE_H + 50, 20, PAGE_H + 60] },
      ]),
      images: JSON.stringify([{ id: "a", url: "u", x: 0, y: PAGE_H * 2 + 5, w: 10, h: 10 }]),
    });
    expect(doc.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(doc.strokes.map((s) => [s.pg, s.p[1]])).toEqual([
      ["p1", 10],
      ["p2", 50],
    ]);
    expect(doc.images[0]).toMatchObject({ pg: "p3", y: 5 });
    expect(doc.paper).toBe("");
    // A new, empty drawing has one page.
    expect(readDrawing({ strokes: "[]", images: "[]" }).pages).toHaveLength(1);
  });

  it("saves and reads back pages, text and paper", () => {
    const doc = readDrawing({ strokes: "[]", images: "[]" });
    const withText = {
      ...doc,
      pages: [...doc.pages, { id: "x", paper: "grid" }],
      texts: [{ id: "t", pg: "x", x: 50, y: 60, w: 300, h: 26, text: "Episode notes", c: "ink", s: 20 }],
      paper: "lined",
    };
    const back = readDrawing(writeDrawing(withText));
    expect(back).toEqual(withText);
    expect(itemsOn(back, "x").texts).toHaveLength(1);
    expect(itemsOn(back, doc.pages[0].id).texts).toHaveLength(0);
    expect(isEmpty(back)).toBe(false);
    expect(textAt(back.texts, 100, 70)?.id).toBe("t");
    expect(textAt(back.texts, 100, 200)).toBeNull();
    // Text on a page that's gone moves to the first page.
    expect(readDrawing({ ...writeDrawing(withText), pages: JSON.stringify(doc.pages) }).texts[0].pg).toBe(doc.pages[0].id);
  });
});

describe("typed text", () => {
  // Every letter 10 wide.
  const measure = (s: string) => s.length * 10;
  it("wraps to the box and keeps the lines you made", () => {
    expect(wrapText("one two three four", 90, measure)).toEqual(["one two", "three", "four"]);
    expect(wrapText("Title\n\nBody", 200, measure)).toEqual(["Title", "", "Body"]);
    expect(wrapText("", 100, measure)).toEqual([""]);
  });
  it("sits on lined paper's lines", () => {
    const lined = { pattern: "lines", spacing: 28, top: 84 };
    // A tap between two lines: the text goes in that band, one line per rule.
    expect(fitToPaper(lined, 20, 84 + 28 * 3 + 10)).toEqual({ l: 28, y: 84 + 28 * 3 });
    // Letters too big for the lines, or blank paper: placed where tapped, its own line height.
    expect(fitToPaper(lined, 40, 300)).toEqual({ y: 300 - 26 });
    expect(fitToPaper({ pattern: "none", spacing: 28, top: 0 }, 20, 300)).toEqual({ y: 287 });
    // Each line's baseline is a line height further down.
    expect(baseline({ s: 20, l: 28 }, 1) - baseline({ s: 20, l: 28 }, 0)).toBeCloseTo(28);
  });

  it("breaks a word too long for the box", () => {
    expect(wrapText("abcdefghij", 40, measure)).toEqual(["abcd", "efgh", "ij"]);
  });
});

describe("paper", () => {
  it("has the usual notebook papers", () => {
    expect(BUILT_IN_PAPERS.map((p) => p.id)).toEqual(["blank", "lined", "narrow", "wide", "grid", "dots", "oxford"]);
    const lined = paperById("lined", []);
    const narrow = paperById("narrow", []);
    expect(lineYs(narrow).length).toBeGreaterThan(lineYs(lined).length);
    expect(lineYs(lined)[0]).toBe(lined.top + lined.spacing);
    expect(Math.max(...lineYs(lined))).toBeLessThanOrEqual(PAGE_H);
    expect(paperById("oxford", []).margin).toBeGreaterThan(0);
  });

  it("finds your own papers, and falls back to blank", () => {
    const mine = cleanPaper({ id: "m1", name: "  Podcast  ", pattern: "grid", spacing: 500, color: "#123456", bg: "javascript:", weight: 2 });
    expect(mine).toMatchObject({ id: "m1", name: "Podcast", pattern: "grid", spacing: 120, color: "#123456", bg: "" });
    expect(paperById("m1", [mine!]).name).toBe("Podcast");
    expect(paperById("deleted", [mine!]).id).toBe("blank");
    expect(cleanPaper({ name: "no id" })).toBeNull();
    expect(cleanPaper({ id: "a", image: "file:///etc/passwd" })?.image).toBeUndefined();
  });

  it("picks ink that shows on a colored page", () => {
    expect(inkFor("")).toBe("");
    expect(inkFor("#fdf6e3")).toBe("#1f1e1b");
    expect(inkFor("#1b2b3c")).toBe("#f4f3f1");
  });

  it("centres a grid on the page", () => {
    const g = gridOffset({ ...paperById("grid", []), spacing: 30 });
    expect(g.x).toBe(5); // 700 = 23 × 30 + 10
  });
});
