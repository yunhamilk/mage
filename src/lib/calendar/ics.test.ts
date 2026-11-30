import { describe, expect, it } from "vitest";
import { eventsBetween } from "./ics.ts";

const cal = (...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e.trim().split("\n").map((l) => l.trim()), "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const ms = (iso: string) => new Date(iso).getTime();
const iso = (n: string | number) => new Date(n).toISOString();
const range = (a: string, b: string) => [ms(a), ms(b)] as const;

describe("ics", () => {
  it("reads a timed event in UTC, with folded lines and escaped commas", () => {
    const text = cal(`UID:1\nSUMMARY:Lunch\\, then gym\nDTSTART:20261130T200000Z\nDTEND:20261130T210000Z`).replace(
      "SUMMARY:Lunch\\, then gym",
      "SUMMARY:Lunch\\, th\r\n en gym",
    );
    const [e] = eventsBetween(text, ...range("2026-11-01", "2026-12-01"));
    expect(e).toMatchObject({ title: "Lunch, then gym", allDay: false });
    expect(iso(e.start)).toBe("2026-11-30T20:00:00.000Z");
    expect(iso(e.end)).toBe("2026-11-30T21:00:00.000Z");
  });

  it("converts a time zone (2:30 PM in Los Angeles is 22:30 UTC in winter)", () => {
    const [e] = eventsBetween(
      cal(`UID:2\nSUMMARY:Dentist\nDTSTART;TZID=America/Los_Angeles:20261130T143000\nDURATION:PT45M`),
      ...range("2026-11-01", "2026-12-01"),
    );
    expect(iso(e.start)).toBe("2026-11-30T22:30:00.000Z");
    expect(iso(e.end)).toBe("2026-11-30T23:15:00.000Z");
  });

  it("all-day events end the day after (like Google), and multi-day ones span", () => {
    const [e] = eventsBetween(
      cal(`UID:3\nSUMMARY:Trip\nDTSTART;VALUE=DATE:20261204\nDTEND;VALUE=DATE:20261208`),
      ...range("2026-12-01", "2027-01-01"),
    );
    expect(e).toMatchObject({ allDay: true, start: "2026-12-04", end: "2026-12-08" });
  });

  it("weekly repeats keep their local time across daylight saving", () => {
    const text = cal(`UID:4\nSUMMARY:Class\nDTSTART;TZID=America/New_York:20260302T090000\nDTEND;TZID=America/New_York:20260302T100000\nRRULE:FREQ=WEEKLY;COUNT=3`);
    const starts = eventsBetween(text, ...range("2026-03-01", "2026-04-01")).map((e) => iso(e.start));
    // EST is UTC-5 until March 8, then EDT is UTC-4.
    expect(starts).toEqual(["2026-03-02T14:00:00.000Z", "2026-03-09T13:00:00.000Z", "2026-03-16T13:00:00.000Z"]);
  });

  it("every 2 weeks on Monday and Wednesday, 4 times", () => {
    const text = cal(`UID:5\nSUMMARY:Run\nDTSTART:20261130T150000Z\nDURATION:PT30M\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4`);
    const days = eventsBetween(text, ...range("2026-11-01", "2027-02-01")).map((e) => iso(e.start).slice(0, 10));
    expect(days).toEqual(["2026-11-30", "2026-12-02", "2026-12-14", "2026-12-16"]);
  });

  it("the last Friday of each month, until a date", () => {
    const text = cal(`UID:6\nSUMMARY:Payday\nDTSTART;VALUE=DATE:20261030\nRRULE:FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20270131`);
    const days = eventsBetween(text, ...range("2026-10-01", "2027-06-01")).map((e) => e.start);
    expect(days).toEqual(["2026-10-30", "2026-11-27", "2026-12-25", "2027-01-29"]);
  });

  it("the 4th Thursday of November every year (Thanksgiving)", () => {
    const text = cal(`UID:7\nSUMMARY:Thanksgiving\nDTSTART;VALUE=DATE:20241128\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH`);
    const days = eventsBetween(text, ...range("2026-01-01", "2028-01-01")).map((e) => e.start);
    expect(days).toEqual(["2026-11-26", "2027-11-25"]);
  });

  it("skips EXDATEs, applies a moved repeat, ignores cancelled events and alarms", () => {
    const text = cal(
      `UID:8\nSUMMARY:Standup\nDTSTART:20261130T160000Z\nDURATION:PT15M\nRRULE:FREQ=DAILY;COUNT=5\nEXDATE:20261201T160000Z\nBEGIN:VALARM\nTRIGGER:-PT10M\nSUMMARY:Alarm text\nEND:VALARM`,
      `UID:8\nSUMMARY:Standup (moved)\nRECURRENCE-ID:20261202T160000Z\nDTSTART:20261202T190000Z\nDURATION:PT15M`,
      `UID:9\nSUMMARY:Gone\nSTATUS:CANCELLED\nDTSTART:20261203T100000Z`,
    );
    const got = eventsBetween(text, ...range("2026-11-29", "2026-12-10"))
      .map((e) => `${iso(e.start).slice(5, 16)} ${e.title}`)
      .sort();
    expect(got).toEqual([
      "11-30T16:00 Standup",
      "12-02T19:00 Standup (moved)",
      "12-03T16:00 Standup",
      "12-04T16:00 Standup",
    ]);
  });

  it("only returns events inside the range asked for", () => {
    const text = cal(`UID:10\nSUMMARY:Daily\nDTSTART:20260101T120000Z\nRRULE:FREQ=DAILY`);
    const got = eventsBetween(text, ...range("2026-12-01", "2026-12-04"));
    expect(got.map((e) => iso(e.start).slice(0, 10))).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });
});
