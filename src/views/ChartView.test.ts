import { describe, expect, it } from "vitest";
import { chartData } from "./ChartView.tsx";
import type { DatabaseSchema, PageMeta } from "../lib/types.ts";

const schema: DatabaseSchema = {
  properties: [
    { id: "st", name: "Status", type: "status", options: [{ id: "a", name: "To do", color: "gray", group: "todo" }, { id: "b", name: "Done", color: "green", group: "done" }] },
    { id: "h", name: "Hours", type: "number" },
    { id: "d", name: "Due", type: "date" },
  ],
  views: [],
};
const row = (id: string, props: PageMeta["props"]): PageMeta => ({ id, parentId: "db", kind: "page", title: id, icon: null, schema: null, props, position: 0, createdAt: "2026-11-01T00:00:00Z", updatedAt: "", trashedAt: null });
const rows = [row("1", { st: "a", h: 2, d: "2026-11-03" }), row("2", { st: "b", h: 3, d: "2026-11-20" }), row("3", { st: "b", h: 5, d: "2026-12-02" }), row("4", {})];

describe("charts", () => {
  it("counts rows per status, in the status order", () => {
    expect(chartData(rows, schema, { kind: "bar", groupBy: "st", measure: "count" }).map((b) => [b.label, b.value])).toEqual([["To do", 1], ["Done", 2], ["No Status", 1]]);
  });
  it("sums a number per month", () => {
    expect(chartData(rows, schema, { kind: "bar", groupBy: "d", bucket: "month", measure: "sum", measureProperty: "h" }).map((b) => [b.key, b.value])).toEqual([["2026-11", 5], ["2026-12", 5]]);
  });
  it("averages", () => {
    expect(chartData(rows, schema, { kind: "bar", groupBy: "st", measure: "average", measureProperty: "h" }).find((b) => b.label === "Done")!.value).toBe(4);
  });
});
