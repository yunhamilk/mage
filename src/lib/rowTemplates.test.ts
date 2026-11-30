import { describe, expect, it } from "vitest";
import { TEMPLATE_KEY, fillTitle, fromTemplate, isTemplateRow, templatesOf } from "./rowTemplates.ts";
import { Computer } from "./compute.ts";
import type { PageMeta } from "./types.ts";

const page = (p: Partial<PageMeta> & { id: string }): PageMeta => ({
  parentId: null, kind: "page", title: p.id, icon: null, schema: null, props: {}, position: 0,
  createdAt: "", updatedAt: "", trashedAt: null, ...p,
});

describe("database templates", () => {
  const pages = {
    db: page({ id: "db", kind: "database", schema: { properties: [{ id: "st", name: "Status", type: "select" }], views: [] } }),
    r1: page({ id: "r1", parentId: "db", props: { st: "a" } }),
    t1: page({ id: "t1", parentId: "db", title: "Meeting {today}", icon: "📝", props: { [TEMPLATE_KEY]: true, st: "b" } }),
  };
  it("are kept out of the database's rows", () => {
    expect(isTemplateRow(pages.t1)).toBe(true);
    expect(new Computer(pages).rows("db").map((r) => r.id)).toEqual(["r1"]);
    expect(templatesOf(pages, "db").map((t) => t.id)).toEqual(["t1"]);
  });
  it("give new rows their values, icon and name", () => {
    const made = fromTemplate(pages.t1, { other: 1 }, "");
    expect(made.props).toEqual({ st: "b", other: 1 });
    expect(made.icon).toBe("📝");
    expect(made.title).toMatch(/^Meeting .*\d{4}/);
    expect(fromTemplate(pages.t1, { st: "c" }, "Mine").props.st).toBe("c");
    expect(fromTemplate(pages.t1, {}, "Mine").title).toBe("Mine");
  });
  it("fill in {today}", () => {
    expect(fillTitle("Journal {today}", "2026-11-29")).toMatch(/^Journal .*29.*2026/);
    expect(fillTitle("Plain", "2026-11-29")).toBe("Plain");
  });
});
