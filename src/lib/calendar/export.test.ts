import { describe, expect, it } from "vitest";
import { googleCalendarUrl, icsFile } from "./export.ts";

describe("adding to a calendar", () => {
  it("makes a Google Calendar link for an all-day date", () => {
    const url = new URL(googleCalendarUrl("Essay due", "2026-12-10"));
    expect(url.searchParams.get("text")).toBe("Essay due");
    expect(url.searchParams.get("dates")).toBe("20261210/20261211");
  });
  it("makes a one-hour event for a date with a time", () => {
    const url = new URL(googleCalendarUrl("Dentist", "2026-12-10T23:30"));
    expect(url.searchParams.get("dates")).toBe("20261210T233000/20261211T003000");
  });
  it("makes an .ics file with an alarm", () => {
    const ics = icsFile("Dentist, 2pm", "2026-12-10T14:00", 30);
    expect(ics).toContain("DTSTART:20261210T140000");
    expect(ics).toContain("SUMMARY:Dentist\\, 2pm");
    expect(ics).toContain("TRIGGER:-PT30M");
  });
});
