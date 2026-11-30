// Cells for relations (links to rows in another database), rollups and time tracking.
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { useEffect, useState } from "react";
import { Check, Pause, Play, Plus, X } from "lucide-react";
import type { Property, PropertyValue } from "../lib/types.ts";
import { displayTitle, runButton, useStore } from "../store.ts";
import { pageHref } from "../lib/router.ts";
import { Popover, usePopover } from "./Popover.tsx";
import { PageIcon } from "./PageIcon.tsx";
import { formatDate, relativeDay } from "../lib/dates.ts";
import { rollupKind } from "../lib/formula.ts";
import { createRowIn } from "./useDatabase.ts";

type Variant = "cell" | "panel" | "card";

/** Linked rows as chips; click to add or remove links. */
export function RelationValue({
  prop,
  value,
  onChange,
  variant,
}: {
  prop: Property;
  value: PropertyValue;
  onChange: (v: PropertyValue) => void;
  variant: Variant;
}) {
  const pages = useStore((s) => s.pages);
  const pop = usePopover();
  const ids = Array.isArray(value) ? value : [];
  const linked = ids.map((id) => pages[id]).filter((p) => p && !p.trashedAt);
  const chips = (
    <span className="chips rel-chips">
      {linked.map((p) => (
        <a key={p.id} className="rel-chip" href={pageHref(p.id)} onClick={(e) => e.stopPropagation()}>
          <PageIcon page={p} size={12} /> {displayTitle(p)}
        </a>
      ))}
    </span>
  );
  if (variant === "card") return linked.length ? chips : null;
  return (
    <>
      <div className={`options-value ${variant}`} onClick={(e) => pop.toggle(e.currentTarget)} tabIndex={0}>
        {linked.length ? chips : variant === "panel" && <span className="placeholder">Empty</span>}
      </div>
      {pop.anchor && (
        <RelationPicker
          anchor={pop.anchor}
          onClose={pop.close}
          databaseId={prop.relation?.databaseId ?? ""}
          selected={ids}
          onChange={onChange}
        />
      )}
    </>
  );
}

function RelationPicker({
  anchor,
  onClose,
  databaseId,
  selected,
  onChange,
}: {
  anchor: HTMLElement;
  onClose: () => void;
  databaseId: string;
  selected: string[];
  onChange: (v: string[]) => void;
}) {
  const pages = useStore((s) => s.pages);
  const [q, setQ] = useState("");
  const db = pages[databaseId];
  const rows = Object.values(pages)
    .filter((p) => p.parentId === databaseId && !p.trashedAt && !isTemplateRow(p))
    .filter((p) => displayTitle(p).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 50);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <Popover anchor={anchor} onClose={onClose} width={300}>
      <div className="option-picker">
        <input
          autoFocus
          className="input"
          placeholder={`Link to a row in ${displayTitle(db)}…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && rows[0]) toggle(rows[0].id);
          }}
        />
        <div className="option-list">
          {rows.map((p) => (
            <button key={p.id} className="menu-item" onClick={() => toggle(p.id)}>
              <span className="menu-icon">
                <PageIcon page={p} size={14} />
              </span>
              <span className="menu-label">{displayTitle(p)}</span>
              {selected.includes(p.id) && (
                <span className="menu-right">
                  <Check size={14} />
                </span>
              )}
            </button>
          ))}
          {db && q.trim() && !rows.some((p) => displayTitle(p).toLowerCase() === q.trim().toLowerCase()) && (
            <button
              className="menu-item"
              onClick={() => {
                const made = createRowIn(databaseId, {}, q.trim());
                onChange([...selected, made.id]);
                setQ("");
              }}
            >
              <span className="menu-icon">
                <Plus size={14} />
              </span>
              <span className="menu-label">New "{q.trim()}" in {displayTitle(db)}</span>
            </button>
          )}
          {!db && <div className="menu-empty">The linked database was deleted.</div>}
          {db && !rows.length && !q.trim() && <div className="menu-empty">{displayTitle(db)} has no rows yet. Type to make one.</div>}
        </div>
        {selected.length > 0 && (
          <button className="link-btn" onClick={() => onChange([])}>
            <X size={12} /> Unlink all
          </button>
        )}
      </div>
    </Popover>
  );
}

/** A rollup's answer, shown like the kind of value it is. */
export function RollupValue({ prop, value, variant }: { prop: Property; value: PropertyValue; variant: Variant }) {
  if (value === null || value === undefined || value === "")
    return variant === "panel" ? <span className="formula-value placeholder">Empty</span> : null;
  const fn = prop.rollup?.fn ?? "count";
  let text = String(value);
  if (rollupKind(fn) === "date" && typeof value === "string") text = variant === "card" ? relativeDay(value) : formatDate(value);
  else if (typeof value === "number") text = value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + (fn.startsWith("percent") ? "%" : "");
  if (fn === "percent_checked" && typeof value === "number")
    return (
      <span className={`progress ${variant}`} title={text}>
        <span className="progress-bar">
          <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
        </span>
        <span className="progress-text">{text}</span>
      </span>
    );
  return <span className={`formula-value ${variant} ${typeof value === "number" ? "num" : ""}`}>{text}</span>;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

/**
 * Time tracking: press play to start the clock, pause to add the time to the total. The total is
 * kept in seconds; while running, "<column>:since" holds when it started (so it survives a restart).
 */
export function TimerValue({
  value,
  since,
  onChange,
  variant,
}: {
  value: PropertyValue;
  since: PropertyValue;
  onChange: (total: number, since: string | null) => void;
  variant: Variant;
}) {
  const total = typeof value === "number" ? value : 0;
  const running = typeof since === "string" && since ? Date.parse(since) : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  const shown = total + (running ? (Date.now() - running) / 1000 : 0);
  if (variant === "card" && !shown && !running) return null;
  return (
    <span className={`timer ${running ? "running" : ""}`} onClick={(e) => e.stopPropagation()}>
      <button
        className="timer-btn"
        title={running ? "Stop the clock" : "Start the clock"}
        aria-label={running ? "Stop" : "Start"}
        onClick={() => {
          if (running) onChange(Math.round(total + (Date.now() - running) / 1000), null);
          else onChange(total, new Date().toISOString());
        }}
      >
        {running ? <Pause size={11} /> : <Play size={11} />}
      </button>
      <span className="timer-text">{shown || running ? formatDuration(shown) : variant === "panel" ? "0m" : ""}</span>
    </span>
  );
}

/** What a button cell needs: run its steps on this row. */
export function buttonProps(rowId: string, p: Property) {
  return { onButton: () => runButton(rowId, p) };
}

/** The extra bits a time tracking cell needs: when its clock started, and how to save it. */
export function timerProps(rowId: string, p: Property) {
  const row = useStore.getState().pages[rowId];
  return {
    timerSince: row?.props[`${p.id}:since`] ?? null,
    onTimer: (total: number, since: string | null) => {
      const cur = useStore.getState().pages[rowId];
      if (cur) useStore.getState().update(rowId, { props: { ...cur.props, [p.id]: total, [`${p.id}:since`]: since } });
    },
  };
}
