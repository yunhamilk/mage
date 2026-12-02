import { describe, expect, it } from "vitest";
import { asFileValue, findBlocks, putBlocks, takeBlocks, titleFor, type MovedBlock } from "./blockMove.ts";

const UPLOAD = "notebook://uploads/0b6f7c1e-3a2d-4c5b-9e8f-1a2b3c4d5e6f";

describe("moving blocks into a database", () => {
  it("turns pictures, videos, audio and files into Files & media values", () => {
    expect(asFileValue({ id: "a", type: "image", props: { url: `${UPLOAD}.png`, name: "cover.png" } })).toBe(`${UPLOAD}.png|cover.png`);
    expect(asFileValue({ id: "a", type: "audio", props: { url: `${UPLOAD}.m4a`, name: "", caption: "Intro" } })).toBe(`${UPLOAD}.m4a|Intro`);
    expect(asFileValue({ id: "a", type: "video", props: { url: "https://example.com/clip.mp4" } })).toBe("https://example.com/clip.mp4|clip.mp4");
    // Not files: drawings, text, and file blocks still waiting for an upload.
    expect(asFileValue({ id: "a", type: "drawing", props: { strokes: "[]" } })).toBeNull();
    expect(asFileValue({ id: "a", type: "paragraph", content: [] })).toBeNull();
    expect(asFileValue({ id: "a", type: "image", props: { url: "" } })).toBeNull();
  });

  it("names a new row after what was dropped", () => {
    expect(titleFor([{ id: "a", type: "drawing" }])).toBe("Drawing");
    expect(titleFor([{ id: "a", type: "image", props: { name: "guest-photo.png" } }])).toBe("guest-photo");
    expect(titleFor([{ id: "a", type: "audio", props: { name: "" } }])).toBe("Recording");
    expect(
      titleFor([{ id: "a", type: "paragraph", content: [{ type: "text", text: "Story idea: " }, { type: "text", text: "the comet" }] }]),
    ).toBe("Story idea: the comet");
    expect(titleFor([])).toBe("");
  });
});

const p = (id: string, children: MovedBlock[] = []): MovedBlock => ({ id, type: "paragraph", content: [{ type: "text", text: id }], children });

describe("taking blocks out of a saved page and putting them back", () => {
  it("puts blocks back where they were, in order", () => {
    const page = [p("a"), p("b"), p("c"), p("d")];
    const out = takeBlocks(page, ["b", "c"]);
    expect(out.content.map((b) => b.id)).toEqual(["a", "d"]);
    expect(out.blocks.map((b) => b.id)).toEqual(["b", "c"]);
    expect(page.map((b) => b.id)).toEqual(["a", "b", "c", "d"]); // the page itself isn't changed
    expect(putBlocks(out.content, out.blocks, out.spots).map((b) => b.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("finds blocks inside others, and puts them back there", () => {
    const page = [p("a", [p("a1"), p("a2")]), p("b")];
    expect(findBlocks(page, ["a2", "b"]).map((b) => b.id)).toEqual(["a2", "b"]);
    const out = takeBlocks(page, ["a2"]);
    expect(out.content[0].children).toEqual([p("a1")]);
    const back = putBlocks(out.content, out.blocks, out.spots);
    expect((back[0].children as MovedBlock[]).map((b) => b.id)).toEqual(["a1", "a2"]);
  });

  it("copes with the page having changed meanwhile", () => {
    const out = takeBlocks([p("a"), p("b"), p("c")], ["b"]);
    // "a" was deleted since; "b" still goes before "c".
    expect(putBlocks([p("x"), p("c")], out.blocks, out.spots).map((b) => b.id)).toEqual(["x", "b", "c"]);
    // Its neighbors are both gone: it goes back at the same place in the list.
    expect(putBlocks([p("x")], out.blocks, out.spots).map((b) => b.id)).toEqual(["x", "b"]);
    // Already back (undone twice): not added again.
    expect(putBlocks([p("a"), p("b")], out.blocks, out.spots).map((b) => b.id)).toEqual(["a", "b"]);
  });
});
