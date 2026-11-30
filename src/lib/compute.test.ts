import { describe, expect, it } from "vitest";
import { Computer } from "./compute.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const page = (p: Partial<PageMeta> & { id: string }): PageMeta => ({
  parentId: null, kind: "page", title: p.id, icon: null, schema: null, props: {}, position: 0,
  createdAt: "", updatedAt: "", trashedAt: null, ...p,
});

// Projects ← Tasks ← Subtasks, with rollups that look through rollups.
function setup() {
  const subtasks: DatabaseSchema = {
    properties: [
      { id: "s-hours", name: "Hours", type: "number" },
      { id: "s-done", name: "Done", type: "checkbox" },
    ],
    views: [],
  };
  const tasks: DatabaseSchema = {
    properties: [
      { id: "t-due", name: "Due", type: "date" },
      { id: "t-subs", name: "Subtasks", type: "relation", relation: { databaseId: "S" } },
      { id: "t-hours", name: "Hours", type: "rollup", rollup: { relationId: "t-subs", propertyId: "s-hours", fn: "sum" } },
      { id: "t-pct", name: "Progress", type: "rollup", rollup: { relationId: "t-subs", propertyId: "s-done", fn: "percent_checked" } },
      { id: "t-label", name: "Label", type: "formula", formula: 'prop("Name") + " (" + prop("Hours") + "h)"' },
    ],
    views: [],
  };
  const projects: DatabaseSchema = {
    properties: [
      { id: "p-tasks", name: "Tasks", type: "relation", relation: { databaseId: "T" } },
      { id: "p-hours", name: "Total hours", type: "rollup", rollup: { relationId: "p-tasks", propertyId: "t-hours", fn: "sum" } },
      { id: "p-next", name: "Next due", type: "rollup", rollup: { relationId: "p-tasks", propertyId: "t-due", fn: "earliest" } },
      { id: "p-names", name: "Task names", type: "rollup", rollup: { relationId: "p-tasks", propertyId: "title", fn: "show" } },
      { id: "p-count", name: "Count", type: "formula", formula: 'length(prop("Tasks"))' },
    ],
    views: [],
  };
  const pages: Record<string, PageMeta> = {
    S: page({ id: "S", kind: "database", schema: subtasks }),
    T: page({ id: "T", kind: "database", schema: tasks }),
    P: page({ id: "P", kind: "database", schema: projects }),
    s1: page({ id: "s1", parentId: "S", props: { "s-hours": 2, "s-done": true } }),
    s2: page({ id: "s2", parentId: "S", props: { "s-hours": 3 } }),
    s3: page({ id: "s3", parentId: "S", props: { "s-hours": 5, "s-done": true } }),
    t1: page({ id: "t1", parentId: "T", title: "Essay", props: { "t-due": "2026-12-10", "t-subs": ["s1", "s2"] } }),
    t2: page({ id: "t2", parentId: "T", title: "Slides", props: { "t-due": "2026-12-03", "t-subs": ["s3"] } }),
    p1: page({ id: "p1", parentId: "P", title: "Finals", props: { "p-tasks": ["t1", "t2"] } }),
  };
  return pages;
}

describe("relations and rollups", () => {
  it("rolls up linked rows", () => {
    const c = new Computer(setup());
    const t1 = c.row("t1")!;
    expect(t1.props["t-hours"]).toBe(5);
    expect(t1.props["t-pct"]).toBe(50);
  });
  it("rolls up rollups (projects → tasks → subtasks)", () => {
    const p1 = new Computer(setup()).row("p1")!;
    expect(p1.props["p-hours"]).toBe(10);
    expect(p1.props["p-next"]).toBe("2026-12-03");
    expect(p1.props["p-names"]).toBe("Essay, Slides");
  });
  it("formulas can use rollups and relations", () => {
    const c = new Computer(setup());
    expect(c.row("t1")!.props["t-label"]).toBe("Essay (5h)");
    expect(c.row("p1")!.props["p-count"]).toBe(2);
  });
  it("skips deleted rows and survives loops", () => {
    const pages = setup();
    pages.s2 = { ...pages.s2, trashedAt: "x" };
    // a rollup that points at itself through a self-relation
    pages.T = {
      ...pages.T,
      schema: {
        ...pages.T.schema!,
        properties: [
          ...pages.T.schema!.properties,
          { id: "t-self", name: "Self", type: "relation", relation: { databaseId: "T" } },
          { id: "t-loop", name: "Loop", type: "rollup", rollup: { relationId: "t-self", propertyId: "t-loop", fn: "sum" } },
        ],
      },
    };
    pages.t1 = { ...pages.t1, props: { ...pages.t1.props, "t-self": ["t1"] } };
    const c = new Computer(pages);
    expect(c.row("t1")!.props["t-hours"]).toBe(2);
    expect(c.row("t1")!.props["t-loop"]).toBe(0);
  });
});
