import { describe, expect, it } from "vitest";
import { overlaps, slotFor } from "./conflicts.ts";

describe("calendar conflicts", () => {
  it("finds overlapping times, not ones that just touch", () => {
    const a = slotFor("a", "Dentist", "2026-12-01T14:00")!; // 2:00–3:00
    const b = slotFor("b", "Lab", "2026-12-01T14:30", "2026-12-01T16:00")!;
    const c = slotFor("c", "Call", "2026-12-01T16:00")!; // starts as Lab ends
    const m = overlaps([a, b, c]);
    expect(m.get("a")).toEqual(["Lab"]);
    expect(m.get("b")).toEqual(["Dentist"]);
    expect(m.has("c")).toBe(false);
  });
  it("ignores all-day dates", () => {
    expect(slotFor("x", "Trip", "2026-12-01")).toBeNull();
  });
});
