// Reads .ics calendar files (Google's "secret address", iCloud, Outlook…) into events.
// Handles all-day and timed events, time zones, and repeating events (daily / weekly / monthly /
// yearly, with "every 2 weeks on Mon and Wed", "the last Friday of the month", skipped dates and
// one-off changes to a single repeat).

export interface IcsEvent {
  uid: string;
  title: string;
  allDay: boolean;
  /** all-day: "YYYY-MM-DD"; timed: milliseconds since 1970 */
  start: string | number;
  end: string | number; // all-day: the day after the last day
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface Wall {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
}

interface DateVal {
  allDay: boolean;
  wall: Wall;
  tz: string | null; // null = UTC when utc, or "floating" (this computer's time)
  utc: boolean;
}

// ---------- reading lines ----------

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=a;PARAM2="b:c":VALUE — the first ":" outside quotes ends the name part.
  let i = 0;
  let quoted = false;
  for (; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) break;
  }
  if (i >= line.length) return null;
  const [name, ...params] = line.slice(0, i).split(";");
  const p: Record<string, string> = {};
  for (const kv of params) {
    const eq = kv.indexOf("=");
    if (eq > 0) p[kv.slice(0, eq).toUpperCase()] = kv.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params: p, value: line.slice(i + 1) };
}

const unescape = (s: string) => s.replace(/\\([nN])/g, "\n").replace(/\\([,;\\])/g, "$1");

// ---------- dates & time zones ----------

function parseDate(prop: Prop): DateVal | null {
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const allDay = prop.params.VALUE === "DATE" || m[4] === undefined;
  return {
    allDay,
    wall: { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) },
    tz: m[7] ? null : (prop.params.TZID ?? null),
    utc: Boolean(m[7]),
  };
}

const dtfCache = new Map<string, Intl.DateTimeFormat | null>();
function formatter(tz: string): Intl.DateTimeFormat | null {
  if (!dtfCache.has(tz)) {
    try {
      dtfCache.set(
        tz,
        new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hourCycle: "h23",
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
          second: "numeric",
        }),
      );
    } catch {
      dtfCache.set(tz, null); // e.g. Outlook's "Pacific Standard Time": fall back to local time
    }
  }
  return dtfCache.get(tz)!;
}

/** How far ahead of UTC a time zone is at a moment, in ms. */
function zoneOffset(ms: number, f: Intl.DateTimeFormat): number {
  const parts = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** A wall-clock time in a zone → the moment it happens. */
export function wallToMs(w: Wall, tz: string | null, utc: boolean): number {
  const naive = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  if (utc) return naive;
  const f = tz ? formatter(tz) : null;
  if (!f) return new Date(w.y, w.m - 1, w.d, w.h, w.mi, w.s).getTime(); // this computer's zone
  // Guess, then correct once (handles clocks changing between the guess and the answer).
  let ms = naive - zoneOffset(naive, f);
  ms = naive - zoneOffset(ms, f);
  return ms;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayString = (w: { y: number; m: number; d: number }) => `${w.y}-${pad(w.m)}-${pad(w.d)}`;

// Day arithmetic on calendar dates (no time zones involved).
const dayNum = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
function fromDayNum(n: number) {
  const dt = new Date(n * 86_400_000);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
const weekday = (n: number) => (n + 4) % 7; // day 0 (1970-01-01) was a Thursday; 0 = Sunday
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

// ---------- repeating events ----------

interface Rule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count?: number;
  until?: number; // ms
  byDay: { n: number; wd: number }[]; // n = 0 means "every"
  byMonthDay: number[];
  byMonth: number[];
}

function parseRule(value: string, startAllDay: boolean, tz: string | null): Rule | null {
  const kv = Object.fromEntries(value.split(";").map((p) => p.split("=") as [string, string]));
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(kv.FREQ)) return null;
  let until: number | undefined;
  if (kv.UNTIL) {
    const d = parseDate({ name: "UNTIL", params: {}, value: kv.UNTIL });
    if (d) {
      // An UNTIL date includes that whole day. All-day repeats are compared as calendar days.
      if (startAllDay) until = Date.UTC(d.wall.y, d.wall.m - 1, d.wall.d, 23, 59, 59);
      else if (d.allDay) until = wallToMs({ ...d.wall, h: 23, mi: 59, s: 59 }, tz, false);
      else until = wallToMs(d.wall, d.tz, d.utc);
    }
  }
  return {
    freq: kv.FREQ as Rule["freq"],
    interval: Math.max(1, Number(kv.INTERVAL ?? 1)),
    count: kv.COUNT ? Number(kv.COUNT) : undefined,
    until,
    byDay: (kv.BYDAY ? kv.BYDAY.split(",") : []).flatMap((s) => {
      const m = s.match(/^([+-]?\d+)?([A-Z]{2})$/);
      const wd = m ? WEEKDAYS.indexOf(m[2]) : -1;
      return m && wd >= 0 ? [{ n: Number(m[1] ?? 0), wd }] : [];
    }),
    byMonthDay: kv.BYMONTHDAY ? kv.BYMONTHDAY.split(",").map(Number) : [],
    byMonth: kv.BYMONTH ? kv.BYMONTH.split(",").map(Number) : [],
  };
}

/** The days in month y/m matching BYDAY (e.g. "2TU", "-1FR", "MO") or BYMONTHDAY. */
function daysInMonthFor(y: number, m: number, rule: Rule, startDay: number): number[] {
  const len = daysInMonth(y, m);
  const out: number[] = [];
  if (rule.byDay.length) {
    for (const { n, wd } of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= len; d++) if (weekday(dayNum(y, m, d)) === wd) matches.push(d);
      if (n === 0) out.push(...matches);
      else {
        const pick = n > 0 ? matches[n - 1] : matches[matches.length + n];
        if (pick) out.push(pick);
      }
    }
  } else if (rule.byMonthDay.length) {
    for (const md of rule.byMonthDay) {
      const d = md > 0 ? md : len + md + 1;
      if (d >= 1 && d <= len) out.push(d);
    }
  } else if (startDay <= len) out.push(startDay);
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Calendar dates of each repeat, from the first one, until `stopDay` (inclusive). */
function* repeatDays(start: Wall, rule: Rule, stopDay: number): Generator<number> {
  const first = dayNum(start.y, start.m, start.d);
  const MAX_STEPS = 5000;
  if (rule.freq === "DAILY") {
    for (let i = 0; i < MAX_STEPS; i++) {
      const d = first + i * rule.interval;
      if (d > stopDay) return;
      if (rule.byMonth.length && !rule.byMonth.includes(fromDayNum(d).m)) continue;
      yield d;
    }
  } else if (rule.freq === "WEEKLY") {
    const days = rule.byDay.length ? rule.byDay.map((b) => b.wd) : [weekday(first)];
    // Weeks start on Monday (the iCalendar default).
    const monday = first - ((weekday(first) + 6) % 7);
    const order = [...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    for (let w = 0; w < MAX_STEPS; w++) {
      const base = monday + w * 7 * rule.interval;
      if (base > stopDay) return;
      for (const wd of order) {
        const d = base + ((wd + 6) % 7);
        if (d >= first && d <= stopDay) yield d;
      }
    }
  } else {
    const monthsStep = rule.freq === "MONTHLY" ? rule.interval : 12 * rule.interval;
    for (let k = 0; k < MAX_STEPS; k++) {
      const total = start.m - 1 + k * monthsStep;
      const y = start.y + Math.floor(total / 12);
      const months =
        rule.freq === "YEARLY" && rule.byMonth.length ? rule.byMonth : [(total % 12) + 1];
      if (dayNum(y, months[0], 1) > stopDay) return;
      for (const m of months) {
        for (const d of daysInMonthFor(y, m, rule, start.d)) {
          const n = dayNum(y, m, d);
          if (n >= first && n <= stopDay) yield n;
        }
      }
    }
  }
}

// ---------- events ----------

interface RawEvent {
  uid: string;
  title: string;
  start: DateVal;
  end: DateVal | null;
  durationMs: number | null;
  rule: Rule | null;
  exdates: Set<string>;
  recurrenceId: DateVal | null;
  cancelled: boolean;
}

function parseDuration(v: string): number | null {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

/** A key that identifies one occurrence, the same way EXDATE / RECURRENCE-ID refer to it. */
function occurrenceKey(d: DateVal): string {
  return d.allDay ? dayString(d.wall) : String(wallToMs(d.wall, d.tz, d.utc));
}

function readEvents(text: string): RawEvent[] {
  const events: RawEvent[] = [];
  let cur: Partial<RawEvent> & { props?: Prop[] } | null = null;
  let depth = 0; // skip VALARM and other nested blocks inside an event
  for (const line of unfold(text)) {
    if (line === "BEGIN:VEVENT") {
      cur = { exdates: new Set(), props: [] };
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (line.startsWith("END:") && depth > 0) {
      depth--;
      continue;
    }
    if (line === "END:VEVENT") {
      const props = cur.props!;
      const get = (n: string) => props.find((p) => p.name === n);
      const start = get("DTSTART") && parseDate(get("DTSTART")!);
      if (start) {
        const exdates = new Set<string>();
        for (const p of props.filter((p) => p.name === "EXDATE")) {
          for (const v of p.value.split(",")) {
            const d = parseDate({ ...p, value: v });
            if (d) exdates.add(occurrenceKey(d));
          }
        }
        const dur = get("DURATION");
        events.push({
          uid: get("UID")?.value ?? crypto.randomUUID(),
          title: unescape(get("SUMMARY")?.value ?? "(No title)"),
          start,
          end: get("DTEND") ? parseDate(get("DTEND")!) : null,
          durationMs: dur ? parseDuration(dur.value) : null,
          rule: get("RRULE") ? parseRule(get("RRULE")!.value, start.allDay, start.tz) : null,
          exdates,
          recurrenceId: get("RECURRENCE-ID") ? parseDate(get("RECURRENCE-ID")!) : null,
          cancelled: get("STATUS")?.value === "CANCELLED",
        });
      }
      cur = null;
      continue;
    }
    if (depth === 0) {
      const p = parseLine(line);
      if (p) cur.props!.push(p);
    }
  }
  return events;
}

/** Every event (and every repeat) that overlaps [fromMs, toMs). */
export function eventsBetween(text: string, fromMs: number, toMs: number): IcsEvent[] {
  const raw = readEvents(text);
  // One-off changes to a single repeat ("moved this week's meeting to Thursday").
  const overrides = new Map<string, Set<string>>();
  for (const e of raw) {
    if (!e.recurrenceId) continue;
    if (!overrides.has(e.uid)) overrides.set(e.uid, new Set());
    overrides.get(e.uid)!.add(occurrenceKey(e.recurrenceId));
  }

  const out: IcsEvent[] = [];
  const add = (e: RawEvent, startWall: Wall) => {
    if (e.start.allDay) {
      const s = dayNum(startWall.y, startWall.m, startWall.d);
      const lengthDays = e.end?.allDay
        ? dayNum(e.end.wall.y, e.end.wall.m, e.end.wall.d) - dayNum(e.start.wall.y, e.start.wall.m, e.start.wall.d)
        : e.durationMs
          ? Math.max(1, Math.round(e.durationMs / 86_400_000))
          : 1;
      // Compare all-day events by local calendar day.
      const fromDay = Math.floor((fromMs - new Date(fromMs).getTimezoneOffset() * 60000) / 86_400_000);
      const toDay = Math.ceil((toMs - new Date(toMs).getTimezoneOffset() * 60000) / 86_400_000);
      if (s + Math.max(1, lengthDays) <= fromDay || s >= toDay) return;
      out.push({
        uid: e.uid,
        title: e.title,
        allDay: true,
        start: dayString(startWall),
        end: dayString(fromDayNum(s + Math.max(1, lengthDays))),
      });
    } else {
      const startMs = wallToMs(startWall, e.start.tz, e.start.utc);
      const firstStart = wallToMs(e.start.wall, e.start.tz, e.start.utc);
      const length = e.end ? wallToMs(e.end.wall, e.end.tz, e.end.utc) - firstStart : (e.durationMs ?? 0);
      const endMs = startMs + Math.max(0, length);
      if (endMs < fromMs || startMs >= toMs || (endMs === fromMs && length > 0)) return;
      out.push({ uid: e.uid, title: e.title, allDay: false, start: startMs, end: endMs });
    }
  };

  // Stop expanding a few days past the range (events can start before and run into it).
  const stopDay = Math.floor(toMs / 86_400_000) + 2;
  for (const e of raw) {
    if (e.cancelled) continue;
    if (e.recurrenceId || !e.rule) {
      add(e, e.start.wall);
      continue;
    }
    const skip = overrides.get(e.uid);
    let n = 0;
    for (const day of repeatDays(e.start.wall, e.rule, stopDay)) {
      const wall = { ...fromDayNum(day), h: e.start.wall.h, mi: e.start.wall.mi, s: e.start.wall.s };
      const occ: DateVal = { ...e.start, wall };
      const key = occurrenceKey(occ);
      const ms = e.start.allDay ? Date.UTC(wall.y, wall.m - 1, wall.d) : Number(key);
      if (e.rule.until !== undefined && ms > e.rule.until) break;
      n++;
      if (e.rule.count !== undefined && n > e.rule.count) break;
      if (e.exdates.has(key) || skip?.has(key)) continue;
      add(e, wall);
    }
  }
  return out;
}
