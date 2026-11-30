import { describe, expect, it } from "vitest";
import { nextDate, nextOccurrence, repeatKey } from "./recurrence.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

describe("nextDate", () => {
  it.each([
    ["2026-11-30", "daily", "2026-12-01"],
    ["2026-12-04", "weekdays", "2026-12-07"], // Friday → Monday
    ["2026-11-30T09:15", "weekly", "2026-12-07T09:15"],
    ["2026-11-30", "biweekly", "2026-12-14"],
    ["2026-01-31", "monthly", "2026-02-28"],
    ["2028-02-29", "yearly", "2029-02-28"],
  ] as const)("%s %s → %s", (from, every, to) => {
    expect(nextDate(from, every)).toBe(to);
  });
});

describe("nextOccurrence", () => {
  const schema: DatabaseSchema = {
    properties: [
      { id: "due", name: "Due", type: "date" },
      { id: "st", name: "Status", type: "status", options: [
        { id: "todo", name: "To do", color: "gray", group: "todo" },
        { id: "done", name: "Done", color: "green", group: "done" },
      ] },
      { id: "pri", name: "Priority", type: "select", options: [{ id: "hi", name: "High", color: "red" }] },
    ],
    views: [],
  };
  const row = (props: PageMeta["props"]): PageMeta => ({
    id: "r", parentId: "db", kind: "page", title: "Water plants", icon: "🌱", schema: null, props,
    position: 3, createdAt: "", updatedAt: "", trashedAt: null,
  });

  it("makes the next one: date moved on, back to To do, other values copied", () => {
    const next = nextOccurrence(row({ due: "2026-11-29", [repeatKey("due")]: "weekly", st: "done", pri: "hi" }), schema, "2026-11-29");
    expect(next).toMatchObject({ title: "Water plants", icon: "🌱", parentId: "db" });
    expect(next!.props).toMatchObject({ due: "2026-12-06", st: "todo", pri: "hi", [repeatKey("due")]: "weekly" });
  });

  it("skips ahead past dates that are already gone", () => {
    const next = nextOccurrence(row({ due: "2026-11-01", [repeatKey("due")]: "weekly", st: "done" }), schema, "2026-11-29");
    expect(next!.props!.due).toBe("2026-11-29");
  });

  it("does nothing for rows that don't repeat", () => {
    expect(nextOccurrence(row({ due: "2026-11-29", st: "done" }), schema)).toBeNull();
  });
});
