import { describe, expect, it } from "vitest";
import { asFileValue, titleFor } from "./blockMove.ts";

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
