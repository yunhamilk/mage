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

/** Every day shown on a month calendar: whole weeks (Sun–Sat) covering the month. */
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const last = new Date(year, month + 1, 0);
  const end = new Date(year, month + 1, 0 + (6 - last.getDay()));
  const days: string[] = [];
  for (let d = start; d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    days.push(toDay(d));
  }
  return days;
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
