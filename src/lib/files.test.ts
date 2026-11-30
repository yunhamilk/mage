import { describe, expect, it } from "vitest";
import { fileExt, fileKind, filesInContent, filesInRow } from "./files.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const UUID = "0b6f7c1e-3a2d-4c5b-9e8f-1a2b3c4d5e6f";

describe("finding files", () => {
  it("sorts files into images, documents and recordings", () => {
    expect(fileKind({ url: "x", name: "cat.JPG" })).toBe("image");
    expect(fileKind({ url: "x", name: "Lease.pdf" })).toBe("document");
    expect(fileKind({ url: "x", name: "notes.docx" })).toBe("document");
    expect(fileKind({ url: "x", name: "Voice memo.m4a" })).toBe("recording");
    expect(fileKind({ url: "x", name: "clip.mov" })).toBe("recording");
    // No ending on the name: the stored address still tells.
    expect(fileKind({ url: `notebook://uploads/${UUID}.png`, name: "My cat" })).toBe("image");
    // The block it's in wins (a picture from a link with no ending).
    expect(fileKind({ url: "https://example.com/photo", name: "" }, "image")).toBe("image");
    expect(fileExt({ url: `notebook://uploads/${UUID}.pdf`, name: "Lease" })).toBe("PDF");
  });

  it("finds pictures, files, audio and video in a page, at any depth", () => {
    const content = [
      { type: "paragraph", content: [{ type: "text", text: "hello" }], children: [] },
      { type: "image", props: { url: `notebook://uploads/${UUID}.png`, name: "", caption: "" }, children: [] },
      {
        type: "toggleListItem",
        content: [],
        children: [{ type: "file", props: { url: `notebook://uploads/${UUID}.pdf`, name: "Lease.pdf" }, children: [] }],
      },
      { type: "audio", props: { url: `notebook://uploads/${UUID}.webm`, name: "Standup.webm" }, children: [] },
      { type: "video", props: { url: "https://example.com/v.mp4", name: "", caption: "Trip" }, children: [] },
      // An empty upload placeholder isn't a file yet.
      { type: "image", props: { url: "", name: "" }, children: [] },
    ];
    expect(filesInContent(content)).toEqual([
      { url: `notebook://uploads/${UUID}.png`, name: "Picture.png", kind: "image" },
      { url: `notebook://uploads/${UUID}.pdf`, name: "Lease.pdf", kind: "document" },
      { url: `notebook://uploads/${UUID}.webm`, name: "Standup.webm", kind: "recording" },
      { url: "https://example.com/v.mp4", name: "Trip", kind: "recording" },
    ]);
  });

  it("finds pictures placed in drawings", () => {
    const content = [
      {
        type: "drawing",
        props: { strokes: "[]", images: JSON.stringify([{ id: "a", url: `notebook://uploads/${UUID}.jpg`, x: 0, y: 0, w: 100, h: 80 }]) },
        children: [],
      },
    ];
    expect(filesInContent(content)).toEqual([{ url: `notebook://uploads/${UUID}.jpg`, name: "Picture in a drawing.jpg", kind: "image" }]);
  });

  it("finds a row's Files & media values with the column's name", () => {
    const schema = {
      properties: [
        { id: "a", name: "Scans", type: "files" },
        { id: "b", name: "Notes", type: "text" },
      ],
      views: [],
    } as unknown as DatabaseSchema;
    const row = {
      props: { a: [`notebook://uploads/${UUID}.jpg|receipt.jpg`, `notebook://uploads/${UUID}.pdf|bill.pdf`], b: "x.png" },
    } as unknown as PageMeta;
    expect(filesInRow(row, schema)).toEqual([
      { url: `notebook://uploads/${UUID}.jpg`, name: "receipt.jpg", kind: "image", column: "Scans" },
      { url: `notebook://uploads/${UUID}.pdf`, name: "bill.pdf", kind: "document", column: "Scans" },
    ]);
    expect(filesInRow(row, null)).toEqual([]);
  });
});
