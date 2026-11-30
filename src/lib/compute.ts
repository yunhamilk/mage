// Works out every calculated column across the whole notebook: formulas, relations and rollups.
// A rollup can look at a formula or another rollup in the linked database ("rollups of rollups");
// loops are caught and come out empty instead of freezing the app.
import type { DatabaseSchema, PageMeta, Property, PropertyValue, RollupFn } from "./types.ts";
import { FormulaError, columnValue, effectiveType, isRowRef, run, toPropertyValue, toText, type Context, type FVal } from "./formula.ts";
import { displayText } from "./query.ts";
import { isTemplateRow } from "./rowTemplates.ts";

const CALCULATED = new Set(["formula", "rollup"]);
const BUSY = Symbol("busy");

export const ROLLUP_LABELS: Record<RollupFn, string> = {
  show: "Show the values",
  count: "Count linked rows",
  count_values: "Count values",
  count_unique: "Count different values",
  count_empty: "Count empty",
  sum: "Sum",
  average: "Average",
  median: "Median",
  min: "Smallest",
  max: "Largest",
  range: "Range (largest − smallest)",
  variance: "Variance",
  stdev: "Standard deviation",
  earliest: "Earliest date",
  latest: "Latest date",
  date_range: "Days from earliest to latest",
  checked: "Count ticked",
  unchecked: "Count not ticked",
  percent_checked: "Percent ticked",
  percent_empty: "Percent empty",
  percent_not_empty: "Percent not empty",
};

/** Which summaries make sense for a kind of column (used by rollups and the table's bottom row). */
export function summariesFor(kind: string): RollupFn[] {
  const any: RollupFn[] = ["count", "count_values", "count_empty", "count_unique", "percent_empty", "percent_not_empty"];
  if (kind === "number" || kind === "timer") return [...any, "sum", "average", "median", "min", "max", "range", "variance", "stdev"];
  if (kind === "date") return [...any, "earliest", "latest", "date_range"];
  if (kind === "checkbox") return ["count", "checked", "unchecked", "percent_checked"];
  return any;
}

export class Computer {
  private pages: Record<string, PageMeta>;
  private now: Date;
  private memo = new Map<string, PropertyValue | typeof BUSY>();
  private rowsMemo = new Map<string, PageMeta[]>();
  private schemaMemo = new Map<string, DatabaseSchema>();
  /** Formula columns with a mistake: column id → what's wrong. */
  readonly errors = new Map<string, string>();
  /** How deep formulas reading other pages' formulas have gone (to stop loops). */
  private depth = 0;

  constructor(pages: Record<string, PageMeta>, now = new Date()) {
    this.pages = pages;
    this.now = now;
  }

  private rawRows(dbId: string): PageMeta[] {
    return Object.values(this.pages).filter((r) => r.parentId === dbId && !r.trashedAt && !isTemplateRow(r));
  }

  /** A database's schema, with each formula's result kind filled in. */
  schema(dbId: string): DatabaseSchema {
    const cached = this.schemaMemo.get(dbId);
    if (cached) return cached;
    const base = this.pages[dbId]?.schema ?? { properties: [], views: [] };
    const formulas = base.properties.filter((p) => p.type === "formula");
    if (!formulas.length) {
      this.schemaMemo.set(dbId, base);
      return base;
    }
    // Find each formula's kind from the first row that gives a value.
    const kinds = new Map<string, Property["resultType"]>();
    for (const row of this.rawRows(dbId)) {
      for (const f of formulas) {
        if (kinds.has(f.id)) continue;
        const v = this.fval(row, f, base);
        const k = kindOf(v);
        if (k) kinds.set(f.id, k);
      }
      if (kinds.size === formulas.length) break;
    }
    const schema = {
      ...base,
      properties: base.properties.map((p) =>
        p.type === "formula" ? { ...p, resultType: kinds.get(p.id) ?? guessKind(p.formula ?? "") } : p,
      ),
    };
    this.schemaMemo.set(dbId, schema);
    return schema;
  }

  /** A database's rows with every calculated column filled in. */
  rows(dbId: string): PageMeta[] {
    const cached = this.rowsMemo.get(dbId);
    if (cached) return cached;
    const schema = this.pages[dbId]?.schema;
    const raw = this.rawRows(dbId);
    if (!schema || !schema.properties.some((p) => CALCULATED.has(p.type))) {
      this.rowsMemo.set(dbId, raw);
      return raw;
    }
    const out = raw.map((row) => {
      const props = { ...row.props };
      for (const p of schema.properties) if (CALCULATED.has(p.type)) props[p.id] = this.value(row, p, schema);
      return { ...row, props };
    });
    this.rowsMemo.set(dbId, out);
    return out;
  }

  /** One row (by id) with its calculated columns filled in. */
  row(id: string): PageMeta | undefined {
    const r = this.pages[id];
    if (!r?.parentId) return r;
    return this.rows(r.parentId).find((x) => x.id === id) ?? r;
  }

  /** The stored-style value of a column for a row (formulas and rollups worked out). */
  value(row: PageMeta, p: Property, schema?: DatabaseSchema): PropertyValue {
    if (!CALCULATED.has(p.type)) return row.props[p.id] ?? null;
    const key = `${row.id}|${p.id}`;
    const hit = this.memo.get(key);
    if (hit === BUSY) return null; // a loop: give up on this one
    if (hit !== undefined) return hit;
    this.memo.set(key, BUSY);
    let out: PropertyValue = null;
    const s = schema ?? this.pages[row.parentId ?? ""]?.schema ?? { properties: [], views: [] };
    if (p.type === "formula") {
      try {
        out = toPropertyValue(run(p.formula ?? "", this.context(row, s)));
      } catch (e) {
        if (!this.errors.has(p.id)) this.errors.set(p.id, e instanceof Error ? e.message : String(e));
      }
    } else out = this.rollup(row, p, s);
    this.memo.set(key, out);
    return out;
  }

  /** Everything a formula running on `row` needs, including reading linked pages. */
  context(row: PageMeta, schema: DatabaseSchema): Context {
    return {
      row,
      schema,
      now: this.now,
      lookup: (r, q) => this.fval(r, q),
      rowProp: (id, name) => {
        const target = this.pages[id];
        if (!target || target.trashedAt) return null;
        const s = this.pages[target.parentId ?? ""]?.schema ?? { properties: [], views: [] };
        return columnValue(name, this.context(target, s));
      },
    };
  }

  /** A column as a formula sees it (relations become the linked pages). */
  private fval(row: PageMeta, p: Property, schema?: DatabaseSchema): FVal {
    if (p.type === "relation") return this.linked(row, p).map((r) => ({ row: r.id, title: r.title }));
    if (p.type === "formula") {
      const s = schema ?? this.pages[row.parentId ?? ""]?.schema ?? { properties: [], views: [] };
      if (this.depth > 24) throw new FormulaError("Formulas refer to each other in a loop");
      this.depth++;
      try {
        return run(p.formula ?? "", this.context(row, s));
      } catch (e) {
        if (e instanceof FormulaError) throw e;
        return null;
      } finally {
        this.depth--;
      }
    }
    const v = this.value(row, p, schema);
    if (v === null) return null;
    if (effectiveType(p) === "date" && typeof v === "string") return { date: v };
    return v as FVal;
  }

  /** The rows a relation column points at (skipping deleted ones). */
  linked(row: PageMeta, p: Property): PageMeta[] {
    const ids = row.props[p.id];
    if (!Array.isArray(ids)) return [];
    return ids.map((id) => this.pages[id]).filter((r): r is PageMeta => Boolean(r && !r.trashedAt));
  }

  private rollup(row: PageMeta, p: Property, schema: DatabaseSchema): PropertyValue {
    const cfg = p.rollup;
    if (!cfg) return null;
    const rel = schema.properties.find((x) => x.id === cfg.relationId && x.type === "relation");
    if (!rel?.relation) return null;
    const targets = this.linked(row, rel);
    const targetSchema = this.pages[rel.relation.databaseId]?.schema ?? undefined;
    const tp = cfg.propertyId === "title" ? null : targetSchema?.properties.find((x) => x.id === cfg.propertyId);
    if (cfg.propertyId !== "title" && !tp) return cfg.fn === "count" ? targets.length : null;
    const values: PropertyValue[] = targets.map((t) => (tp ? this.value(t, tp, targetSchema) : t.title));
    return summarize(cfg.fn, values, tp ?? null);
  }
}

function isEmpty(v: PropertyValue) {
  return v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
}

/** Sums up the linked rows' values the way the rollup asks. */
export function summarize(fn: RollupFn, values: PropertyValue[], p: Property | null): PropertyValue {
  const flat = values.flatMap((v) => (Array.isArray(v) ? v : [v]));
  const nums = flat.map((v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)) ? Number(v) : null)).filter((n): n is number => n !== null);
  const dates = flat.filter((v): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)).sort();
  const round = (n: number) => Math.round(n * 1000) / 1000;
  switch (fn) {
    case "show": {
      const text = (v: PropertyValue) =>
        p && effectiveType(p) === "date" && typeof v === "string" ? v.slice(0, 10) : p ? displayText(p, v) : toText(v as FVal);
      return values.map(text).filter(Boolean).join(", ") || null;
    }
    case "count":
      return values.length;
    case "count_values":
      return flat.filter((v) => !isEmpty(v) && v !== false).length;
    case "count_unique":
      return new Set(flat.filter((v) => !isEmpty(v)).map((v) => String(v))).size;
    case "count_empty":
      return values.filter(isEmpty).length;
    case "percent_not_empty":
      return values.length ? Math.round((values.filter((v) => !isEmpty(v)).length / values.length) * 100) : null;
    case "variance":
    case "stdev": {
      if (nums.length < 2) return nums.length ? 0 : null;
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const v = nums.reduce((s, x) => s + (x - mean) ** 2, 0) / (nums.length - 1);
      return round(fn === "variance" ? v : Math.sqrt(v));
    }
    case "sum":
      return round(nums.reduce((a, b) => a + b, 0));
    case "average":
      return nums.length ? round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
    case "median": {
      if (!nums.length) return null;
      const s = [...nums].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : round((s[m - 1] + s[m]) / 2);
    }
    case "min":
      return nums.length ? Math.min(...nums) : null;
    case "max":
      return nums.length ? Math.max(...nums) : null;
    case "range":
      return nums.length ? round(Math.max(...nums) - Math.min(...nums)) : null;
    case "earliest":
      return dates[0] ?? null;
    case "latest":
      return dates[dates.length - 1] ?? null;
    case "date_range": {
      if (dates.length < 2) return dates.length ? 0 : null;
      const d = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
      return Math.round((d(dates[dates.length - 1]) - d(dates[0])) / 86_400_000);
    }
    case "checked":
      return values.filter((v) => v === true).length;
    case "unchecked":
      return values.filter((v) => v !== true).length;
    case "percent_checked":
      return values.length ? Math.round((values.filter((v) => v === true).length / values.length) * 100) : null;
    case "percent_empty":
      return values.length ? Math.round((values.filter(isEmpty).length / values.length) * 100) : null;
  }
}

function kindOf(v: FVal): Property["resultType"] | null {
  if (v === null) return null;
  if (isRowRef(v)) return "text";
  if (typeof v === "object" && !Array.isArray(v)) return "date";
  if (typeof v === "number") return "number";
  if (typeof v === "boolean") return "checkbox";
  return "text";
}

function guessKind(f: string): Property["resultType"] {
  if (/^\s*(dateAdd|dateSubtract|today|now)\s*\(/.test(f)) return "date";
  if (/^\s*(dateBetween|length|round|floor|ceil|abs|min|max|toNumber|year|month|date|day|hour|minute|sum|average|median|variance|stdev)\s*\(/.test(f)) return "number";
  if (/\.(sum|average|median|variance|stdev|length)\(\)\s*$/.test(f)) return "number";
  return "text";
}
