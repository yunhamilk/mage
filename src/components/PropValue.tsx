// Shows and edits one property value (a table cell, a card line, or a row-page field).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bell, Check, ExternalLink, Repeat, X } from "lucide-react";
import { REMIND_OPTIONS } from "../lib/automations.ts";
import { REPEAT_LABELS, type Repeat as RepeatKind } from "../lib/recurrence.ts";
import { chipStyle } from "../lib/palette.ts";
import { RelationValue, RollupValue, TimerValue } from "./RelationValue.tsx";
import { FilesValue } from "./FilesValue.tsx";
import type { Property, PropertyValue, SelectOption } from "../lib/types.ts";
import { addDays, formatDate, relativeDay, dayOf, timeOf, today } from "../lib/dates.ts";
import { Popover, usePopover } from "./Popover.tsx";

type Variant = "cell" | "panel" | "card";

interface Props {
  prop: Property;
  value: PropertyValue;
  onChange: (v: PropertyValue) => void;
  onAddOption: (name: string) => SelectOption;
  variant: Variant;
  /** Highlight overdue dates (used for tasks that aren't done). */
  warnOverdue?: boolean;
  /** Date columns in a database row: how the date repeats, and how to change it. */
  repeat?: PropertyValue;
  onRepeat?: (v: string | null) => void;
  /** Text columns: allow several lines and bullet points (rows' pages, and tables with "Wrap text"). */
  multiline?: boolean;
  /** Time tracking columns: when the running clock started, and how to save total/start. */
  timerSince?: PropertyValue;
  onTimer?: (total: number, since: string | null) => void;
  /** Date columns: minutes before the date to remind you (null = no reminder). */
  remind?: PropertyValue;
  onRemind?: (minutes: number | null) => void;
  /** Button columns: run the button's steps on this row. */
  onButton?: () => void;
}

export function Chip({ option, onRemove }: { option: SelectOption; onRemove?: () => void }) {
  return (
    <span className={`chip ${chipStyle(option.color).className} ${option.group ? "status" : ""}`} style={chipStyle(option.color).style}>
      {option.group && <span className="chip-dot" />}
      {option.name || "Untitled"}
      {onRemove && (
        <button
          className="chip-x"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label="Remove"
        >
          <X size={11} />
        </button>
      )}
    </span>
  );
}

export function PropValue(props: Props) {
  const { prop, value, onChange, variant } = props;
  switch (prop.type) {
    case "text":
    case "number":
    case "url":
      if (variant === "card") return <CardText {...props} />;
      if (prop.type === "text" && (props.multiline || variant === "panel")) return <MultilineText {...props} />;
      return <TextInput {...props} />;
    case "checkbox":
      return (
        <label className="checkbox-wrap" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            className="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
          />
          {variant === "card" && <span>{prop.name}</span>}
        </label>
      );
    case "select":
    case "status":
    case "multi_select":
      return <OptionsValue {...props} />;
    case "date":
      return <DateValue {...props} />;
    case "formula":
      return <FormulaValue {...props} />;
    case "relation":
      return <RelationValue prop={prop} value={value} onChange={onChange} variant={variant} />;
    case "rollup":
      return <RollupValue prop={prop} value={value} variant={variant} />;
    case "timer":
      return (
        <TimerValue
          value={value}
          since={props.timerSince ?? null}
          variant={variant}
          onChange={(total, since) => props.onTimer?.(total, since)}
        />
      );
    case "files":
      return <FilesValue value={value} onChange={onChange} variant={variant} />;
    case "button": {
      const steps = prop.button?.actions.length ?? 0;
      return (
        <span className={`button-value ${variant}`}>
          <button
            className="cell-button"
            disabled={!props.onButton || !steps}
            title={steps ? undefined : "Set up what this button does in the column's menu"}
            onClick={(e) => {
              e.stopPropagation();
              props.onButton?.();
            }}
          >
            {prop.button?.label || prop.name}
          </button>
        </span>
      );
    }
  }
}

/** Formula results can't be typed into; they're shown like the kind of value they are. */
function FormulaValue({ prop, value, variant }: Props) {
  if (value === null || value === undefined || value === "") {
    return variant === "panel" ? <span className="formula-value placeholder">Empty</span> : null;
  }
  let text: string;
  if (prop.resultType === "date" && typeof value === "string") text = variant === "card" ? relativeDay(value) : formatDate(value);
  else if (typeof value === "boolean") text = value ? "✓" : "✗";
  else if (typeof value === "number") text = value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  else text = String(value);
  return <span className={`formula-value ${variant} ${typeof value === "number" ? "num" : ""}`}>{text}</span>;
}

function CardText({ prop, value }: Props) {
  if (value === null || value === "") return null;
  if (prop.type === "url")
    return (
      <a className="link" href={String(value)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
        {String(value).replace(/^https?:\/\//, "")}
      </a>
    );
  return <span className="card-text">{String(value)}</span>;
}

function TextInput({ prop, value, onChange, variant }: Props) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value === null ? "" : String(value));
  }, [value]);
  const commit = (s: string) => {
    if (prop.type === "number") {
      const n = s.trim() === "" ? null : Number(s);
      onChange(n === null || isNaN(n) ? null : n);
    } else onChange(s === "" ? null : s);
  };
  const isUrl = prop.type === "url" && typeof value === "string" && value;
  return (
    <div className={`text-value ${variant}`}>
      <input
        className={`bare-input ${prop.type === "number" ? "num" : ""}`}
        value={draft}
        inputMode={prop.type === "number" ? "decimal" : undefined}
        placeholder={variant === "panel" ? "Empty" : ""}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          commit(draft);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (prop.type !== "number") commit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      {isUrl && (
        <a className="url-open" href={value} target="_blank" rel="noreferrer" title="Open link">
          <ExternalLink size={13} />
        </a>
      )}
    </div>
  );
}

/**
 * Text that can have several lines and bullet points. Type "- " at the start of a line for a bullet;
 * Enter continues the list (Enter on an empty bullet ends it); Shift+Enter adds a plain new line.
 */
function MultilineText({ value, onChange, variant }: Props) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const focused = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Where the cursor should go after we change the text ourselves (new bullet, end of list).
  const caretAfter = useRef<number | null>(null);
  useEffect(() => {
    if (!focused.current) setDraft(value === null ? "" : String(value));
  }, [value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = el.scrollHeight + "px";
    // Put the cursor back before the next key is typed.
    if (caretAfter.current !== null) {
      el.setSelectionRange(caretAfter.current, caretAfter.current);
      caretAfter.current = null;
    }
  }, [draft]);
  const update = (s: string) => {
    // "- " or "* " at the start of a line becomes a bullet.
    const next = s.replace(/^([ \t]*)[-*] /gm, "$1• ");
    setDraft(next);
    onChange(next === "" ? null : next);
    return next;
  };
  return (
    <div className={`text-value multiline ${variant}`}>
      <textarea
        ref={ref}
        rows={1}
        className="bare-input multiline-input"
        value={draft}
        placeholder={variant === "panel" ? "Empty" : ""}
        onFocus={() => (focused.current = true)}
        onBlur={() => (focused.current = false)}
        onChange={(e) => {
          // Turning "- " into "• " keeps the same length, so the cursor stays where it was.
          if (/^[ \t]*[-*] /m.test(e.target.value)) caretAfter.current = e.target.selectionStart;
          update(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey) return;
          const el = e.currentTarget;
          const start = el.selectionStart;
          const lineStart = draft.lastIndexOf("\n", start - 1) + 1;
          const line = draft.slice(lineStart, start);
          const bullet = line.match(/^([ \t]*)• /);
          if (!bullet) {
            e.preventDefault();
            el.blur();
            return;
          }
          e.preventDefault();
          let next: string;
          let caret: number;
          if (line.trim() === "•") {
            // Enter on an empty bullet ends the list.
            next = draft.slice(0, lineStart) + draft.slice(start);
            caret = lineStart;
          } else {
            next = draft.slice(0, start) + "\n" + bullet[0] + draft.slice(el.selectionEnd);
            caret = start + 1 + bullet[0].length;
          }
          caretAfter.current = caret;
          update(next);
        }}
      />
    </div>
  );
}

function OptionsValue({ prop, value, onChange, onAddOption, variant }: Props) {
  const pop = usePopover();
  const multi = prop.type === "multi_select";
  const selected: string[] = multi
    ? Array.isArray(value)
      ? value
      : []
    : typeof value === "string" && value
      ? [value]
      : [];
  const options = prop.options ?? [];
  const chips = selected
    .map((id) => options.find((o) => o.id === id))
    .filter((o): o is SelectOption => Boolean(o));

  if (variant === "card")
    return chips.length ? (
      <span className="chips">
        {chips.map((o) => (
          <Chip key={o.id} option={o} />
        ))}
      </span>
    ) : null;

  return (
    <>
      <div
        className={`options-value ${variant} ${pop.anchor ? "open" : ""}`}
        onClick={(e) => pop.toggle(e.currentTarget)}
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && pop.toggle(e.currentTarget)}
      >
        {chips.length ? (
          <span className="chips">
            {chips.map((o) => (
              <Chip key={o.id} option={o} />
            ))}
          </span>
        ) : (
          variant === "panel" && <span className="placeholder">Empty</span>
        )}
      </div>
      {pop.anchor && (
        <OptionPicker
          anchor={pop.anchor}
          onClose={pop.close}
          options={options}
          selected={selected}
          multi={multi}
          onToggle={(id) => {
            if (multi) {
              onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
            } else {
              onChange(selected[0] === id ? null : id);
              pop.close();
            }
          }}
          onCreate={(name) => {
            const o = onAddOption(name);
            if (multi) onChange([...selected, o.id]);
            else {
              onChange(o.id);
              pop.close();
            }
          }}
          canCreate={prop.type !== "status"}
        />
      )}
    </>
  );
}

function OptionPicker(p: {
  anchor: HTMLElement;
  onClose: () => void;
  options: SelectOption[];
  selected: string[];
  multi: boolean;
  onToggle: (id: string) => void;
  onCreate: (name: string) => void;
  canCreate: boolean;
}) {
  const [q, setQ] = useState("");
  const matches = p.options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = p.options.some((o) => o.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <Popover anchor={p.anchor} onClose={p.onClose} width={260}>
      <div className="option-picker">
        <input
          autoFocus
          className="input"
          placeholder={p.canCreate ? "Search or create an option" : "Search"}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            if (matches[0] && (exact || !p.canCreate || !q.trim())) p.onToggle(matches[0].id);
            else if (q.trim() && p.canCreate) p.onCreate(q.trim());
            setQ("");
          }}
        />
        <div className="menu-hint">{p.multi ? "Select options" : "Select an option"}</div>
        <div className="option-list">
          {matches.map((o) => (
            <button key={o.id} className="menu-item" onClick={() => p.onToggle(o.id)}>
              <span className="menu-label">
                <Chip option={o} />
              </span>
              {p.selected.includes(o.id) && (
                <span className="menu-right">
                  <Check size={14} />
                </span>
              )}
            </button>
          ))}
          {q.trim() && !exact && p.canCreate && (
            <button className="menu-item" onClick={() => (p.onCreate(q.trim()), setQ(""))}>
              <span className="menu-label">
                Create <Chip option={{ id: "", name: q.trim(), color: "gray" }} />
              </span>
            </button>
          )}
          {!matches.length && !q.trim() && (
            <div className="menu-empty">No options yet. Type to create one.</div>
          )}
        </div>
      </div>
    </Popover>
  );
}

function DateValue({ value, onChange, variant, warnOverdue, repeat, onRepeat, remind, onRemind }: Props) {
  const pop = usePopover();
  const v = typeof value === "string" && value ? value : null;
  const overdue = warnOverdue && v && dayOf(v) < today();
  const repeating = typeof repeat === "string" && repeat in REPEAT_LABELS;
  const text = v ? (variant === "card" ? relativeDay(v) : formatDate(v)) : null;
  const label = text && (
    <>
      {text}
      {repeating && (
        <span className="repeat-mark" title={REPEAT_LABELS[repeat as RepeatKind]}>
          <Repeat size={11} />
        </span>
      )}
      {typeof remind === "number" && (
        <span className="repeat-mark" title={REMIND_OPTIONS.find(([m]) => m === remind)?.[1] ?? "Reminder"}>
          <Bell size={11} />
        </span>
      )}
    </>
  );

  if (variant === "card")
    return label ? <span className={`card-date ${overdue ? "overdue" : ""}`}>{label}</span> : null;

  return (
    <>
      <div
        className={`date-value ${variant} ${overdue ? "overdue" : ""}`}
        onClick={(e) => pop.toggle(e.currentTarget)}
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && pop.toggle(e.currentTarget)}
      >
        {label ?? (variant === "panel" ? <span className="placeholder">Empty</span> : "")}
      </div>
      {pop.anchor && (
        <DatePicker
          anchor={pop.anchor}
          value={v}
          onChange={onChange}
          onClose={pop.close}
          repeat={repeating ? (repeat as string) : null}
          onRepeat={onRepeat}
          remind={typeof remind === "number" ? remind : null}
          onRemind={onRemind}
        />
      )}
    </>
  );
}

export function DatePicker({
  anchor,
  value,
  onChange,
  onClose,
  repeat,
  onRepeat,
  remind,
  onRemind,
}: {
  anchor: HTMLElement;
  value: string | null;
  onChange: (v: string | null) => void;
  onClose: () => void;
  repeat?: string | null;
  onRepeat?: (v: string | null) => void;
  remind?: number | null;
  onRemind?: (minutes: number | null) => void;
}) {
  const day = value ? dayOf(value) : "";
  const time = value ? timeOf(value) : null;
  const set = (d: string, t: string | null) => onChange(d ? (t ? `${d}T${t}` : d) : null);
  return (
    <Popover anchor={anchor} onClose={onClose} width={250}>
      <div className="date-picker">
        <input
          autoFocus
          type="date"
          className="input"
          value={day}
          onChange={(e) => set(e.target.value, time)}
        />
        <label className="row-toggle">
          <input
            type="checkbox"
            checked={time !== null}
            onChange={(e) => set(day || today(), e.target.checked ? "09:00" : null)}
          />
          Include time
        </label>
        {time !== null && (
          <input
            type="time"
            className="input"
            value={time}
            onChange={(e) => set(day, e.target.value || null)}
          />
        )}
        {onRepeat && (
          <label className="repeat-row">
            <Repeat size={14} />
            <select
              className="select sm"
              value={repeat ?? ""}
              onChange={(e) => {
                if (e.target.value && !day) set(today(), time);
                onRepeat(e.target.value || null);
              }}
            >
              <option value="">Doesn't repeat</option>
              {(Object.keys(REPEAT_LABELS) as RepeatKind[]).map((k) => (
                <option key={k} value={k}>
                  {REPEAT_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        {onRemind && (
          <label className="repeat-row">
            <Bell size={14} />
            <select
              className="select sm"
              value={remind ?? ""}
              onChange={(e) => {
                if (e.target.value !== "" && !day) set(today(), time);
                onRemind(e.target.value === "" ? null : Number(e.target.value));
              }}
            >
              <option value="">No reminder</option>
              {REMIND_OPTIONS.map(([m, label]) => (
                <option key={m} value={m}>
                  Remind me {label.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="date-quick">
          <button className="btn ghost sm" onClick={() => set(today(), time)}>
            Today
          </button>
          <button
            className="btn ghost sm"
            onClick={() => set(addDays(today(), 1), time)}
          >
            Tomorrow
          </button>
          <span className="spacer" />
          <button
            className="btn ghost sm"
            onClick={() => {
              onChange(null);
              onClose();
            }}
          >
            Clear
          </button>
        </div>
      </div>
    </Popover>
  );
}
