import { describe, expect, it } from "vitest";
import { SOURCE, combine, toSource } from "./combine.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const page = (p: Partial<PageMeta> & { id: string }): PageMeta => ({
  parentId: null, kind: "page", title: "", icon: null, schema: null, props: {}, position: 0,
  createdAt: "", updatedAt: "", trashedAt: null, ...p,
});

function setup() {
  const tasks: DatabaseSchema = {
    properties: [
      { id: "t-due", name: "Due", type: "date" },
      { id: "t-status", name: "Status", type: "status", options: [
        { id: "t-todo", name: "To do", color: "gray", group: "todo" },
        { id: "t-done", name: "Done", color: "green", group: "done" },
      ] },
    ],
    views: [],
  };
  const homework: DatabaseSchema = {
    properties: [
      { id: "h-due", name: "due", type: "date" }, // same column, different capitals
      { id: "h-status", name: "Status", type: "status", options: [{ id: "h-done", name: "Done", color: "green", group: "done" }] },
      { id: "h-class", name: "Class", type: "text" },
    ],
    views: [],
  };
  const pages: Record<string, PageMeta> = {
    T: page({ id: "T", kind: "database", title: "Tasks", schema: tasks }),
    H: page({ id: "H", kind: "database", title: "Homework", schema: homework }),
    C: page({ id: "C", kind: "database", title: "Everything", schema: { properties: [], views: [], sources: ["T", "H"] } }),
    t1: page({ id: "t1", parentId: "T", title: "Laundry", props: { "t-due": "2026-12-01", "t-status": "t-todo" } }),
    h1: page({ id: "h1", parentId: "H", title: "Essay", props: { "h-due": "2026-12-02", "h-status": "h-done", "h-class": "English" } }),
  };
  return { pages, c: combine(pages, pages.C) };
}

describe("combined views", () => {
  it("shows the rows of every source with a Source column", () => {
    const { c } = setup();
    expect(c.rows.map((r) => [r.title, r.props[SOURCE]])).toEqual([["Laundry", "T"], ["Essay", "H"]]);
  });

  it("merges columns with the same name and type, and keeps the others", () => {
    const { c } = setup();
    expect(c.schema.properties.map((p) => [p.name, p.type])).toEqual([
      ["Source", "select"],
      ["Due", "date"],
      ["Status", "status"],
      ["Class", "text"],
    ]);
  });

  it("merges choices by name, so both 'Done's are the same", () => {
    const { c } = setup();
    const status = c.schema.properties.find((p) => p.name === "Status")!;
    expect(status.options!.map((o) => o.name)).toEqual(["To do", "Done"]);
    const essay = c.rows.find((r) => r.title === "Essay")!;
    expect(essay.props[status.id]).toBe(status.options!.find((o) => o.name === "Done")!.id);
  });

  it("turns a merged choice back into the source database's own choice", () => {
    const { c } = setup();
    const status = c.schema.properties.find((p) => p.name === "Status")!;
    const done = status.options!.find((o) => o.name === "Done")!.id;
    const asked: string[] = [];
    const v = toSource(status, done, (name) => (asked.push(name), "h-done"));
    expect(v).toBe("h-done");
    expect(asked).toEqual(["Done"]);
  });

  it("ignores sources that were trashed", () => {
    const { pages } = setup();
    pages.H = { ...pages.H, trashedAt: "2026-11-29" };
    expect(combine(pages, pages.C).rows.map((r) => r.title)).toEqual(["Laundry"]);
  });
});
