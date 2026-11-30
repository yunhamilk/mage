// Changes to a database's columns ("properties"). Pure functions returning new objects.
import type {
  DatabaseSchema,
  OptionColor,
  PageMeta,
  Property,
  PropertyType,
  PropertyValue,
  SelectOption,
  View,
} from "./types.ts";
import { newId } from "./templates.ts";
import { displayText } from "./query.ts";

export const COLORS: OptionColor[] = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];

export const TYPE_LABELS: Record<PropertyType, string> = {
  text: "Text",
  number: "Number",
  select: "Select",
  multi_select: "Multi-select",
  status: "Status",
  date: "Date",
  checkbox: "Checkbox",
  url: "URL",
  formula: "Formula",
  relation: "Relation",
  rollup: "Rollup",
  timer: "Time tracking",
  files: "Files & media",
  button: "Button",
};

export const hasOptions = (t: PropertyType) =>
  t === "select" || t === "multi_select" || t === "status";

/** The color for a new choice: your own colors in turn if you have some, otherwise the built-in ones. */
export function nextColor(options: SelectOption[], mine: string[] = []): OptionColor {
  if (mine.length) return mine[options.length % mine.length];
  return COLORS[(options.length + 1) % COLORS.length];
}

export function newProperty(schema: DatabaseSchema, type: PropertyType = "text"): Property {
  const base = TYPE_LABELS[type];
  let name = base;
  for (let i = 2; schema.properties.some((p) => p.name === name); i++) name = `${base} ${i}`;
  return {
    id: newId(),
    name,
    type,
    ...(hasOptions(type) ? { options: type === "status" ? defaultStatusOptions() : [] } : {}),
    ...(type === "formula" ? { formula: "" } : {}),
  };
}

export function defaultStatusOptions(): SelectOption[] {
  return [
    { id: newId(), name: "Not started", color: "gray", group: "todo" },
    { id: newId(), name: "In progress", color: "blue", group: "in_progress" },
    { id: newId(), name: "Done", color: "green", group: "done" },
  ];
}

export function updateProperty(
  schema: DatabaseSchema,
  id: string,
  patch: Partial<Property>,
): DatabaseSchema {
  return {
    ...schema,
    properties: schema.properties.map((p) => (p.id === id ? { ...p, ...patch } : p)),
  };
}

export function removeProperty(schema: DatabaseSchema, id: string): DatabaseSchema {
  return {
    // Everything else about the database (automations, templates, combined sources…) stays.
    ...schema,
    properties: schema.properties.filter((p) => p.id !== id),
    views: schema.views.map((v) => ({
      ...v,
      filters: v.filters.filter((f) => f.propertyId !== id),
      sorts: v.sorts.filter((s) => s.propertyId !== id),
      hiddenProperties: v.hiddenProperties.filter((h) => h !== id),
      groupBy: v.groupBy === id ? undefined : v.groupBy,
      dateProperty: v.dateProperty === id ? undefined : v.dateProperty,
    })),
  };
}

/**
 * A linked database (one shown in a page other than its own) keeps its own views: its own tabs,
 * filters, sorts, board grouping… Everything else (columns, automations…) belongs to the database.
 * Given the database's real settings, the placement's views and a change made through the
 * placement, this says what goes where.
 */
export function splitViews(
  real: DatabaseSchema,
  own: View[],
  next: DatabaseSchema,
): { views: View[] | null; database: DatabaseSchema | null } {
  const views = next.views !== own ? next.views : null;
  const keys = new Set([...Object.keys(real), ...Object.keys(next)]) as Set<keyof DatabaseSchema>;
  const changed = [...keys].some((k) => k !== "views" && next[k] !== real[k]);
  if (!changed) return { views, database: null };
  // Columns removed here are also cleared out of the database's own views.
  let cleaned: DatabaseSchema = real;
  const kept = new Set(next.properties.map((p) => p.id));
  for (const p of real.properties) if (!kept.has(p.id)) cleaned = removeProperty(cleaned, p.id);
  return { views, database: { ...next, views: cleaned.views } };
}

export function updateView(schema: DatabaseSchema, id: string, patch: Partial<View>): DatabaseSchema {
  return { ...schema, views: schema.views.map((v) => (v.id === id ? { ...v, ...patch } : v)) };
}

/**
 * Changing a column's type. Returns the new property and, for each row whose value
 * has to change, the new value. Text turns into options when switching to a select.
 */
export function changeType(
  prop: Property,
  type: PropertyType,
  rows: PageMeta[],
): { prop: Property; values: Map<string, PropertyValue> } {
  const values = new Map<string, PropertyValue>();
  const next: Property = { id: prop.id, name: prop.name, type };
  // Calculated and linked columns start empty; switching to one clears what was typed in.
  if (["formula", "relation", "rollup", "timer", "files", "button"].includes(type)) {
    if (type === "formula") next.formula = "";
    if (type === "button") next.button = { label: prop.name, actions: [] };
    for (const r of rows) values.set(r.id, null);
    return { prop: next, values };
  }
  const texts = (v: PropertyValue): string[] => {
    const t = displayText(prop, v);
    if (!t) return [];
    return prop.type === "multi_select" || type === "multi_select"
      ? t.split(",").map((s) => s.trim()).filter(Boolean)
      : [t];
  };

  if (hasOptions(type)) {
    const options: SelectOption[] =
      type === "status" && !hasOptions(prop.type)
        ? defaultStatusOptions()
        : (prop.options ?? []).map((o) => ({ ...o }));
    if (type === "status") for (const o of options) o.group ??= "todo";
    if (type !== "status") for (const o of options) delete o.group;
    const optionFor = (name: string) => {
      let o = options.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!o) {
        o = { id: newId(), name, color: nextColor(options), ...(type === "status" ? { group: "todo" as const } : {}) };
        options.push(o);
      }
      return o.id;
    };
    for (const r of rows) {
      const names = texts(r.props[prop.id] ?? null);
      const ids = names.map(optionFor);
      values.set(r.id, type === "multi_select" ? ids : (ids[0] ?? null));
    }
    next.options = options;
  } else {
    for (const r of rows) {
      const v = r.props[prop.id] ?? null;
      let out: PropertyValue = null;
      const t = displayText(prop, v);
      if (type === "text" || type === "url") out = t || null;
      else if (type === "number") out = t !== "" && !isNaN(Number(t)) ? Number(t) : null;
      else if (type === "checkbox") out = v === true || ["yes", "true", "done", "1"].includes(t.toLowerCase());
      else if (type === "date") out = typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v : null;
      values.set(r.id, out);
    }
  }
  return { prop: next, values };
}
