import { describe, expect, it } from "vitest";
import { changeType, newProperty, removeProperty } from "./schemaOps.ts";
import { makeView } from "./templates.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const row = (id: string, props: PageMeta["props"]): PageMeta => ({
  id, parentId: "db", kind: "page", title: id, icon: null, schema: null, props,
  position: 0, createdAt: "", updatedAt: "", trashedAt: null,
});

describe("schemaOps", () => {
  it("names new properties without clashing", () => {
    const schema: DatabaseSchema = { properties: [], views: [] };
    const a = newProperty(schema);
    const b = newProperty({ ...schema, properties: [a] });
    expect([a.name, b.name]).toEqual(["Text", "Text 2"]);
  });

  it("turns text into select options, reusing matching words", () => {
    const prop = { id: "p", name: "Class", type: "text" as const };
    const rows = [row("a", { p: "Math" }), row("b", { p: "math" }), row("c", { p: "Art" }), row("d", {})];
    const { prop: next, values } = changeType(prop, "select", rows);
    expect(next.options!.map((o) => o.name)).toEqual(["Math", "Art"]);
    expect(values.get("a")).toBe(values.get("b"));
    expect(values.get("d")).toBeNull();
  });

  it("turns options back into text", () => {
    const prop = { id: "p", name: "Tags", type: "multi_select" as const, options: [
      { id: "x", name: "school", color: "blue" as const },
      { id: "y", name: "urgent", color: "red" as const },
    ] };
    const { values } = changeType(prop, "text", [row("a", { p: ["x", "y"] })]);
    expect(values.get("a")).toBe("school, urgent");
  });

  it("removing a property also cleans up views that used it", () => {
    const schema: DatabaseSchema = {
      properties: [{ id: "d", name: "Due", type: "date" }],
      views: [makeView("calendar", "Cal", { dateProperty: "d", sorts: [{ propertyId: "d", direction: "asc" }] })],
    };
    const next = removeProperty(schema, "d");
    expect(next.views[0].dateProperty).toBeUndefined();
    expect(next.views[0].sorts).toEqual([]);
  });
});
