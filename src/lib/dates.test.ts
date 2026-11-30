import { describe, expect, it } from "vitest";
import { addDays, dayOf, monthGrid, relativeDay, timeOf } from "./dates.ts";

describe("dates", () => {
  it("builds whole weeks covering a month", () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const days = monthGrid(2026, 11);
    expect(days[0]).toBe("2026-11-29"); // the Sunday before
    expect(days.at(-1)).toBe("2027-01-02"); // the Saturday after
    expect(days.length % 7).toBe(0);
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("splits date and time", () => {
    expect(dayOf("2026-12-01T14:30")).toBe("2026-12-01");
    expect(timeOf("2026-12-01T14:30")).toBe("14:30");
    expect(timeOf("2026-12-01")).toBeNull();
  });

  it("says Today / Tomorrow / Yesterday", () => {
    expect(relativeDay("2026-11-29", "2026-11-29")).toBe("Today");
    expect(relativeDay("2026-11-30T09:00", "2026-11-29")).toBe("Tomorrow");
    expect(relativeDay("2026-11-28", "2026-11-29")).toBe("Yesterday");
  });
});

describe("weeks", () => {
  it("can start weeks on Monday", () => {
    const days = monthGrid(2026, 11, 1);
    expect(days[0]).toBe("2026-11-30"); // Monday before Dec 1
    expect(days.at(-1)).toBe("2027-01-03"); // Sunday after Dec 31
  });
  it("lists the week around a day", async () => {
    const { weekOf, daysBetween } = await import("./dates.ts");
    expect(weekOf("2026-12-03", 1)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weekOf("2026-12-03", 0)[0]).toBe("2026-11-29");
    expect(daysBetween("2026-11-29", "2026-12-03T10:00")).toBe(4);
  });
});
