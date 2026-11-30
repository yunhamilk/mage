// Reminders and automations: deciding when they're due and what they change.
// No React and no saving here; the store and the scheduler do that.
import type { Automation, AutomationAction, DatabaseSchema, PageMeta, Property, PropertyValue } from "./types.ts";
import { effectiveType, run, toPropertyValue, toText, type FVal } from "./formula.ts";
import { Computer } from "./compute.ts";
import { displayText, isDone } from "./query.ts";
import { formatDate, toDay } from "./dates.ts";

// ---------- reminders on dates ----------

/** Where a date column's reminder is kept in a row's values (minutes before the date). */
export const remindKey = (propId: string) => `${propId}:remind`;

export const REMIND_OPTIONS: [number, string][] = [
  [0, "At the time"],
  [10, "10 minutes before"],
  [60, "1 hour before"],
  [1440, "1 day before"],
  [2880, "2 days before"],
  [10080, "1 week before"],
];

/**
 * When a reminder for `value` goes off. Dates without a time count as `allDayTime` (e.g. 9:00)
 * on that day. `offsetMinutes` < 0 means before.
 */
export function triggerAt(value: string, offsetMinutes: number, allDayTime = "09:00"): number {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  const [h, mi] = (value.length > 10 ? value.slice(11, 16) : allDayTime).split(":").map(Number);
  return new Date(y, m - 1, d, h, mi).getTime() + offsetMinutes * 60_000;
}

export interface Due {
  key: string; // so each one only goes off once
  at: number;
  row: PageMeta; // with formula results filled in
  database: PageMeta;
  schema: DatabaseSchema;
  kind: "reminder" | "automation";
  propId: string;
  automation?: Automation;
}

/** Missed while the app was closed? Still tell you, if it's less than this old. */
const CATCH_UP_MS = 3 * 86_400_000;

/** Everything that should go off now and hasn't yet. */
export function dueNow(
  pages: Record<string, PageMeta>,
  now: number,
  fired: Record<string, number>,
  allDayTime = "09:00",
): Due[] {
  const out: Due[] = [];
  const calc = new Computer(pages, new Date(now));
  for (const database of Object.values(pages)) {
    if (database.kind !== "database" || database.trashedAt || !database.schema || database.schema.sources) continue;
    const rows = calc.rows(database.id);
    if (!rows.length) continue;
    const schema = calc.schema(database.id);
    const dates = schema.properties.filter((p) => effectiveType(p) === "date");
    const dateAutomations = (schema.automations ?? []).filter((a) => a.enabled && a.trigger.type === "date");
    for (const row of rows) {
      for (const p of dates) {
        const v = row.props[p.id];
        const before = row.props[remindKey(p.id)];
        if (typeof v !== "string" || !v || typeof before !== "number" || isDone(row, schema)) continue;
        const at = triggerAt(v, -before, allDayTime);
        const key = `r:${row.id}:${p.id}:${v}:${before}`;
        if (at <= now && at > now - CATCH_UP_MS && !fired[key])
          out.push({ key, at, row, database, schema, kind: "reminder", propId: p.id });
      }
      for (const a of dateAutomations) {
        const t = a.trigger as { type: "date"; propId: string; offsetMinutes: number };
        const v = row.props[t.propId];
        if (typeof v !== "string" || !v) continue;
        const at = triggerAt(v, t.offsetMinutes, allDayTime);
        const key = `a:${a.id}:${row.id}:${v}`;
        const since = Math.max(now - CATCH_UP_MS, Date.parse(a.createdAt) || 0);
        if (at <= now && at > since && !fired[key])
          out.push({ key, at, row, database, schema, kind: "automation", propId: t.propId, automation: a });
      }
    }
  }
  return out.sort((x, y) => x.at - y.at);
}

// ---------- automations ----------

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Does this change (or new row, when `before` is null) set off the automation? */
export function triggeredBy(a: Automation, before: PageMeta | null, after: PageMeta): boolean {
  if (!a.enabled) return false;
  const t = a.trigger;
  if (t.type === "created") return before === null;
  if (t.type !== "changed" || !before) return false;
  const was = t.propId === "title" ? before.title : before.props[t.propId];
  const now = t.propId === "title" ? after.title : after.props[t.propId];
  if (same(was, now)) return false;
  if (!t.to) return true;
  if (t.to === "checked") return now === true;
  if (t.to === "unchecked") return now !== true;
  return Array.isArray(now) ? now.includes(t.to) && !(Array.isArray(was) && was.includes(t.to)) : now === t.to;
}

/** Turns a formula result into a value for a column of a given kind. */
export function fitValue(p: Property, v: FVal, optionFor: (name: string) => string): PropertyValue {
  const pv = toPropertyValue(v);
  switch (p.type) {
    case "date":
      return typeof pv === "string" && /^\d{4}-\d{2}-\d{2}/.test(pv) ? pv : null;
    case "number":
      return typeof pv === "number" ? pv : pv === null || pv === "" || isNaN(Number(pv)) ? null : Number(pv);
    case "checkbox":
      return pv === true || pv === "true" || (typeof pv === "number" && pv !== 0);
    case "select":
    case "status": {
      const name = toText(v).trim();
      return name ? optionFor(name) : null;
    }
    case "multi_select":
      return (Array.isArray(v) ? v.map(toText) : toText(v).split(",")).map((s) => s.trim()).filter(Boolean).map(optionFor);
    case "formula":
      return null;
    default:
      return pv === null ? null : toText(v);
  }
}

/** "{Name} is due {Due}" → "Essay is due Dec 10". {today} and {now} are the date and time now. */
export function fillIn(message: string, row: PageMeta, schema: DatabaseSchema, now = new Date()): string {
  return message.replace(/\{([^}]+)\}/g, (all, name: string) => {
    const own = schema.properties.some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!own && /^today$/i.test(name.trim())) return formatDate(toDay(now));
    if (!own && /^now$/i.test(name.trim())) return now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    if (/^(name|title)$/i.test(name.trim()) && !schema.properties.some((p) => p.name.toLowerCase() === name.trim().toLowerCase()))
      return row.title || "Untitled";
    const p = schema.properties.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!p) return all;
    const v = row.props[p.id] ?? null;
    if (effectiveType(p) === "date" && typeof v === "string" && v) return formatDate(v);
    return displayText(p, v);
  });
}

/**
 * What an automation does to a row: the values to set, and notification texts.
 * `row` should have formula results filled in. `optionFor(propId, name)` finds or makes a choice.
 */
export function runActions(
  a: Automation,
  row: PageMeta,
  schema: DatabaseSchema,
  optionFor: (propId: string, name: string) => string,
  now = new Date(),
): {
  props: Record<string, PropertyValue>;
  messages: string[];
  creates: { databaseId: string; title: string; linkVia?: string; templateId?: string; open?: boolean }[];
  related: { relationId: string; propId: string; formula: string }[];
  edits: Extract<AutomationAction, { type: "editRows" }>[];
  opens: { pageId?: string; url?: string }[];
  inserts: { kind: Extract<AutomationAction, { type: "insert" }>["kind"]; text: string }[];
} {
  const props: Record<string, PropertyValue> = {};
  const messages: string[] = [];
  const creates: { databaseId: string; title: string; linkVia?: string; templateId?: string; open?: boolean }[] = [];
  const related: { relationId: string; propId: string; formula: string }[] = [];
  const edits: Extract<AutomationAction, { type: "editRows" }>[] = [];
  const opens: { pageId?: string; url?: string }[] = [];
  const inserts: { kind: Extract<AutomationAction, { type: "insert" }>["kind"]; text: string }[] = [];
  let current = row;
  for (const act of a.actions) {
    if (act.type === "notify") {
      messages.push(fillIn(act.message || "{Name}", current, schema, now));
      continue;
    }
    if (act.type === "createRow") {
      creates.push({
        databaseId: act.databaseId,
        // A template's own name is used when the title is left blank.
        title: act.title ? fillIn(act.title, current, schema, now) : act.templateId ? "" : fillIn("{Name}", current, schema, now),
        linkVia: act.linkVia,
        templateId: act.templateId,
        open: act.open,
      });
      continue;
    }
    if (act.type === "timer") {
      const total = typeof current.props[act.propId] === "number" ? (current.props[act.propId] as number) : 0;
      const sinceKey = `${act.propId}:since`;
      const since = current.props[sinceKey];
      const running = typeof since === "string" && since ? Date.parse(since) : null;
      const change: Record<string, PropertyValue> = {};
      if (running && act.mode !== "start") {
        change[act.propId] = Math.round(total + Math.max(0, now.getTime() - running) / 1000);
        change[sinceKey] = null;
      } else if (!running && act.mode !== "stop") change[sinceKey] = now.toISOString();
      Object.assign(props, change);
      current = { ...current, props: { ...current.props, ...change } };
      continue;
    }
    if (act.type === "updateRelated") {
      related.push({ relationId: act.relationId, propId: act.propId, formula: act.formula });
      continue;
    }
    if (act.type === "editRows") {
      edits.push(act);
      continue;
    }
    if (act.type === "open") {
      if (act.pageId || act.url) opens.push({ pageId: act.pageId, url: act.url ? fillIn(act.url, current, schema, now) : undefined });
      continue;
    }
    if (act.type === "insert") {
      inserts.push({ kind: act.kind, text: fillIn(act.text, current, schema, now) });
      continue;
    }
    if (act.type === "confirm") continue; // asked by whoever runs the steps (a button)
    const p = schema.properties.find((x) => x.id === act.propId);
    if (!p || p.type === "formula") continue;
    let value: PropertyValue;
    if (act.type === "set") value = act.value;
    else {
      try {
        value = fitValue(p, run(act.formula, { row: current, schema, now }), (name) => optionFor(p.id, name));
      } catch {
        continue; // a broken formula sets nothing
      }
    }
    props[p.id] = value;
    // Later steps see earlier changes (e.g. set a date, then notify with it).
    current = { ...current, props: { ...current.props, [p.id]: value } };
  }
  return { props, messages, creates, related, edits, opens, inserts };
}
