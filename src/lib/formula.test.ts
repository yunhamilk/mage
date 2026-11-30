import { describe, expect, it } from "vitest";
import { applyFormulas, effectiveType, run, FormulaError } from "./formula.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const schema: DatabaseSchema = {
  properties: [
    { id: "due", name: "Due", type: "date" },
    { id: "price", name: "Price", type: "number" },
    { id: "qty", name: "Qty", type: "number" },
    { id: "done", name: "Done", type: "checkbox" },
    { id: "st", name: "Status", type: "status", options: [{ id: "s1", name: "In progress", color: "blue", group: "in_progress" }] },
    { id: "tags", name: "Tags", type: "multi_select", options: [{ id: "a", name: "school", color: "red" }, { id: "b", name: "math", color: "blue" }] },
    { id: "remind", name: "Remind", type: "formula", formula: 'dateAdd(prop("Due"), -3, "days")' },
  ],
  views: [],
};
const row: PageMeta = {
  id: "r", parentId: "db", kind: "page", title: "Essay", icon: null, schema: null, position: 0,
  createdAt: "", updatedAt: "", trashedAt: null,
  props: { due: "2026-12-10", price: 2.5, qty: 4, done: false, st: "s1", tags: ["a", "b"] },
};
const now = new Date(2026, 10, 29, 15, 30); // Nov 29 2026, 3:30 PM
const f = (src: string) => run(src, { row, schema, now });

describe("formulas", () => {
  it("does math in the right order", () => {
    expect(f("1 + 2 * 3")).toBe(7);
    expect(f("(1 + 2) * 3")).toBe(9);
    expect(f('prop("Price") * prop("Qty")')).toBe(10);
    expect(f("-2 * 3 + 10 % 4")).toBe(-4);
  });

  it("reads other columns by name", () => {
    expect(f('prop("Name")')).toBe("Essay");
    expect(f('prop("status")')).toBe("In progress");
    expect(f('prop("Tags")')).toEqual(["school", "math"]);
    expect(f('contains(prop("Tags"), "math")')).toBe(true);
  });

  it("chooses with if, and/or/not", () => {
    expect(f('if(prop("Done"), "✓", "to do")')).toBe("to do");
    expect(f('if(prop("Qty") > 3 and not prop("Done"), "big", "small")')).toBe("big");
    expect(f("empty(prop(\"Done\")) || true")).toBe(true);
  });

  it("works with dates", () => {
    expect(f('dateAdd(prop("Due"), -3, "days")')).toEqual({ date: "2026-12-07" });
    expect(f('dateAdd(prop("Due"), 1, "month")')).toEqual({ date: "2027-01-10" });
    expect(f('dateBetween(prop("Due"), today(), "days")')).toBe(11);
    expect(f('formatDate(prop("Due"), "dddd, MMM D")')).toBe("Thursday, Dec 10");
    expect(f('dateAdd(now(), 2, "hours")')).toEqual({ date: "2026-11-29T17:30" });
    expect(f('prop("Due") > today()')).toBe(true);
    expect(f('dateAdd(dateAdd(prop("Due"), 1, "months"), -1, "months")')).toEqual({ date: "2026-12-10" });
  });

  it("formulas can use other formulas", () => {
    expect(f('formatDate(prop("Remind"), "MMM D")')).toBe("Dec 7");
  });

  it("explains mistakes in plain words", () => {
    expect(() => f('prop("Nope")')).toThrow(/no column called "Nope"/);
    expect(() => f("Due + 1")).toThrow(/prop\("Due"\)/);
    expect(() => f('dateAdd("hi", 1, "days")')).toThrow(FormulaError);
    expect(() => f("1 / 0")).toThrow(/divide by zero/);
    expect(() => f('"unclosed')).toThrow(/closing quote/);
  });

  it("fills in formula columns for every row and knows they're dates", () => {
    const out = applyFormulas([row], schema, now);
    expect(out.rows[0].props.remind).toBe("2026-12-07");
    expect(effectiveType(out.schema.properties.find((p) => p.id === "remind")!)).toBe("date");
  });
});

describe("list math", () => {
  const schema = { properties: [], views: [] };
  const row = { id: "r", parentId: null, kind: "page" as const, title: "R", icon: null, schema: null, props: {}, position: 0, createdAt: "", updatedAt: "", trashedAt: null };
  const f = (src: string) => run(src, { row, schema });
  it("sums, averages and spreads", () => {
    expect(f("sum(2, 4, 9)")).toBe(15);
    expect(f("average(2, 4, 9)")).toBe(5);
    expect(f("median(9, 2, 4, 1)")).toBe(3);
    expect(f("variance(2, 4, 4, 4, 5, 5, 7, 9)")).toBe(4.5714285714);
    expect(f("round(stdev(2, 4, 4, 4, 5, 5, 7, 9), 3)")).toBe(2.138);
    expect(f("max(3, 8, 1)")).toBe(8);
  });
  it("works with lists and method calls", () => {
    expect(f('join(map(sort(unique(concat("b", "a", "b").length().format())), current), "-")')).toBe("3");
    expect(f("filter(map(sum(1, 2), current * 2), current > 1)")).toEqual([6]);
    expect(f('"abc".upper()')).toBe("ABC");
  });
});
