// Date helpers. Dates are stored as "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" in local time.

export function toDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function today(): string {
  return toDay(new Date());
}

/** "2026-12-01T14:30" → "2026-12-01" */
export function dayOf(value: string): string {
  return value.slice(0, 10);
}

export function timeOf(value: string): string | null {
  return value.length > 10 ? value.slice(11, 16) : null;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
}

/** Every day shown on a month calendar: whole weeks covering the month (weeks start on `weekStart`). */
export function monthGrid(year: number, month: number, weekStart: 0 | 1 = 0): string[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - ((first.getDay() - weekStart + 7) % 7));
  const last = new Date(year, month + 1, 0);
  const end = new Date(year, month + 1, 0 + ((weekStart + 6 - last.getDay() + 7) % 7));
  const days: string[] = [];
  for (let d = start; d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    days.push(toDay(d));
  }
  return days;
}

/** The 7 days of the week containing `day` (weeks start on `weekStart`). */
export function weekOf(day: string, weekStart: 0 | 1 = 0): string[] {
  const d = parseDay(day);
  const start = addDays(day, -((d.getDay() - weekStart + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((ms(dayOf(b)) - ms(dayOf(a))) / 86_400_000);
}

export function formatDate(value: string): string {
  const d = parseDay(dayOf(value));
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const text = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const t = timeOf(value);
  return t ? `${text} ${formatTime(t)}` : text;
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Today", "Tomorrow", "Yesterday", or a short date. */
export function relativeDay(value: string, now = today()): string {
  const day = dayOf(value);
  if (day === now) return "Today";
  if (day === addDays(now, 1)) return "Tomorrow";
  if (day === addDays(now, -1)) return "Yesterday";
  return formatDate(day);
}
