// Finding things on a calendar that happen at the same time.

export interface Slot {
  id: string;
  title: string;
  start: number; // ms
  end: number; // ms
}

/** For each slot that overlaps another, the titles of what it overlaps. Touching ends don't count. */
export function overlaps(slots: Slot[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const sorted = [...slots].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j++) {
      const a = sorted[i];
      const b = sorted[j];
      out.set(a.id, [...(out.get(a.id) ?? []), b.title]);
      out.set(b.id, [...(out.get(b.id) ?? []), a.title]);
    }
  }
  return out;
}

/** A task's time slot: from its date-with-time to its end (or one hour if it has none). */
export function slotFor(id: string, title: string, start: string, end?: string | null): Slot | null {
  if (start.length <= 10) return null; // all-day: no clock time to clash with
  const s = new Date(start).getTime();
  const e = end && end.length > 10 ? new Date(end).getTime() : s + 60 * 60_000;
  return { id, title, start: s, end: Math.max(e, s + 1) };
}
