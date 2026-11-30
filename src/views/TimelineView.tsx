// Timeline (Gantt chart): each row is a bar from its start date to its end date.
// Drag a bar to move it, drag its ends to change the dates, zoom from days to quarters,
// and (optionally) draw "blocked by" arrows between tasks.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import type { PageMeta, View } from "../lib/types.ts";
import { addDays, dayOf, daysBetween, parseDay, timeOf, today } from "../lib/dates.ts";
import { effectiveType } from "../lib/formula.ts";
import { isDone, ruleColor } from "../lib/query.ts";
import { newProperty, updateView } from "../lib/schemaOps.ts";
import { solid } from "../lib/palette.ts";
import { navigate, pageHref } from "../lib/router.ts";
import { useStore } from "../store.ts";
import type { DatabaseApi } from "../components/useDatabase.ts";
import { prefillFromFilters } from "./TableView.tsx";

const ZOOMS = ["day", "week", "month", "quarter"] as const;
const PX_PER_DAY: Record<(typeof ZOOMS)[number], number> = { day: 56, week: 24, month: 8, quarter: 2.6 };
const ROW_H = 36;

export function TimelineView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const { schema, setSchema, addRow } = dbApi;
  const zoom = view.zoom ?? "week";
  const px = PX_PER_DAY[zoom];
  const dates = schema.properties.filter((p) => effectiveType(p) === "date");
  const startProp = dates.find((p) => p.id === view.dateProperty) ?? dates[0];
  const endProp = dates.find((p) => p.id === view.endProperty && p.id !== startProp?.id);
  const depProp = schema.properties.find((p) => p.id === view.dependencies && p.type === "relation");
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; dStart: number; dEnd: number } | null>(null);
  const t = today();
  const setView = (patch: Partial<View>) => setSchema(updateView(schema, view.id, patch));

  const items = useMemo(() => {
    if (!startProp) return [];
    return rows.map((r) => {
      const s = r.props[startProp.id];
      const e = endProp ? r.props[endProp.id] : null;
      const start = typeof s === "string" && s ? dayOf(s) : null;
      let end = typeof e === "string" && e ? dayOf(e) : start;
      if (start && end && end < start) end = start;
      return { row: r, start, end };
    });
  }, [rows, startProp, endProp]);

  // The visible range: a little before the first bar to a month after the last (always including today).
  const [from, to] = useMemo(() => {
    const ds = items.flatMap((i) => (i.start ? [i.start, i.end!] : [])).concat(t);
    ds.sort();
    const pad = zoom === "quarter" ? 60 : zoom === "month" ? 21 : 7;
    return [addDays(ds[0], -pad), addDays(ds[ds.length - 1], pad * 3)];
  }, [items, t, zoom]);
  const totalDays = daysBetween(from, to) + 1;
  const x = (day: string) => daysBetween(from, day) * px;

  // Start the view near today.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, x(t) - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, from]);

  if (!startProp) {
    return (
      <div className="empty-state">
        <p>A timeline shows each row as a bar between its dates.</p>
        <button
          className="btn"
          hidden={dbApi.combined || dbApi.locked}
          onClick={() => {
            const a = newProperty(schema, "date");
            const b = { ...newProperty({ ...schema, properties: [...schema.properties, a] }, "date"), name: "End" };
            a.name = "Start";
            setSchema(updateView({ ...schema, properties: [...schema.properties, a, b] }, view.id, { dateProperty: a.id, endProperty: b.id }));
          }}
        >
          Add Start and End dates
        </button>
      </div>
    );
  }

  // Header: months on top, then days/weeks underneath.
  const ticks: { day: string; label: string; major: boolean }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const day = addDays(from, i);
    const d = parseDay(day);
    const major = d.getDate() === 1;
    if (zoom === "day") ticks.push({ day, label: String(d.getDate()), major });
    else if (zoom === "week" && d.getDay() === 1) ticks.push({ day, label: String(d.getDate()), major });
    else if (zoom === "month" && (d.getDate() === 1 || d.getDate() === 15)) ticks.push({ day, label: String(d.getDate()), major });
    else if (zoom === "quarter" && d.getDate() === 1) ticks.push({ day, label: d.toLocaleDateString(undefined, { month: "short" }), major: true });
  }
  const months: { day: string; label: string }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const day = addDays(from, i);
    if (i === 0 || day.endsWith("-01"))
      months.push({ day, label: parseDay(day).toLocaleDateString(undefined, zoom === "quarter" ? { year: "numeric" } : { month: "long", year: "numeric" }) });
  }

  const writeDates = (row: PageMeta, start: string, end: string | null) => {
    const keep = (old: unknown, day: string) => {
      const time = typeof old === "string" ? timeOf(old) : null;
      return time ? `${day}T${time}` : day;
    };
    const cur = useStore.getState().pages[row.id];
    if (!cur) return;
    const props = { ...cur.props, [startProp.id]: keep(cur.props[startProp.id], start) };
    if (endProp && end && endProp.type === "date") props[endProp.id] = keep(cur.props[endProp.id], end);
    useStore.getState().update(row.id, { props });
  };

  /** Drag the bar (mode "move") or one of its ends. Snaps to whole days. */
  const startDrag = (e: React.PointerEvent, item: (typeof items)[number], mode: "move" | "start" | "end") => {
    if (startProp.type !== "date" || dbApi.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    let moved = false;
    let shift = 0;
    const move = (ev: PointerEvent) => {
      shift = Math.round((ev.clientX - x0) / px);
      if (Math.abs(ev.clientX - x0) > 3) moved = true;
      setDrag({ id: item.row.id, dStart: mode === "end" ? 0 : shift, dEnd: mode === "start" ? 0 : shift });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (!moved) return navigate(pageHref(item.row.id));
      if (!item.start) return;
      let s = mode === "end" ? item.start : addDays(item.start, shift);
      let en = mode === "start" ? item.end! : addDays(item.end!, shift);
      if (en < s) [s, en] = [en, s];
      writeDates(item.row, s, endProp ? en : null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const bars = items.map((it, i) => {
    if (!it.start) return { ...it, i, left: 0, width: 0 };
    const dS = drag?.id === it.row.id ? drag.dStart : 0;
    const dE = drag?.id === it.row.id ? drag.dEnd : 0;
    const s = addDays(it.start, dS);
    const e = addDays(it.end!, dE);
    return { ...it, i, left: x(s < e ? s : e), width: (Math.abs(daysBetween(s, e)) + 1) * px };
  });
  const byId = new Map(bars.map((b) => [b.row.id, b]));

  // "Blocked by" arrows: from the end of the blocking task to the start of the waiting one.
  const arrows = depProp
    ? bars.flatMap((b) => {
        const ids = b.row.props[depProp.id];
        if (!Array.isArray(ids) || !b.start) return [];
        return ids
          .map((id) => byId.get(id))
          .filter((a): a is (typeof bars)[number] => Boolean(a?.start))
          .map((a) => ({ from: a, to: b, late: daysBetween(a.end!, b.start!) < 1 }));
      })
    : [];

  return (
    <div className="timeline">
      <div className="timeline-bar">
        <div className="segmented small">
          {ZOOMS.map((z) => (
            <button key={z} className={zoom === z ? "active" : ""} onClick={() => setView({ zoom: z })}>
              {z[0].toUpperCase() + z.slice(1)}
            </button>
          ))}
        </div>
        <button className="icon-btn sm" title="Zoom out" onClick={() => setView({ zoom: ZOOMS[Math.min(3, ZOOMS.indexOf(zoom) + 1)] })}>
          <ZoomOut size={14} />
        </button>
        <button className="icon-btn sm" title="Zoom in" onClick={() => setView({ zoom: ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)] })}>
          <ZoomIn size={14} />
        </button>
        <span className="spacer" />
        <button className="icon-btn sm" onClick={() => scroller.current?.scrollBy({ left: -scroller.current.clientWidth / 2, behavior: "smooth" })}>
          <ChevronLeft size={15} />
        </button>
        <button
          className="btn ghost sm"
          onClick={() => scroller.current?.scrollTo({ left: Math.max(0, x(t) - scroller.current.clientWidth / 3), behavior: "smooth" })}
        >
          Today
        </button>
        <button className="icon-btn sm" onClick={() => scroller.current?.scrollBy({ left: scroller.current.clientWidth / 2, behavior: "smooth" })}>
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="timeline-body">
        <div className="timeline-names">
          <div className="timeline-corner" />
          {items.map((it) => (
            <a key={it.row.id} className={`timeline-name ${isDone(it.row, schema) ? "done" : ""}`} href={pageHref(it.row.id)} style={{ height: ROW_H }}>
              {it.row.icon && <span>{it.row.icon} </span>}
              {it.row.title || "Untitled"}
              {!it.start && <span className="muted small"> · no date</span>}
            </a>
          ))}
          {!view.hideNew && (
            <button
              className="add-row"
              onClick={() => navigate(pageHref(addRow({ ...prefillFromFilters(view), [startProp.id]: t, ...(endProp ? { [endProp.id]: addDays(t, 2) } : {}) }).id))}
            >
              + New
            </button>
          )}
        </div>
        <div
          className="timeline-scroll"
          ref={scroller}
          onWheel={(e) => {
            if (!(e.metaKey || e.ctrlKey)) return;
            e.preventDefault();
            const i = ZOOMS.indexOf(zoom) + (e.deltaY > 0 ? 1 : -1);
            if (i >= 0 && i < ZOOMS.length) setView({ zoom: ZOOMS[i] });
          }}
        >
          <div className="timeline-canvas" style={{ width: totalDays * px, height: 52 + items.length * ROW_H + 40 }}>
            <div className="timeline-months">
              {months.map((m) => (
                <span key={m.day} style={{ left: x(m.day) }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="timeline-ticks">
              {ticks.map((tk) => (
                <span key={tk.day} className={tk.major ? "major" : ""} style={{ left: x(tk.day) }}>
                  {tk.label}
                </span>
              ))}
            </div>
            {/* weekend shading in day/week zoom */}
            {(zoom === "day" || zoom === "week") &&
              Array.from({ length: totalDays }, (_, i) => addDays(from, i))
                .filter((d) => [0, 6].includes(parseDay(d).getDay()))
                .map((d) => <div key={d} className="timeline-weekend" style={{ left: x(d), width: px }} />)}
            <div className="timeline-today" style={{ left: x(t) + px / 2 }} />
            <svg className="timeline-arrows" width={totalDays * px} height={52 + items.length * ROW_H}>
              <defs>
                <marker id="tl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                  <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
                </marker>
              </defs>
              {arrows.map((a, k) => {
                const x1 = a.from.left + a.from.width;
                const y1 = 52 + a.from.i * ROW_H + ROW_H / 2;
                const x2 = a.to.left;
                const y2 = 52 + a.to.i * ROW_H + ROW_H / 2;
                const mid = Math.max(x1 + 10, x2 - 10);
                return (
                  <path
                    key={k}
                    className={a.late ? "late" : ""}
                    d={`M${x1},${y1} H${mid} V${y2} H${x2}`}
                    markerEnd="url(#tl-arrow)"
                  />
                );
              })}
            </svg>
            {bars.map((b) =>
              b.start ? (
                <div
                  key={b.row.id}
                  className={`timeline-item ${isDone(b.row, schema) ? "done" : ""}`}
                  style={{
                    top: 52 + b.i * ROW_H + 6,
                    left: b.left,
                    width: Math.max(b.width, 6),
                    ...(ruleColor(b.row, view.colorRules, schema) ? { background: solid(ruleColor(b.row, view.colorRules, schema)!) } : {}),
                  }}
                  onPointerDown={(e) => startDrag(e, b, "move")}
                  title={`${b.row.title || "Untitled"}: ${b.start}${b.end !== b.start ? ` → ${b.end}` : ""}`}
                >
                  <span className="tl-handle left" onPointerDown={(e) => startDrag(e, b, "start")} />
                  <span className="tl-label">{b.row.title || "Untitled"}</span>
                  {endProp?.type === "date" && <span className="tl-handle right" onPointerDown={(e) => startDrag(e, b, "end")} />}
                </div>
              ) : null,
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
