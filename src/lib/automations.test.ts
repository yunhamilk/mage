import { describe, expect, it } from "vitest";
import { dueNow, fillIn, remindKey, runActions, triggerAt, triggeredBy } from "./automations.ts";
import type { Automation, DatabaseSchema, PageMeta } from "./types.ts";

const schema: DatabaseSchema = {
  properties: [
    { id: "due", name: "Due", type: "date" },
    { id: "st", name: "Status", type: "status", options: [
      { id: "todo", name: "To do", color: "gray", group: "todo" },
      { id: "done", name: "Done", color: "green", group: "done" },
    ] },
    { id: "finished", name: "Finished on", type: "date" },
    { id: "warn", name: "Warn", type: "formula", formula: 'dateAdd(prop("Due"), -2, "days")' },
  ],
  views: [],
};
const row = (props: PageMeta["props"], title = "Essay"): PageMeta => ({
  id: "r1", parentId: "db", kind: "page", title, icon: null, schema: null, props,
  position: 0, createdAt: "", updatedAt: "", trashedAt: null,
});
const auto = (trigger: Automation["trigger"], actions: Automation["actions"] = []): Automation => ({
  id: "a1", name: "", enabled: true, createdAt: "2026-11-01T00:00:00Z", trigger, actions,
});

describe("automations: when", () => {
  it("fires when a value changes to the chosen one, not when it stays", () => {
    const a = auto({ type: "changed", propId: "st", to: "done" });
    expect(triggeredBy(a, row({ st: "todo" }), row({ st: "done" }))).toBe(true);
    expect(triggeredBy(a, row({ st: "done" }), row({ st: "done" }))).toBe(false);
    expect(triggeredBy(a, row({ st: "done" }), row({ st: "todo" }))).toBe(false);
  });
  it("fires for new rows", () => {
    expect(triggeredBy(auto({ type: "created" }), null, row({}))).toBe(true);
    expect(triggeredBy(auto({ type: "created" }), row({}), row({}))).toBe(false);
  });
  it("does nothing when turned off", () => {
    expect(triggeredBy({ ...auto({ type: "created" }), enabled: false }, null, row({}))).toBe(false);
  });
});

describe("automations: then", () => {
  it("sets a date from a formula and fills values into the message", () => {
    const a = auto({ type: "changed", propId: "st", to: "done" }, [
      { type: "setFormula", propId: "finished", formula: "today()" },
      { type: "notify", message: "Finished {Name} on {Finished on}" },
    ]);
    const out = runActions(a, row({ st: "done" }), schema, () => "x", new Date(2026, 10, 29, 10));
    expect(out.props).toEqual({ finished: "2026-11-29" });
    expect(out.messages).toEqual(["Finished Essay on Nov 29"]);
  });
  it("sets a choice by name through a formula", () => {
    const a = auto({ type: "created" }, [{ type: "setFormula", propId: "st", formula: '"Done"' }]);
    const out = runActions(a, row({}), schema, (_p, name) => (name === "Done" ? "done" : "?"));
    expect(out.props).toEqual({ st: "done" });
  });
  it("fillIn leaves unknown names alone", () => {
    expect(fillIn("{Nope} {Name}", row({}), schema)).toBe("{Nope} Essay");
  });
});

describe("reminders and date automations", () => {
  const db: PageMeta = { ...row({}), id: "db", parentId: null, kind: "database", title: "Tasks", schema };
  it("dates without a time go off at the chosen time of day", () => {
    expect(new Date(triggerAt("2026-12-10", -1440, "09:00")).toString()).toContain("Dec 09 2026 09:00");
    expect(new Date(triggerAt("2026-12-10T14:30", -60)).toString()).toContain("Dec 10 2026 13:30");
  });
  it("finds a reminder that's due, once", () => {
    const r = row({ due: "2026-12-10T14:30", [remindKey("due")]: 60, st: "todo" });
    const pages = { db, r1: r };
    const now = triggerAt("2026-12-10T14:30", -59);
    const due = dueNow(pages, now, {});
    expect(due.map((d) => d.kind)).toEqual(["reminder"]);
    expect(dueNow(pages, now, { [due[0].key]: now })).toEqual([]);
    expect(dueNow(pages, triggerAt("2026-12-10T14:30", -61), {})).toEqual([]); // not yet
  });
  it("skips reminders for finished tasks", () => {
    const pages = { db, r1: row({ due: "2026-12-10", [remindKey("due")]: 0, st: "done" }) };
    expect(dueNow(pages, triggerAt("2026-12-10", 1), {})).toEqual([]);
  });
  it("runs a date automation on a formula date (2 days before Due)", () => {
    const withAuto = { ...db, schema: { ...schema, automations: [auto({ type: "date", propId: "warn", offsetMinutes: 0 }, [{ type: "notify", message: "Heads up: {Name}" }])] } };
    const pages = { db: withAuto, r1: row({ due: "2026-12-10" }) };
    const due = dueNow(pages, triggerAt("2026-12-08", 5), {});
    expect(due.map((d) => [d.kind, d.propId])).toEqual([["automation", "warn"]]);
  });
  it("doesn't fire for dates before the automation was made", () => {
    const old = { ...auto({ type: "date", propId: "due", offsetMinutes: 0 }), createdAt: "2026-12-11T00:00:00Z" };
    const pages = { db: { ...db, schema: { ...schema, automations: [old] } }, r1: row({ due: "2026-12-10" }) };
    expect(dueNow(pages, triggerAt("2026-12-11", 120), {})).toEqual([]);
  });
});

describe("buttons: start/stop the clock", () => {
  const timerAuto = (mode: "toggle" | "start" | "stop") => auto({ type: "created" }, [{ type: "timer", propId: "t", mode }]);
  it("starts a stopped clock and adds the time when it stops", () => {
    const start = new Date("2026-11-29T10:00:00Z");
    const on = runActions(timerAuto("toggle"), row({ t: 60 }), schema, () => "", start);
    expect(on.props).toEqual({ "t:since": "2026-11-29T10:00:00.000Z" });
    const off = runActions(timerAuto("toggle"), row({ t: 60, "t:since": "2026-11-29T10:00:00.000Z" }), schema, () => "", new Date("2026-11-29T10:30:00Z"));
    expect(off.props).toEqual({ t: 60 + 30 * 60, "t:since": null });
  });
  it("start and stop only do their one thing", () => {
    const running = row({ t: 0, "t:since": "2026-11-29T10:00:00.000Z" });
    expect(runActions(timerAuto("start"), running, schema, () => "").props).toEqual({});
    expect(runActions(timerAuto("stop"), row({ t: 5 }), schema, () => "").props).toEqual({});
  });
});

describe("button steps", () => {
  it("collects edits, links to open and lines to add, filling in {Name} and {today}", () => {
    const a = auto({ type: "created" }, [
      { type: "editRows", databaseId: "db2", filters: [], propId: "x", formula: "true" },
      { type: "open", url: "example.com/{Name}" },
      { type: "open", pageId: "@this" },
      { type: "insert", kind: "checkListItem", text: "{Name} on {today}" },
      { type: "confirm", message: "Sure?" },
    ]);
    const out = runActions(a, row({}), schema, () => "", new Date(2026, 10, 29, 9));
    expect(out.edits).toHaveLength(1);
    expect(out.opens).toEqual([{ pageId: undefined, url: "example.com/Essay" }, { pageId: "@this", url: undefined }]);
    expect(out.inserts[0].kind).toBe("checkListItem");
    expect(out.inserts[0].text).toMatch(/^Essay on Nov 29/);
    expect(out.props).toEqual({});
  });
  it("a column named Today wins over {today}", () => {
    const s2: DatabaseSchema = { properties: [{ id: "td", name: "Today", type: "text" }], views: [] };
    expect(fillIn("{Today}", row({ td: "mine" }), s2)).toBe("mine");
  });
});
