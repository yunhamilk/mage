import { describe, expect, it } from "vitest";
import { colorOf, contentBounds, imageAt, parseImages, parseStrokes, placeImage, strokePath, touches } from "./drawing.ts";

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
    expect(placeImage({ w: 200, h: 100 }, 0)).toEqual({ x: 250, y: 0, w: 200, h: 100 });
  });
});
