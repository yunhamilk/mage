import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Repeat } from "lucide-react";
import { REPEAT_LABELS, nextDate, repeatKey, type Repeat as RepeatKind } from "../lib/recurrence.ts";
import type { PageMeta, View } from "../lib/types.ts";
import { isDone } from "../lib/query.ts";
import { newProperty, updateView } from "../lib/schemaOps.ts";
import { addDays, dayOf, monthGrid, parseDay, timeOf, formatTime, today, weekOf } from "../lib/dates.ts";
import { useStore } from "../store.ts";
import { WeekGrid } from "./WeekGrid.tsx";
import { ruleColor } from "../lib/query.ts";
import { tint } from "../lib/palette.ts";
import { effectiveType } from "../lib/formula.ts";
import { overlaps, slotFor, type Slot } from "../lib/conflicts.ts";
import { navigate, pageHref } from "../lib/router.ts";
import type { DatabaseApi } from "../components/useDatabase.ts";
import { eventDays, eventTime, useCalendarEvents } from "../components/useCalendar.ts";
import { prefillFromFilters } from "./TableView.tsx";


export function CalendarView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const { schema, setSchema, setValue, addRow } = dbApi;
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const mode = view.calendarMode ?? "month";
  const weekStart = view.weekStart ?? 0;
  const [anchor, setAnchor] = useState(today()); // any day in the week being shown
  const [dragOver, setDragOver] = useState<string | null>(null);
  const dateProp =
    schema.properties.find((p) => p.id === view.dateProperty) ??
    schema.properties.find((p) => effectiveType(p) === "date") ??
    null;

  // The end date: chosen in the view, or a matching "<name> end" (made by the Notion import).
  const endProp = dateProp
    ? schema.properties.find((p) => p.id === view.endProperty && p.id !== dateProp.id) ??
      schema.properties.find((p) => p.type === "date" && p.name === `${dateProp.name} end`)
    : undefined;
  const allDays = useMemo(
    () => (mode === "week" ? weekOf(anchor, weekStart) : monthGrid(ym.y, ym.m, weekStart)),
    [ym, mode, anchor, weekStart],
  );
  // Hiding weekends drops Saturday and Sunday columns.
  const days = useMemo(
    () => (view.hideWeekends ? allDays.filter((d) => ![0, 6].includes(parseDay(d).getDay())) : allDays),
    [allDays, view.hideWeekends],
  );
  const { events, error } = useCalendarEvents(days[0], days[days.length - 1], view.showGoogleEvents !== false);

  const byDay = useMemo(() => {
    const m = new Map<string, PageMeta[]>();
    if (!dateProp) return m;
    for (const r of rows) {
      const v = r.props[dateProp.id];
      if (typeof v !== "string" || !v) continue;
      const start = dayOf(v);
      const endV = endProp ? r.props[endProp.id] : null;
      const end = typeof endV === "string" && endV ? dayOf(endV) : start;
      for (let d = start, n = 0; d <= end && n < 62; d = addDays(d, 1), n++) {
        m.set(d, [...(m.get(d) ?? []), r]);
      }
    }
    for (const list of m.values())
      list.sort((a, b) =>
        String(a.props[dateProp.id]).localeCompare(String(b.props[dateProp.id])),
      );
    return m;
  }, [rows, dateProp, endProp]);

  // Repeating items also show on their later dates (faded), e.g. a yearly birthday every year.
  const repeatsByDay = useMemo(() => {
    const m = new Map<string, PageMeta[]>();
    if (!dateProp) return m;
    const last = days[days.length - 1];
    for (const r of rows) {
      const v = r.props[dateProp.id];
      const every = r.props[repeatKey(dateProp.id)];
      if (typeof v !== "string" || !v || typeof every !== "string" || !(every in REPEAT_LABELS)) continue;
      let next = nextDate(v, every as RepeatKind);
      for (let i = 0; i < 400 && dayOf(next) <= last; i++, next = nextDate(next, every as RepeatKind)) {
        if (dayOf(next) >= days[0]) m.set(dayOf(next), [...(m.get(dayOf(next)) ?? []), { ...r, props: { ...r.props, [dateProp.id]: next } }]);
      }
    }
    return m;
  }, [rows, dateProp, days]);

  const eventsByDay = useMemo(() => {
    const m = new Map<string, typeof events>();
    for (const e of events) for (const d of eventDays(e)) m.set(d, [...(m.get(d) ?? []), e]);
    return m;
  }, [events]);

  if (!dateProp) {
    return (
      <div className="empty-state">
        <p>A calendar places pages on the days in a Date property.</p>
        <button
          className="btn"
          hidden={dbApi.combined || dbApi.locked}
          onClick={() => {
            const prop = newProperty(schema, "date");
            setSchema(
              updateView({ ...schema, properties: [...schema.properties, prop] }, view.id, {
                dateProperty: prop.id,
              }),
            );
          }}
        >
          Add a Date property
        </button>
      </div>
    );
  }

  const title =
    mode === "week"
      ? `${parseDay(allDays[0]).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${parseDay(allDays[6]).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : new Date(ym.y, ym.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const shift = (n: number) =>
    mode === "week"
      ? setAnchor((a) => addDays(a, 7 * n))
      : setYm(({ y, m }) => {
          const d = new Date(y, m + n, 1);
          return { y: d.getFullYear(), m: d.getMonth() };
        });
  const t = today();
  const weekdays = days.slice(0, view.hideWeekends ? 5 : 7).map((d) => parseDay(d).toLocaleDateString(undefined, { weekday: "short" }));
  const moveTo = (row: PageMeta, day: string, time: string | null) => {
    const old = row.props[dateProp.id];
    const cur = useStore.getState().pages[row.id];
    if (!cur) return;
    const props = { ...cur.props, [dateProp.id]: time ? `${day}T${time}` : day };
    // Keep the same length when there's an end date.
    if (endProp?.type === "date" && typeof old === "string" && typeof cur.props[endProp.id] === "string" && cur.props[endProp.id]) {
      const oldEnd = cur.props[endProp.id] as string;
      const shiftDays = Math.round((parseDay(day).getTime() - parseDay(dayOf(old)).getTime()) / 86_400_000);
      const newEndDay = addDays(dayOf(oldEnd), shiftDays);
      let endTime = timeOf(oldEnd);
      if (time && timeOf(old) && endTime) {
        const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
        const m = Math.min(24 * 60 - 1, toMin(endTime) + (toMin(time) - toMin(timeOf(old)!)));
        endTime = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      }
      props[endProp.id] = endTime ? `${newEndDay}T${endTime}` : newEndDay;
    }
    useStore.getState().update(row.id, { props });
  };

  return (
    <div className="calendar">
      <div className="cal-head">
        <h3>{title}</h3>
        {error && <span className="cal-error">{error}</span>}
        <span className="spacer" />
        <div className="segmented small">
          {(["month", "week"] as const).map((m) => (
            <button key={m} className={mode === m ? "active" : ""} onClick={() => setSchema(updateView(schema, view.id, { calendarMode: m }))}>
              {m === "month" ? "Month" : "Week"}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month">
          <ChevronLeft size={16} />
        </button>
        <button
          className="btn ghost sm"
          onClick={() => {
            setYm({ y: now.getFullYear(), m: now.getMonth() });
            setAnchor(today());
          }}
        >
          Today
        </button>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month">
          <ChevronRight size={16} />
        </button>
      </div>
      {mode === "week" ? (
        <WeekGrid
          days={days}
          rows={rows}
          events={events}
          dateProp={dateProp}
          endProp={endProp}
          schema={schema}
          view={view}
          onCreate={(day, time) => {
            if (dateProp.type !== "date") return;
            const row = addRow({ ...prefillFromFilters(view), [dateProp.id]: time ? `${day}T${time}` : day });
            navigate(pageHref(row.id));
          }}
          onMove={moveTo}
        />
      ) : (
      <div className="cal-grid" style={{ gridTemplateColumns: `repeat(${weekdays.length}, minmax(0, 1fr))` }}>
        {weekdays.map((w) => (
          <div key={w} className="cal-weekday">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const inMonth = Number(d.slice(5, 7)) - 1 === ym.m;
          const items = byDay.get(d) ?? [];
          const evs = eventsByDay.get(d) ?? [];
          // Timed things on this day that overlap each other.
          const slots: Slot[] = [];
          for (const r of items) {
            const end = endProp ? r.props[endProp.id] : null;
            const slot = slotFor(r.id, r.title || "Untitled", String(r.props[dateProp.id]), typeof end === "string" ? end : null);
            if (slot && String(r.props[dateProp.id]).startsWith(d)) slots.push(slot);
          }
          for (const e of evs)
            if (!e.allDay) slots.push({ id: e.id, title: e.title, start: Date.parse(e.start), end: Date.parse(e.end || e.start) });
          const clash = overlaps(slots);
          return (
            <div
              key={d}
              className={`cal-day ${inMonth ? "" : "outside"} ${d === t ? "today" : ""} ${dragOver === d ? "drag-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(d);
              }}
              onDragLeave={() => setDragOver((x) => (x === d ? null : x))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const id = e.dataTransfer.getData("text/row-id");
                const row = rows.find((r) => r.id === id);
                if (!row) return;
                const old = row.props[dateProp.id];
                if (typeof old !== "string" || !old) return setValue(id, dateProp.id, d);
                const from = e.dataTransfer.getData("text/from-day") || dayOf(old);
                const shift = Math.round((parseDay(d).getTime() - parseDay(from).getTime()) / 86_400_000);
                const move = (v: string) => {
                  const t = timeOf(v);
                  const nd = addDays(dayOf(v), shift);
                  return t ? `${nd}T${t}` : nd;
                };
                const props = { ...row.props, [dateProp.id]: move(old) };
                const oldEnd = endProp ? row.props[endProp.id] : null;
                if (endProp && typeof oldEnd === "string" && oldEnd) props[endProp.id] = move(oldEnd);
                useStore.getState().update(id, { props });
              }}
            >
              <div className="cal-day-head">
                <button
                  className="cal-add"
                  hidden={dateProp.type !== "date"}
                  title="New page on this day"
                  onClick={() => {
                    const row = addRow({ ...prefillFromFilters(view), [dateProp.id]: d });
                    navigate(pageHref(row.id));
                  }}
                >
                  <Plus size={12} />
                </button>
                <span className="cal-num">{Number(d.slice(8))}</span>
              </div>
              {evs.map((e) => (
                <a
                  key={e.id}
                  className={`cal-event ${clash.has(e.id) ? "conflict" : ""}`}
                  href={e.link}
                  target="_blank"
                  rel="noreferrer"
                  title={`${e.title} (${e.source})${clash.has(e.id) ? `\nAt the same time as: ${clash.get(e.id)!.join(", ")}` : ""}`}
                >
                  <span className="cal-dot" style={{ background: e.color }} />
                  {eventTime(e) && <span className="cal-time">{eventTime(e)}</span>}
                  <span className="cal-label">{e.title}</span>
                </a>
              ))}
              {items.map((r) => {
                const v = String(r.props[dateProp.id]);
                const time = timeOf(v);
                return (
                  <div
                    key={r.id}
                    className={`cal-item ${isDone(r, schema) ? "done" : ""} ${clash.has(r.id) ? "conflict" : ""}`}
                    style={ruleColor(r, view.colorRules, schema) ? { background: tint(ruleColor(r, view.colorRules, schema)!) } : undefined}
                    title={clash.has(r.id) ? `At the same time as: ${clash.get(r.id)!.join(", ")}` : undefined}
                    draggable={dateProp.type === "date"}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/row-id", r.id);
                      e.dataTransfer.setData("text/from-day", d);
                    }}
                    onClick={() => navigate(pageHref(r.id))}
                  >
                    {r.icon && <span>{r.icon}</span>}
                    {r.props[repeatKey(dateProp.id)] && <Repeat size={11} className="cal-repeat" />}
                    {time && <span className="cal-time">{formatTime(time)}</span>}
                    <span className="cal-label">{r.title || "Untitled"}</span>
                  </div>
                );
              })}
              {(repeatsByDay.get(d) ?? []).map((r) => {
                const time = timeOf(String(r.props[dateProp.id]));
                return (
                  <div
                    key={`${r.id}-repeat`}
                    className="cal-item repeat-ghost"
                    title={`Repeats ${REPEAT_LABELS[r.props[repeatKey(dateProp.id)] as RepeatKind].toLowerCase()}`}
                    onClick={() => navigate(pageHref(r.id))}
                  >
                    <Repeat size={11} className="cal-repeat" />
                    {time && <span className="cal-time">{formatTime(time)}</span>}
                    <span className="cal-label">{r.title || "Untitled"}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
