import { describe, expect, it } from "vitest";
import { changeType, newProperty, removeProperty, splitViews, updateView } from "./schemaOps.ts";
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

  it("removing a property keeps the rest of the database's settings", () => {
    const schema: DatabaseSchema = {
      properties: [{ id: "d", name: "Due", type: "date" }],
      views: [makeView("table", "Table")],
      automations: [],
      simpleRows: true,
      defaultTemplate: "t1",
    };
    const next = removeProperty(schema, "d");
    expect(next.simpleRows).toBe(true);
    expect(next.defaultTemplate).toBe("t1");
    expect(next.automations).toEqual([]);
  });

  describe("a linked database's own views", () => {
    const real: DatabaseSchema = {
      properties: [
        { id: "s", name: "Status", type: "status" },
        { id: "d", name: "Due", type: "date" },
      ],
      views: [makeView("table", "All stories", { sorts: [{ propertyId: "d", direction: "asc" }] })],
      automations: [],
    };
    const own = [makeView("board", "This week", { groupBy: "s" })];
    const shown = { ...real, views: own };

    it("view changes stay with the placement", () => {
      const next = updateView(shown, own[0].id, { name: "Episode 12" });
      const out = splitViews(real, own, next);
      expect(out.views?.[0].name).toBe("Episode 12");
      expect(out.database).toBeNull();
    });

    it("column changes go to the database, without touching its views", () => {
      const next = { ...shown, properties: [...real.properties, { id: "g", name: "Guest", type: "text" as const }] };
      const out = splitViews(real, own, next);
      expect(out.views).toBeNull();
      expect(out.database?.properties.map((p) => p.id)).toEqual(["s", "d", "g"]);
      expect(out.database?.views).toBe(real.views);
    });

    it("deleting a column clears it from both the placement's views and the database's", () => {
      const out = splitViews(real, own, removeProperty({ ...shown, views: own }, "s"));
      expect(out.views?.[0].groupBy).toBeUndefined();
      const out2 = splitViews(real, own, removeProperty(shown, "d"));
      expect(out2.database?.properties.map((p) => p.id)).toEqual(["s"]);
      expect(out2.database?.views[0].sorts).toEqual([]);
      expect(out2.database?.automations).toEqual([]);
    });
  });
});
