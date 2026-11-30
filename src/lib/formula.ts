// Formulas: a column whose value is calculated from the row's other columns, like Notion's.
//
//   prop("Due")                         another column's value
//   dateAdd(prop("Due"), -3, "days")    3 days before the due date
//   if(prop("Done"), "✓", "to do")      choose between two values
//   dateBetween(prop("Due"), today(), "days")
//   prop("Price") * prop("Qty")
//
// Operators: + - * / %  == != > < >= <=  and or not (also && || !). Text joins with +.
//
// Lists and linked pages (Notion-style): a relation column is a list of the linked pages, and
// `current` is each item in turn inside map / filter / find / some / every:
//   prop("Tasks").filter(current.prop("Done")).map(current.prop("Hours")).sum()
//   prop("Project").first().prop("Due")
// `x.f(a)` is the same as `f(x, a)`.
import type { DatabaseSchema, PageMeta, Property, PropertyValue } from "./types.ts";
import { toDay } from "./dates.ts";

/** A date value inside a formula: "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm". */
export interface FDate {
  date: string;
}
/** A linked page (from a relation column) inside a formula. As text it's the page's name. */
export interface FRow {
  row: string;
  title: string;
}
export type FVal = number | string | boolean | FDate | FRow | FVal[] | null;

export class FormulaError extends Error {}

// ---------- reading the formula ----------

type Tok = { t: "num"; v: number } | { t: "str"; v: string } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = src.slice(i).match(/^\d*\.?\d+/)!;
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'" || c === "“" || c === "”") {
      const close = c === "“" ? "”" : c;
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== close && !(close === "”" && src[j] === '"')) {
        if (src[j] === "\\" && j + 1 < src.length) j++;
        s += src[j++];
      }
      if (j >= src.length) throw new FormulaError("A piece of text is missing its closing quote");
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)!;
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", ">=", "<=", "&&", "||"].includes(two)) {
      out.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/%()<>,!=.".includes(c)) {
      out.push({ t: "op", v: c === "=" ? "==" : c });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected "${c}"`);
  }
  return out;
}

type Node =
  | { k: "lit"; v: FVal }
  | { k: "call"; name: string; args: Node[] }
  | { k: "cur" }
  | { k: "idx" }
  | { k: "un"; op: string; x: Node }
  | { k: "bin"; op: string; a: Node; b: Node };

const PREC: Record<string, number> = {
  "||": 1, or: 1,
  "&&": 2, and: 2,
  "==": 3, "!=": 3, ">": 3, "<": 3, ">=": 3, "<=": 3,
  "+": 4, "-": 4,
  "*": 5, "/": 5, "%": 5,
};

export function parse(src: string): Node {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (v: string) => {
    const t = peek();
    return t && ((t.t === "op" && t.v === v) || (t.t === "id" && t.v === v));
  };
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}"`);
    pos++;
  };

  const primary = (): Node => {
    const t = peek();
    if (!t) throw new FormulaError("The formula ends too early");
    pos++;
    if (t.t === "num") return { k: "lit", v: t.v };
    if (t.t === "str") return { k: "lit", v: t.v };
    if (t.t === "op" && t.v === "(") {
      const e = expr(0);
      expect(")");
      return e;
    }
    if (t.t === "op" && (t.v === "-" || t.v === "!")) return { k: "un", op: t.v, x: unary() };
    if (t.t === "id") {
      if (t.v === "true" || t.v === "false") return { k: "lit", v: t.v === "true" };
      if (t.v === "current") return { k: "cur" };
      if (t.v === "index") return { k: "idx" };
      if (t.v === "not") return { k: "un", op: "!", x: unary() };
      if (isOp("(")) {
        pos++;
        const args: Node[] = [];
        if (!isOp(")")) {
          args.push(expr(0));
          while (isOp(",")) {
            pos++;
            args.push(expr(0));
          }
        }
        expect(")");
        return { k: "call", name: t.v, args };
      }
      throw new FormulaError(`"${t.v}" isn't a function or value. Use prop("${t.v}") for a column.`);
    }
    throw new FormulaError(`Unexpected "${t.v}"`);
  };
  // x.f(a, b) means f(x, a, b): lets formulas read left to right, like Notion's.
  const postfix = (): Node => {
    let node = primary();
    while (isOp(".")) {
      pos++;
      const t = peek();
      if (!t || t.t !== "id") throw new FormulaError('Expected a function name after "."');
      pos++;
      const args: Node[] = [node];
      if (isOp("(")) {
        pos++;
        if (!isOp(")")) {
          args.push(expr(0));
          while (isOp(",")) {
            pos++;
            args.push(expr(0));
          }
        }
        expect(")");
      }
      node = { k: "call", name: t.v, args };
    }
    return node;
  };
  const unary = (): Node => postfix();

  const expr = (min: number): Node => {
    let left = postfix();
    for (;;) {
      const t = peek();
      if (!t) break;
      const op = t.v as string;
      const p = (t.t === "op" || t.t === "id") && PREC[op];
      if (!p || p < min) break;
      pos++;
      const right = expr(p + 1);
      left = { k: "bin", op: op === "and" ? "&&" : op === "or" ? "||" : op, a: left, b: right };
    }
    return left;
  };

  if (!toks.length) throw new FormulaError("The formula is empty");
  const tree = expr(0);
  if (pos < toks.length) throw new FormulaError(`Unexpected "${(toks[pos] as { v: unknown }).v}"`);
  return tree;
}

// ---------- values ----------

const isDate = (v: FVal): v is FDate => typeof v === "object" && v !== null && !Array.isArray(v) && "date" in v;
export const isRowRef = (v: FVal): v is FRow => typeof v === "object" && v !== null && !Array.isArray(v) && "row" in v;
const hasTime = (d: FDate) => d.date.length > 10;

function toJs(d: FDate): Date {
  const [y, m, day] = d.date.slice(0, 10).split("-").map(Number);
  const [h, mi] = hasTime(d) ? d.date.slice(11, 16).split(":").map(Number) : [0, 0];
  return new Date(y, m - 1, day, h, mi);
}
function fromJs(dt: Date, withTime: boolean): FDate {
  const day = toDay(dt);
  if (!withTime) return { date: day };
  return { date: `${day}T${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}` };
}

function truthy(v: FVal): boolean {
  if (Array.isArray(v)) return v.length > 0;
  return v !== null && v !== false && v !== 0 && v !== "";
}

export function toText(v: FVal): string {
  if (v === null) return "";
  if (Array.isArray(v)) return v.map(toText).join(", ");
  if (isRowRef(v)) return v.title || "Untitled";
  if (isDate(v)) return formatDate(v, hasTime(v) ? "MMM D, YYYY h:mm A" : "MMM D, YYYY");
  if (typeof v === "number") return String(Math.round(v * 1e10) / 1e10);
  return String(v);
}

function num(v: FVal, fn: string): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return 0;
  if (typeof v === "string" && !isNaN(Number(v))) return Number(v);
  throw new FormulaError(`${fn} needs a number, but got ${describe(v)}`);
}
function date(v: FVal, fn: string): FDate {
  if (isDate(v)) return v;
  throw new FormulaError(`${fn} needs a date, but got ${describe(v)}`);
}
function describe(v: FVal) {
  if (v === null) return "an empty value";
  if (isDate(v)) return "a date";
  if (isRowRef(v)) return "a linked page";
  if (Array.isArray(v)) return "a list";
  return typeof v === "string" ? `the text "${v}"` : `${typeof v === "number" ? "the number" : ""} ${v}`.trim();
}

const UNITS = ["minutes", "hours", "days", "weeks", "months", "years"] as const;
type Unit = (typeof UNITS)[number];
function unit(v: FVal): Unit {
  const u = String(v ?? "").toLowerCase().replace(/s?$/, "s") as Unit;
  if (!UNITS.includes(u)) throw new FormulaError(`Unit must be one of: ${UNITS.join(", ")}`);
  return u;
}

function addTo(d: FDate, n: number, u: Unit): FDate {
  const dt = toJs(d);
  switch (u) {
    case "minutes":
      dt.setMinutes(dt.getMinutes() + n);
      return fromJs(dt, true);
    case "hours":
      dt.setHours(dt.getHours() + n);
      return fromJs(dt, true);
    case "days":
      dt.setDate(dt.getDate() + n);
      break;
    case "weeks":
      dt.setDate(dt.getDate() + 7 * n);
      break;
    case "months":
    case "years": {
      const want = dt.getDate();
      dt.setDate(1);
      dt.setMonth(dt.getMonth() + (u === "years" ? 12 * n : n));
      const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
      dt.setDate(Math.min(want, last));
      break;
    }
  }
  return fromJs(dt, hasTime(d));
}

function between(a: FDate, b: FDate, u: Unit): number {
  const da = toJs(a);
  const db = toJs(b);
  if (u === "months" || u === "years") {
    let months = (da.getFullYear() - db.getFullYear()) * 12 + (da.getMonth() - db.getMonth());
    if (months > 0 && da.getDate() < db.getDate()) months--;
    if (months < 0 && da.getDate() > db.getDate()) months++;
    return u === "years" ? Math.trunc(months / 12) : months;
  }
  if (u === "days" || u === "weeks") {
    // Whole calendar days, so "tomorrow" is 1 day away even if it's late tonight.
    const days = Math.round(
      (Date.UTC(da.getFullYear(), da.getMonth(), da.getDate()) - Date.UTC(db.getFullYear(), db.getMonth(), db.getDate())) /
        86_400_000,
    );
    return u === "weeks" ? Math.trunc(days / 7) : days;
  }
  const ms = da.getTime() - db.getTime();
  return Math.trunc(ms / (u === "hours" ? 3_600_000 : 60_000));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function formatDate(d: FDate, pattern: string): string {
  const dt = toJs(d);
  const h = dt.getHours();
  const map: Record<string, string> = {
    YYYY: String(dt.getFullYear()),
    MMMM: MONTHS[dt.getMonth()],
    MMM: MONTHS[dt.getMonth()].slice(0, 3),
    MM: String(dt.getMonth() + 1).padStart(2, "0"),
    M: String(dt.getMonth() + 1),
    dddd: DAYS[dt.getDay()],
    ddd: DAYS[dt.getDay()].slice(0, 3),
    DD: String(dt.getDate()).padStart(2, "0"),
    D: String(dt.getDate()),
    HH: String(h).padStart(2, "0"),
    H: String(h),
    hh: String(h % 12 || 12).padStart(2, "0"),
    h: String(h % 12 || 12),
    mm: String(dt.getMinutes()).padStart(2, "0"),
    A: h < 12 ? "AM" : "PM",
  };
  return pattern.replace(/YYYY|MMMM|MMM|MM|M|dddd|ddd|DD|D|HH|H|hh|h|mm|A/g, (t) => map[t]);
}

function compare(a: FVal, b: FVal): number {
  if (isDate(a) && isDate(b)) return toJs(a).getTime() - toJs(b).getTime();
  if (typeof a === "number" || typeof b === "number") return num(a, "Comparing") - num(b, "Comparing");
  return toText(a).localeCompare(toText(b));
}
function equal(a: FVal, b: FVal): boolean {
  if (isDate(a) && isDate(b)) return a.date === b.date;
  if (isRowRef(a) && isRowRef(b)) return a.row === b.row;
  if (isRowRef(a) || isRowRef(b)) return toText(a) === toText(b);
  if (Array.isArray(a) || Array.isArray(b)) return toText(a) === toText(b);
  if (typeof a === "number" && typeof b === "string") return a === Number(b);
  if (typeof b === "number" && typeof a === "string") return b === Number(a);
  return (a ?? "") === (b ?? "");
}

// ---------- running a formula ----------

export interface Context {
  row: PageMeta;
  schema: DatabaseSchema;
  now?: Date;
  depth?: number;
  /** Works out formula, rollup and relation columns (given by the calculator in compute.ts). */
  lookup?: (row: PageMeta, p: Property) => FVal;
  /** A column of a linked page, by name (given by the calculator in compute.ts). */
  rowProp?: (rowId: string, name: string) => FVal;
  /** Inside map / filter / …: the item being looked at, and its position (0, 1, 2…). */
  current?: FVal;
  index?: number;
}

/** The functions you can use, with a short description (shown in the formula editor). */
export const FUNCTIONS: [string, string][] = [
  ['prop("Column")', "the value of another column"],
  ["if(test, then, else)", "choose a value"],
  ["today()", "today's date"],
  ["now()", "today's date and time"],
  ['dateAdd(date, n, "days")', "move a date (minutes, hours, days, weeks, months, years)"],
  ['dateSubtract(date, n, "days")', "move a date back"],
  ['dateBetween(a, b, "days")', "how far a is after b"],
  ['formatDate(date, "MMM D")', "a date as text (YYYY MMMM MMM MM DD D dddd ddd h mm A)"],
  ["year(date) month(date) date(date) day(date) hour(date) minute(date)", "parts of a date (day: 0 = Sunday)"],
  ["empty(x)", "true when x has no value"],
  ["and(a, b) or(a, b) not(a)", "combine tests"],
  ["contains(text, part)", "true if the text includes the part"],
  ["length(x) lower(x) upper(x) concat(a, b, …) format(x)", "text helpers"],
  ["round(n, digits) floor(n) ceil(n) abs(n) min(a, b) max(a, b) toNumber(x)", "number helpers"],
  ["sum(list) average(list) median(list) variance(list) stdev(list)", "math on a list (variance and stdev treat it as a sample)"],
  ['prop("Tasks").map(current.prop("Hours"))', "a column of every linked page (current = each one)"],
  ['prop("Tasks").filter(current.prop("Done"))', "only the linked pages that pass a test"],
  ["find(list, test) some(list, test) every(list, test)", "the first item that passes, or whether any / all do"],
  ['first(list) last(list) at(list, n) join(list, ", ") unique(list) sort(list) reverse(list)', "list helpers"],
  ['x.f(a)', 'the same as f(x, a), e.g. prop("Tasks").length()'],
];

function evaluate(node: Node, ctx: Context): FVal {
  switch (node.k) {
    case "lit":
      return node.v;
    case "un": {
      const x = evaluate(node.x, ctx);
      return node.op === "-" ? -num(x, "-") : !truthy(x);
    }
    case "bin": {
      if (node.op === "&&") return truthy(evaluate(node.a, ctx)) && truthy(evaluate(node.b, ctx));
      if (node.op === "||") return truthy(evaluate(node.a, ctx)) || truthy(evaluate(node.b, ctx));
      const a = evaluate(node.a, ctx);
      const b = evaluate(node.b, ctx);
      switch (node.op) {
        case "+":
          if (typeof a === "string" || typeof b === "string" || isDate(a) || isDate(b)) return toText(a) + toText(b);
          return num(a, "+") + num(b, "+");
        case "-":
          return num(a, "-") - num(b, "-");
        case "*":
          return num(a, "*") * num(b, "*");
        case "/": {
          const d = num(b, "/");
          if (d === 0) throw new FormulaError("Can't divide by zero");
          return num(a, "/") / d;
        }
        case "%":
          return num(a, "%") % num(b, "%");
        case "==":
          return equal(a, b);
        case "!=":
          return !equal(a, b);
        case ">":
          return compare(a, b) > 0;
        case "<":
          return compare(a, b) < 0;
        case ">=":
          return compare(a, b) >= 0;
        case "<=":
          return compare(a, b) <= 0;
      }
      throw new FormulaError(`Unknown operator ${node.op}`);
    }
    case "call":
      return call(node, ctx);
    case "cur":
      if (ctx.current === undefined) throw new FormulaError('"current" only works inside map, filter, find, some or every');
      return ctx.current;
    case "idx":
      if (ctx.index === undefined) throw new FormulaError('"index" only works inside map, filter, find, some or every');
      return ctx.index;
  }
}

/** Every number in the values given (lists are opened up), skipping empty ones. */
function numbers(a: FVal[], fn: string): number[] {
  const flat = a.flatMap(function open(x): FVal[] {
    return Array.isArray(x) ? x.flatMap(open) : [x];
  });
  return flat.filter((x) => x !== null && x !== "").map((x) => num(x, fn));
}
const roundish = (n: number) => Math.round(n * 1e10) / 1e10;

/** Functions whose second part is worked out once for each item, with `current` set to it. */
const EACH = new Set(["map", "filter", "find", "some", "every"]);

function call(node: { name: string; args: Node[] }, ctx: Context): FVal {
  const name = node.name;
  // if() only works out the branch it needs.
  if (name === "if") {
    if (node.args.length < 2) throw new FormulaError("if needs a test and a value: if(test, then, else)");
    return truthy(evaluate(node.args[0], ctx))
      ? evaluate(node.args[1], ctx)
      : node.args[2]
        ? evaluate(node.args[2], ctx)
        : null;
  }
  if (EACH.has(name)) {
    if (node.args.length < 2) throw new FormulaError(`${name} needs a list and what to do with each item: ${name}(list, current…)`);
    const raw = evaluate(node.args[0], ctx);
    const list = Array.isArray(raw) ? raw : raw === null ? [] : [raw];
    const each = (item: FVal, i: number) => evaluate(node.args[1], { ...ctx, current: item, index: i });
    switch (name) {
      case "map":
        return list.map(each);
      case "filter":
        return list.filter((x, i) => truthy(each(x, i)));
      case "find":
        return list.find((x, i) => truthy(each(x, i))) ?? null;
      case "some":
        return list.some((x, i) => truthy(each(x, i)));
      case "every":
        return list.every((x, i) => truthy(each(x, i)));
    }
  }
  const a = node.args.map((x) => evaluate(x, ctx));
  const need = (n: number) => {
    if (a.length < n) throw new FormulaError(`${name} needs ${n} value${n === 1 ? "" : "s"}`);
  };
  const now = ctx.now ?? new Date();
  switch (name) {
    case "prop":
      need(1);
      // current.prop("Due") / prop("Tasks").prop("Hours"): a column of a linked page (or of each one).
      if (a.length >= 2 && (isRowRef(a[0]) || Array.isArray(a[0]) || a[0] === null)) {
        const field = String(a[1]);
        const read = (r: FVal): FVal => {
          if (!isRowRef(r)) throw new FormulaError(`.prop("${field}") needs a linked page, but got ${describe(r)}`);
          if (!ctx.rowProp) throw new FormulaError("Linked pages can't be read here");
          return ctx.rowProp(r.row, field);
        };
        if (a[0] === null) return null;
        return Array.isArray(a[0]) ? a[0].map(read) : read(a[0]);
      }
      return propValue(String(a[0]), ctx);
    case "today":
      return { date: toDay(now) };
    case "now":
      return fromJs(now, true);
    case "dateAdd":
      need(3);
      return a[0] === null ? null : addTo(date(a[0], name), num(a[1], name), unit(a[2]));
    case "dateSubtract":
      need(3);
      return a[0] === null ? null : addTo(date(a[0], name), -num(a[1], name), unit(a[2]));
    case "dateBetween":
      need(3);
      return a[0] === null || a[1] === null ? null : between(date(a[0], name), date(a[1], name), unit(a[2]));
    case "formatDate":
      need(2);
      return a[0] === null ? "" : formatDate(date(a[0], name), String(a[1]));
    case "year":
      return a[0] === null ? null : toJs(date(a[0], name)).getFullYear();
    case "month":
      return a[0] === null ? null : toJs(date(a[0], name)).getMonth() + 1;
    case "date":
      return a[0] === null ? null : toJs(date(a[0], name)).getDate();
    case "day":
      return a[0] === null ? null : toJs(date(a[0], name)).getDay();
    case "hour":
      return a[0] === null ? null : toJs(date(a[0], name)).getHours();
    case "minute":
      return a[0] === null ? null : toJs(date(a[0], name)).getMinutes();
    case "empty":
      need(1);
      return a[0] === null || a[0] === "" || (Array.isArray(a[0]) && a[0].length === 0);
    case "and":
      return a.every(truthy);
    case "or":
      return a.some(truthy);
    case "not":
      need(1);
      return !truthy(a[0]);
    case "contains":
      need(2);
      if (Array.isArray(a[0])) return a[0].some((x) => equal(x, a[1]));
      return toText(a[0]).toLowerCase().includes(toText(a[1]).toLowerCase());
    case "length":
      need(1);
      return Array.isArray(a[0]) ? a[0].length : toText(a[0]).length;
    case "lower":
      return toText(a[0]).toLowerCase();
    case "upper":
      return toText(a[0]).toUpperCase();
    case "concat":
      return a.map(toText).join("");
    case "format":
      return toText(a[0]);
    case "toNumber": {
      const n = Number(toText(a[0]).replace(/[$,%\s]/g, ""));
      return isNaN(n) ? null : n;
    }
    case "round": {
      const f = 10 ** num(a[1] ?? 0, name);
      return Math.round(num(a[0], name) * f) / f;
    }
    case "floor":
      return Math.floor(num(a[0], name));
    case "ceil":
      return Math.ceil(num(a[0], name));
    case "abs":
      return Math.abs(num(a[0], name));
    case "min": {
      const n = numbers(a, name);
      return n.length ? Math.min(...n) : null;
    }
    case "max": {
      const n = numbers(a, name);
      return n.length ? Math.max(...n) : null;
    }
    case "sum":
      return roundish(numbers(a, name).reduce((x, y) => x + y, 0));
    case "average": {
      const n = numbers(a, name);
      return n.length ? roundish(n.reduce((x, y) => x + y, 0) / n.length) : null;
    }
    case "median": {
      const n = numbers(a, name).sort((x, y) => x - y);
      if (!n.length) return null;
      const m = Math.floor(n.length / 2);
      return n.length % 2 ? n[m] : roundish((n[m - 1] + n[m]) / 2);
    }
    case "variance":
    case "stdev": {
      const n = numbers(a, name);
      if (n.length < 2) return n.length ? 0 : null;
      const mean = n.reduce((x, y) => x + y, 0) / n.length;
      const v = n.reduce((s, x) => s + (x - mean) ** 2, 0) / (n.length - 1);
      return roundish(name === "variance" ? v : Math.sqrt(v));
    }
    case "first":
      return Array.isArray(a[0]) ? (a[0][0] ?? null) : (a[0] ?? null);
    case "last":
      return Array.isArray(a[0]) ? (a[0][a[0].length - 1] ?? null) : (a[0] ?? null);
    case "at": {
      need(2);
      const list = Array.isArray(a[0]) ? a[0] : [a[0]];
      const i = num(a[1], name);
      return list[i < 0 ? list.length + i : i] ?? null;
    }
    case "join":
      return (Array.isArray(a[0]) ? a[0] : [a[0]]).map(toText).filter(Boolean).join(a.length > 1 ? toText(a[1]) : ", ");
    case "unique": {
      const list = Array.isArray(a[0]) ? a[0] : [a[0]];
      const out: FVal[] = [];
      for (const x of list) if (!out.some((y) => equal(x, y))) out.push(x);
      return out;
    }
    case "sort":
      return [...(Array.isArray(a[0]) ? a[0] : [a[0]])].sort(compare);
    case "reverse":
      return [...(Array.isArray(a[0]) ? a[0] : [a[0]])].reverse();
  }
  throw new FormulaError(`There's no function called "${name}"`);
}

/** A column's value for the row a formula is running on, by the column's name. */
export const columnValue = (name: string, ctx: Context) => propValue(name, ctx);

function propValue(name: string, ctx: Context): FVal {
  const { row, schema } = ctx;
  const p = schema.properties.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!p) {
    if (/^(name|title)$/i.test(name)) return row.title;
    throw new FormulaError(`There's no column called "${name}"`);
  }
  if (ctx.lookup && (p.type === "formula" || p.type === "rollup" || p.type === "relation")) return ctx.lookup(row, p);
  if (p.type === "formula") {
    const depth = (ctx.depth ?? 0) + 1;
    if (depth > 8) throw new FormulaError("Formulas refer to each other in a loop");
    return run(p.formula ?? "", { ...ctx, depth });
  }
  const v = row.props[p.id];
  return fromProperty(p, v ?? null);
}

function fromProperty(p: Property, v: PropertyValue): FVal {
  switch (p.type) {
    case "date":
      return typeof v === "string" && v ? { date: v } : null;
    case "checkbox":
      return v === true;
    case "number":
      return typeof v === "number" ? v : null;
    case "select":
    case "status":
      return p.options?.find((o) => o.id === v)?.name ?? "";
    case "multi_select":
      return Array.isArray(v) ? v.map((id) => p.options?.find((o) => o.id === id)?.name ?? "").filter(Boolean) : [];
    case "timer":
      return typeof v === "number" ? Math.round(v / 60) : 0; // minutes tracked
    case "relation":
    case "rollup":
      return Array.isArray(v) ? v.length : typeof v === "string" || typeof v === "number" ? v : null;
    default:
      return typeof v === "string" ? v : "";
  }
}

const parsed = new Map<string, Node | FormulaError>();

/** Runs a formula for one row. Throws FormulaError with a readable message on mistakes. */
export function run(formula: string, ctx: Context): FVal {
  if (!parsed.has(formula)) {
    try {
      parsed.set(formula, parse(formula));
    } catch (e) {
      parsed.set(formula, e instanceof FormulaError ? e : new FormulaError(String(e)));
    }
  }
  const tree = parsed.get(formula)!;
  if (tree instanceof FormulaError) throw tree;
  return evaluate(tree, ctx);
}

/** A formula result as a normal column value (dates become "YYYY-MM-DD…", lists become text). */
export function toPropertyValue(v: FVal): PropertyValue {
  if (v === null) return null;
  if (isDate(v)) return v.date;
  if (Array.isArray(v) || isRowRef(v)) return toText(v);
  return v;
}

function kindOf(v: FVal): Property["resultType"] | null {
  if (v === null) return null;
  if (isDate(v)) return "date";
  if (isRowRef(v)) return "text";
  if (typeof v === "number") return "number";
  if (typeof v === "boolean") return "checkbox";
  return "text";
}

/**
 * Works out every formula column for these rows (kept for callers that only have one database's
 * rows). Anything that needs relations or rollups uses the Computer in compute.ts directly.
 */
export function applyFormulas(
  rows: PageMeta[],
  schema: DatabaseSchema,
  now = new Date(),
): { rows: PageMeta[]; schema: DatabaseSchema; errors: Map<string, string> } {
  const formulas = schema.properties.filter((p) => p.type === "formula");
  const errors = new Map<string, string>();
  if (!formulas.length) return { rows, schema, errors };
  const kinds = new Map<string, Property["resultType"]>();
  const out = rows.map((row) => {
    const props = { ...row.props };
    for (const f of formulas) {
      try {
        const v = run(f.formula ?? "", { row, schema, now });
        props[f.id] = toPropertyValue(v);
        if (!kinds.has(f.id)) {
          const k = kindOf(v);
          if (k) kinds.set(f.id, k);
        }
      } catch (e) {
        props[f.id] = null;
        if (!errors.has(f.id)) errors.set(f.id, e instanceof Error ? e.message : String(e));
      }
    }
    return { ...row, props };
  });
  return {
    rows: out,
    schema: {
      ...schema,
      properties: schema.properties.map((p) =>
        p.type === "formula" ? { ...p, resultType: kinds.get(p.id) ?? guessKind(p.formula ?? "") } : p,
      ),
    },
    errors,
  };
}

/** Before any row has a value, guess from the formula itself (for calendars and filters). */
function guessKind(f: string): Property["resultType"] {
  if (/^\s*(dateAdd|dateSubtract|today|now)\s*\(/.test(f)) return "date";
  if (/^\s*(dateBetween|length|round|floor|ceil|abs|min|max|toNumber|year|month|date|day|hour|minute|sum|average|median|variance|stdev)\s*\(/.test(f)) return "number";
  if (/\.(sum|average|median|variance|stdev|length)\(\)\s*$/.test(f)) return "number";
  return "text";
}

/** The kind of value a column holds; formulas and rollups count as the kind they produce. */
export function effectiveType(p: Property): Exclude<Property["type"], "formula" | "rollup"> {
  if (p.type === "formula") return p.resultType ?? "text";
  if (p.type === "rollup") return rollupKind(p.rollup?.fn ?? "count");
  return p.type;
}

export function rollupKind(fn: string): "number" | "date" | "text" {
  if (fn === "earliest" || fn === "latest") return "date";
  if (fn === "show") return "text";
  return "number";
}
