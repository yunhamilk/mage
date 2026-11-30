// Charts: bar, line, donut, or one big number, from a database's rows.
// Group rows by any column (dates by day/week/month/year), then count them or sum/average a number.
// Drawn as plain SVG and only worked out while you're looking at it, so it never slows anything down.
import { useMemo } from "react";
import type { ChartSettings, DatabaseSchema, PageMeta, View } from "../lib/types.ts";
import { displayText } from "../lib/query.ts";
import { effectiveType } from "../lib/formula.ts";
import { addDays, dayOf, parseDay } from "../lib/dates.ts";
import { solid } from "../lib/palette.ts";
import { COLORS } from "../lib/schemaOps.ts";
import type { DatabaseApi } from "../components/useDatabase.ts";

interface Bar {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function defaultChart(schema: DatabaseSchema): ChartSettings {
  const group = schema.properties.find((p) => p.type === "status" || p.type === "select") ?? schema.properties[0];
  return { kind: "bar", groupBy: group?.id ?? "createdAt", measure: "count", bucket: "month" };
}

function bucketOf(day: string, bucket: ChartSettings["bucket"]): string {
  const d = parseDay(day);
  if (bucket === "day") return day;
  if (bucket === "year") return String(d.getFullYear());
  if (bucket === "week") return addDays(day, -((d.getDay() + 6) % 7)); // Monday of that week
  return day.slice(0, 7);
}

function bucketLabel(key: string, bucket: ChartSettings["bucket"]): string {
  if (bucket === "year") return key;
  if (bucket === "month") return parseDay(`${key}-01`).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
  return parseDay(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Works out the numbers for a chart. Pure, so it can be tested. */
export function chartData(rows: PageMeta[], schema: DatabaseSchema, c: ChartSettings): Bar[] {
  const prop = schema.properties.find((p) => p.id === c.groupBy);
  const measure = schema.properties.find((p) => p.id === c.measureProperty);
  const groups = new Map<string, { label: string; color: string; values: number[]; order: number }>();
  const add = (key: string, label: string, color: string, order: number, row: PageMeta) => {
    const g = groups.get(key) ?? { label, color, values: [], order };
    const v = measure ? row.props[measure.id] : 1;
    g.values.push(typeof v === "number" ? v : 0);
    groups.set(key, g);
  };
  const isDate = c.groupBy === "createdAt" || (prop && effectiveType(prop) === "date");
  for (const r of rows) {
    if (isDate) {
      const v = c.groupBy === "createdAt" ? r.createdAt.slice(0, 10) : r.props[c.groupBy];
      if (typeof v !== "string" || !v) continue;
      const key = bucketOf(dayOf(v), c.bucket ?? "month");
      add(key, bucketLabel(key, c.bucket ?? "month"), "accent", 0, r);
    } else if (prop?.options) {
      const ids = Array.isArray(r.props[prop.id]) ? (r.props[prop.id] as string[]) : [r.props[prop.id] as string];
      const found = ids.map((id) => prop.options!.findIndex((o) => o.id === id)).filter((i) => i >= 0);
      if (!found.length) add("none", `No ${prop.name}`, "gray", 999, r);
      for (const i of found) add(prop.options[i].id, prop.options[i].name, prop.options[i].color, i, r);
    } else if (prop?.type === "checkbox") {
      const on = r.props[prop.id] === true;
      add(String(on), on ? "Yes" : "No", on ? "green" : "gray", on ? 0 : 1, r);
    } else {
      const label = prop ? displayText(prop, r.props[prop.id] ?? null) || `No ${prop.name}` : "All";
      add(label, label, COLORS[groups.size % COLORS.length], groups.size, r);
    }
  }
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const out = [...groups.entries()].map(([key, g]) => ({
    key,
    label: g.label,
    color: g.color,
    order: g.order,
    value: c.measure === "count" ? g.values.length : c.measure === "sum" ? sum(g.values) : g.values.length ? sum(g.values) / g.values.length : 0,
  }));
  if (isDate) out.sort((a, b) => a.key.localeCompare(b.key));
  else out.sort((a, b) => a.order - b.order);
  return out.map(({ key, label, color, value }) => ({ key, label, color, value: Math.round(value * 100) / 100 }));
}

const colorOf = (c: string) => (c === "accent" ? "var(--accent)" : solid(c));
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function ChartView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const c = view.chart ?? defaultChart(dbApi.schema);
  const data = useMemo(() => chartData(rows, dbApi.schema, c), [rows, dbApi.schema, c]);
  const total = data.reduce((a, b) => a + b.value, 0);
  const measureName = dbApi.schema.properties.find((p) => p.id === c.measureProperty)?.name;
  const what = c.measure === "count" ? "rows" : `${c.measure === "sum" ? "total" : "average"} ${measureName ?? ""}`;

  if (c.kind === "number") {
    const value = c.measure === "average" ? (data.length ? total / data.length : 0) : total;
    return (
      <div className="chart big-number">
        <div className="big-value">{fmt(value)}</div>
        <div className="muted">{what}</div>
      </div>
    );
  }
  if (!data.length) return <div className="empty-state">No rows to chart yet.</div>;

  if (c.kind === "donut") {
    const R = 80;
    const C = 2 * Math.PI * R;
    let acc = 0;
    return (
      <div className="chart donut">
        <svg viewBox="-110 -110 220 220" width="240" height="240" role="img" aria-label="Donut chart">
          {data.map((d) => {
            const len = total ? (d.value / total) * C : 0;
            const el = (
              <circle key={d.key} r={R} fill="none" stroke={colorOf(d.color)} strokeWidth="28" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90)">
                <title>{`${d.label}: ${fmt(d.value)}`}</title>
              </circle>
            );
            acc += len;
            return el;
          })}
          <text textAnchor="middle" dy="6" className="donut-total">
            {fmt(total)}
          </text>
        </svg>
        <ul className="legend">
          {data.map((d) => (
            <li key={d.key}>
              <span className="cal-dot" style={{ background: colorOf(d.color) }} /> {d.label} <b>{fmt(d.value)}</b>
              <span className="muted"> ({total ? Math.round((d.value / total) * 100) : 0}%)</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  // Bar and line charts share axes.
  const W = Math.max(480, data.length * 56);
  const H = 260;
  const pad = { l: 44, r: 12, t: 16, b: 46 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  const bw = (W - pad.l - pad.r) / data.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => top * f);
  return (
    <div className="chart">
      <div className="chart-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${c.kind} chart of ${what}`}>
          {ticks.map((tk) => (
            <g key={tk}>
              <line x1={pad.l} x2={W - pad.r} y1={y(tk)} y2={y(tk)} className="grid-line" />
              <text x={pad.l - 6} y={y(tk) + 4} textAnchor="end" className="axis-label">
                {fmt(tk)}
              </text>
            </g>
          ))}
          {c.kind === "bar" &&
            data.map((d, i) => (
              <g key={d.key}>
                <rect x={pad.l + i * bw + bw * 0.18} y={y(d.value)} width={bw * 0.64} height={Math.max(0, H - pad.b - y(d.value))} rx="3" fill={colorOf(d.color)}>
                  <title>{`${d.label}: ${fmt(d.value)}`}</title>
                </rect>
                <text x={pad.l + i * bw + bw / 2} y={y(d.value) - 5} textAnchor="middle" className="value-label">
                  {fmt(d.value)}
                </text>
              </g>
            ))}
          {c.kind === "line" && (
            <>
              <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={data.map((d, i) => `${pad.l + i * bw + bw / 2},${y(d.value)}`).join(" ")}
              />
              {data.map((d, i) => (
                <circle key={d.key} cx={pad.l + i * bw + bw / 2} cy={y(d.value)} r="4" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2">
                  <title>{`${d.label}: ${fmt(d.value)}`}</title>
                </circle>
              ))}
            </>
          )}
          {data.map((d, i) => (
            <text key={d.key} x={pad.l + i * bw + bw / 2} y={H - pad.b + 16} textAnchor="middle" className="axis-label">
              {d.label.length > 12 ? d.label.slice(0, 11) + "…" : d.label}
            </text>
          ))}
        </svg>
      </div>
      <div className="muted small chart-caption">
        {fmt(total)} {what} in total
      </div>
    </div>
  );
}
