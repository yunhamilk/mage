// The week view of a calendar: an hour-by-hour grid like Google Calendar, with an all-day row on
// top. Drag an item to another day or time (snaps to 15 minutes); click an empty slot to add one.
import { useEffect, useRef, useState } from "react";
import type { DatabaseSchema, PageMeta, Property, View } from "../lib/types.ts";
import { addDays, dayOf, parseDay, timeOf, today } from "../lib/dates.ts";
import { isDone, ruleColor } from "../lib/query.ts";
import { solid, tint } from "../lib/palette.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { eventTime, type CalendarEvent } from "../components/useCalendar.ts";

const HOUR = 48; // pixels per hour
const pad = (n: number) => String(n).padStart(2, "0");
const minutesOf = (v: string) => {
  const t = timeOf(v);
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

interface Slot {
  key: string;
  day: string;
  start: number; // minutes since midnight
  end: number;
  title: string;
  row?: PageMeta;
  event?: CalendarEvent;
  lane: number;
  lanes: number;
}

/** Side by side when things overlap: each item gets a lane within its day. */
function layout(items: Omit<Slot, "lane" | "lanes">[]): Slot[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Slot[] = [];
  let group: Slot[] = [];
  let groupEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...group.map((s) => s.lane + 1));
    group.forEach((s) => (s.lanes = lanes));
    out.push(...group);
    group = [];
  };
  for (const it of sorted) {
    if (it.start >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.end > it.start).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    group.push({ ...it, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, it.end);
  }
  if (group.length) flush();
  return out;
}

export function WeekGrid({
  days,
  rows,
  events,
  dateProp,
  endProp,
  schema,
  view,
  onCreate,
  onMove,
}: {
  days: string[];
  rows: PageMeta[];
  events: CalendarEvent[];
  dateProp: Property;
  endProp?: Property;
  schema: DatabaseSchema;
  view: View;
  onCreate: (day: string, time: string | null) => void;
  onMove: (row: PageMeta, day: string, time: string | null) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; day: string; start: number } | null>(null);
  const t = today();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR;
  }, []);

  const allDay: Record<string, { key: string; title: string; row?: PageMeta; event?: CalendarEvent }[]> = {};
  const timed: Omit<Slot, "lane" | "lanes">[] = [];
  for (const r of rows) {
    const v = r.props[dateProp.id];
    if (typeof v !== "string" || !v) continue;
    const day = dayOf(v);
    const endV = endProp ? r.props[endProp.id] : null;
    if (!timeOf(v)) {
      const last = typeof endV === "string" && endV ? dayOf(endV) : day;
      for (let d = day; d <= last; d = addDays(d, 1)) if (days.includes(d)) (allDay[d] ??= []).push({ key: `${r.id}-${d}`, title: r.title, row: r });
      continue;
    }
    if (!days.includes(day)) continue;
    const start = minutesOf(v);
    const end = typeof endV === "string" && endV && dayOf(endV) === day && timeOf(endV) ? Math.max(minutesOf(endV), start + 15) : start + 60;
    timed.push({ key: r.id, day, start, end: Math.min(end, 24 * 60), title: r.title || "Untitled", row: r });
  }
  for (const e of events) {
    if (e.allDay) {
      for (let d = e.start; d < (e.end || addDays(e.start, 1)); d = addDays(d, 1)) if (days.includes(d)) (allDay[d] ??= []).push({ key: `${e.id}-${d}`, title: e.title, event: e });
      continue;
    }
    const s = new Date(e.start);
    const en = new Date(e.end || e.start);
    const day = `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`;
    if (!days.includes(day)) continue;
    const start = s.getHours() * 60 + s.getMinutes();
    const end = dayOf(en.toISOString()) === dayOf(s.toISOString()) || en.getDate() === s.getDate() ? en.getHours() * 60 + en.getMinutes() : 24 * 60;
    timed.push({ key: e.id, day, start, end: Math.max(end, start + 15), title: e.title, event: e });
  }
  const byDay = new Map<string, Slot[]>();
  for (const d of days) byDay.set(d, layout(timed.filter((x) => x.day === d)));

  /** Day and time (snapped to 15 minutes) under the pointer. */
  const pointAt = (clientX: number, clientY: number) => {
    const g = grid.current!.getBoundingClientRect();
    const col = Math.max(0, Math.min(days.length - 1, Math.floor(((clientX - g.left) / g.width) * days.length)));
    const min = Math.max(0, Math.min(24 * 60 - 15, Math.round(((clientY - g.top) / HOUR) * 4) * 15));
    return { day: days[col], min };
  };

  const startDrag = (e: React.PointerEvent, s: Slot) => {
    if (!s.row || dateProp.type !== "date") return;
    e.preventDefault();
    e.stopPropagation();
    const offset = pointAt(e.clientX, e.clientY).min - s.start;
    let moved = false;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) moved = true;
      const p = pointAt(ev.clientX, ev.clientY);
      setDrag({ id: s.row!.id, day: p.day, start: Math.max(0, p.min - offset) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (!moved) return navigate(pageHref(s.row!.id));
      const p = pointAt(ev.clientX, ev.clientY);
      onMove(s.row!, p.day, hhmm(Math.max(0, p.min - offset)));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const colorOf = (row?: PageMeta) => (row ? ruleColor(row, view.colorRules, schema) : null);

  return (
    <div className="week" style={{ ["--cols" as string]: days.length }}>
      <div className="week-head">
        <div className="week-gutter" />
        {days.map((d) => (
          <div key={d} className={`week-day-head ${d === t ? "today" : ""}`}>
            <span>{parseDay(d).toLocaleDateString(undefined, { weekday: "short" })}</span>
            <b>{parseDay(d).getDate()}</b>
          </div>
        ))}
      </div>
      <div className="week-allday">
        <div className="week-gutter small muted">all day</div>
        {days.map((d) => (
          <div key={d} className="week-allday-cell" onDoubleClick={() => onCreate(d, null)}>
            {(allDay[d] ?? []).map((it) =>
              it.row ? (
                <div
                  key={it.key}
                  className={`cal-item ${isDone(it.row, schema) ? "done" : ""}`}
                  style={colorOf(it.row) ? { background: tint(colorOf(it.row)!) } : undefined}
                  draggable={dateProp.type === "date"}
                  onDragStart={(e) => e.dataTransfer.setData("text/row-id", it.row!.id)}
                  onClick={() => navigate(pageHref(it.row!.id))}
                >
                  <span className="cal-label">{it.title || "Untitled"}</span>
                </div>
              ) : (
                <a key={it.key} className="cal-event" href={it.event!.link} target="_blank" rel="noreferrer">
                  <span className="cal-dot" style={{ background: it.event!.color }} />
                  <span className="cal-label">{it.title}</span>
                </a>
              ),
            )}
          </div>
        ))}
      </div>
      <div className="week-scroll" ref={scroller}>
        <div className="week-body">
          <div className="week-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="week-hour" style={{ height: HOUR }}>
                {h ? new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" }) : ""}
              </div>
            ))}
          </div>
          <div className="week-grid" ref={grid} style={{ height: 24 * HOUR }}>
            {days.map((d, col) => (
              <div
                key={d}
                className={`week-col ${d === t ? "today" : ""}`}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return;
                  const p = pointAt(e.clientX, e.clientY);
                  onCreate(d, hhmm(Math.floor(p.min / 30) * 30));
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  // An all-day item dropped onto a time gets that time.
                  const id = e.dataTransfer.getData("text/row-id");
                  const row = rows.find((r) => r.id === id);
                  if (row) onMove(row, d, hhmm(pointAt(e.clientX, e.clientY).min));
                }}
              >
                {(byDay.get(d) ?? []).map((s) => {
                  const moving = drag && s.row && drag.id === s.row.id;
                  if (moving && drag.day !== d) return null;
                  const start = moving ? drag.start : s.start;
                  const color = colorOf(s.row);
                  return (
                    <div
                      key={s.key}
                      className={`week-item ${s.event ? "event" : ""} ${s.row && isDone(s.row, schema) ? "done" : ""}`}
                      style={{
                        top: (start / 60) * HOUR,
                        height: Math.max(20, ((s.end - s.start) / 60) * HOUR - 2),
                        left: `calc(${(s.lane / s.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / s.lanes}% - 4px)`,
                        ...(s.event ? { borderLeftColor: s.event.color } : color ? { background: tint(color), borderLeftColor: solid(color) } : {}),
                      }}
                      onPointerDown={(e) => startDrag(e, s)}
                      onClick={() => s.event?.link && window.open(s.event.link, "_blank")}
                      title={s.title}
                    >
                      <span className="week-item-time">{s.event ? eventTime(s.event) : new Date(2000, 0, 1, Math.floor(start / 60), start % 60).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span>
                      <span className="week-item-title">{s.title}</span>
                    </div>
                  );
                })}
                {drag && drag.day === d && !byDay.get(d)?.some((s) => s.row?.id === drag.id) && (
                  <div className="week-item ghost" style={{ top: (drag.start / 60) * HOUR, height: HOUR - 2, left: 2, right: 2 }} />
                )}
                {d === t && <div className="week-now" style={{ top: (nowMin / 60) * HOUR }} data-col={col} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
