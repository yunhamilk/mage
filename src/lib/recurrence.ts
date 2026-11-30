// Repeating tasks. A date can repeat ("every week"); when its row is marked done, a fresh copy
// is made for the next date and the finished one stays as a record.
import type { DatabaseSchema, NewPage, PageMeta, PropertyValue } from "./types.ts";
import { addDays, dayOf, parseDay, timeOf, toDay, today } from "./dates.ts";

export type Repeat = "daily" | "weekdays" | "weekly" | "biweekly" | "monthly" | "yearly";

export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: "Every day",
  weekdays: "Every weekday",
  weekly: "Every week",
  biweekly: "Every 2 weeks",
  monthly: "Every month",
  yearly: "Every year",
};

/** Where a date column's repeat setting is kept in a row's values. */
export const repeatKey = (propId: string) => `${propId}:repeat`;

const isRepeat = (v: unknown): v is Repeat => typeof v === "string" && v in REPEAT_LABELS;

function addMonths(day: string, n: number): string {
  const d = parseDay(day);
  const want = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  // Jan 31 + 1 month → Feb 28 (not Mar 3).
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(want, last));
  return toDay(target);
}

/** The next date after `value` (keeps the time of day, if any). */
export function nextDate(value: string, every: Repeat): string {
  const day = dayOf(value);
  let next: string;
  switch (every) {
    case "daily":
      next = addDays(day, 1);
      break;
    case "weekdays": {
      next = addDays(day, 1);
      while ([0, 6].includes(parseDay(next).getDay())) next = addDays(next, 1);
      break;
    }
    case "weekly":
      next = addDays(day, 7);
      break;
    case "biweekly":
      next = addDays(day, 14);
      break;
    case "monthly":
      next = addMonths(day, 1);
      break;
    case "yearly":
      next = addMonths(day, 12);
      break;
  }
  const t = timeOf(value);
  return t ? `${next}T${t}` : next;
}

/**
 * The row to make when `row` has just been finished, or null if it doesn't repeat.
 * Dates move forward until they're today or later, the status goes back to "to do",
 * checkboxes are cleared, and everything else is copied.
 */
export function nextOccurrence(row: PageMeta, schema: DatabaseSchema, now = today()): NewPage | null {
  const props: Record<string, PropertyValue> = { ...row.props };
  let repeats = false;
  for (const p of schema.properties) {
    if (p.type !== "date") continue;
    const every = row.props[repeatKey(p.id)];
    const v = row.props[p.id];
    if (!isRepeat(every) || typeof v !== "string" || !v) continue;
    repeats = true;
    let next = nextDate(v, every);
    for (let i = 0; i < 1000 && dayOf(next) < now; i++) next = nextDate(next, every);
    props[p.id] = next;
  }
  if (!repeats) return null;
  for (const p of schema.properties) {
    if (p.type === "status") {
      const todo = p.options?.find((o) => o.group === "todo") ?? p.options?.[0];
      props[p.id] = todo?.id ?? null;
    }
    if (p.type === "checkbox") props[p.id] = false;
  }
  return { parentId: row.parentId, title: row.title, icon: row.icon, props, position: row.position + 0.001 };
}

/** The finished row keeps its values but stops repeating (the new copy carries it on). */
export function withoutRepeat(row: PageMeta): Record<string, PropertyValue> {
  const props = { ...row.props };
  for (const k of Object.keys(props)) if (k.endsWith(":repeat")) props[k] = null;
  return props;
}
