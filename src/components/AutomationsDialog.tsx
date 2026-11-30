// "When … then …" rules for a database: e.g. "when Status becomes Done, set Finished to today",
// or "2 days before Due (a formula date works too), notify me".
import { createPortal } from "react-dom";
import { useState } from "react";
import { ArrowUp, Bell, Plus, Timer as TimerIcon, Trash2, X, Zap } from "lucide-react";
import { Popover, usePopover } from "./Popover.tsx";
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { templatesOf } from "../lib/rowTemplates.ts";
import type { Automation, AutomationAction, Filter, FilterOp, Property } from "../lib/types.ts";
import { effectiveType } from "../lib/formula.ts";
import { newId } from "../lib/templates.ts";
import { PropValue } from "./PropValue.tsx";
import type { DatabaseApi } from "./useDatabase.ts";
import { displayTitle, useStore } from "../store.ts";

const OFFSETS: [number, string][] = [
  [0, "on the day/time"],
  [-10, "10 minutes before"],
  [-60, "1 hour before"],
  [-1440, "1 day before"],
  [-2880, "2 days before"],
  [-10080, "1 week before"],
  [1440, "1 day after"],
];

const DATE_FORMULAS: [string, string][] = [
  ["today()", "Today"],
  ["now()", "Now (with time)"],
  ['dateAdd(today(), 1, "days")', "Tomorrow"],
  ['dateAdd(today(), 7, "days")', "In a week"],
];

export function AutomationsDialog({ dbApi, onClose }: { dbApi: DatabaseApi; onClose: () => void }) {
  const { schema, setSchema } = dbApi;
  const list = schema.automations ?? [];
  const props = schema.properties;
  const editable = props.filter((p) => p.type !== "formula");
  const dates = props.filter((p) => effectiveType(p) === "date");
  const status = props.find((p) => p.type === "status");
  const doneOption = status?.options?.find((o) => o.group === "done");

  const save = (next: Automation[]) => setSchema({ ...schema, automations: next });
  const change = (id: string, patch: Partial<Automation>) => save(list.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const make = (name: string, trigger: Automation["trigger"], actions: AutomationAction[]): Automation => ({
    id: newId(),
    name,
    enabled: true,
    createdAt: new Date().toISOString(),
    trigger,
    actions,
  });

  const starters: { label: string; make: () => Automation }[] = [];
  if (dates[0])
    starters.push({
      label: `Remind me 1 day before ${dates[0].name}`,
      make: () =>
        make(`Remind before ${dates[0].name}`, { type: "date", propId: dates[0].id, offsetMinutes: -1440 }, [
          { type: "notify", message: `{Name} is due {${dates[0].name}}` },
        ]),
    });
  const plainDate = dates.find((p) => p.type === "date");
  if (status && doneOption && plainDate)
    starters.push({
      label: `When ${status.name} is ${doneOption.name}, set ${plainDate.name} to today`,
      make: () =>
        make(`Record when finished`, { type: "changed", propId: status.id, to: doneOption.id }, [
          { type: "setFormula", propId: plainDate.id, formula: "today()" },
        ]),
    });
  if (status)
    starters.push({
      label: `Tell me when ${status.name} changes`,
      make: () =>
        make(`${status.name} changed`, { type: "changed", propId: status.id }, [
          { type: "notify", message: `{Name} is now {${status.name}}` },
        ]),
    });

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="dialog automations" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>
            <Zap size={18} /> Automations
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="muted small">
          Rules that run by themselves. Date rules go off while Mage is open (the desktop app keeps running in the
          background when you close its window).
        </p>

        {list.map((a) => (
          <AutomationCard
            key={a.id}
            a={a}
            dbApi={dbApi}
            props={props}
            editable={editable}
            dates={dates}
            onChange={(patch) => change(a.id, patch)}
            onDelete={() => save(list.filter((x) => x.id !== a.id))}
          />
        ))}

        <div className="starters">
          <div className="menu-hint">{list.length ? "Add another" : "Start with"}</div>
          {starters.map((s) => (
            <button key={s.label} className="starter" onClick={() => save([...list, s.make()])}>
              <Zap size={14} /> {s.label}
            </button>
          ))}
          <button
            className="starter"
            onClick={() => save([...list, make("New automation", { type: "created" }, [{ type: "notify", message: "{Name}" }])])}
          >
            <Plus size={14} /> Blank automation
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function AutomationCard({
  a,
  dbApi,
  props,
  editable,
  dates,
  onChange,
  onDelete,
}: {
  a: Automation;
  dbApi: DatabaseApi;
  props: Property[];
  editable: Property[];
  dates: Property[];
  onChange: (patch: Partial<Automation>) => void;
  onDelete: () => void;
}) {
  const t = a.trigger;
  const triggerProp = t.type !== "created" ? props.find((p) => p.id === t.propId) : undefined;

  return (
    <div className={`auto-card ${a.enabled ? "" : "off"}`}>
      <div className="auto-head">
        <input className="bare-input auto-name" value={a.name} onChange={(e) => onChange({ name: e.target.value })} />
        <label className="switch" title={a.enabled ? "On" : "Off"}>
          <input type="checkbox" checked={a.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
          <span />
        </label>
        <button className="icon-btn sm" aria-label="Delete automation" onClick={onDelete}>
          <Trash2 size={14} />
        </button>
      </div>

      <div className="auto-row">
        <span className="auto-label">When</span>
        <select
          className="select sm"
          value={t.type}
          onChange={(e) => {
            const type = e.target.value as Automation["trigger"]["type"];
            if (type === "created") onChange({ trigger: { type } });
            if (type === "changed") onChange({ trigger: { type, propId: editable[0]?.id ?? "title" } });
            if (type === "date" && dates[0]) onChange({ trigger: { type, propId: dates[0].id, offsetMinutes: 0 }, createdAt: new Date().toISOString() });
          }}
        >
          <option value="created">a row is added</option>
          <option value="changed">a column changes</option>
          <option value="date" disabled={!dates.length}>
            a date arrives
          </option>
        </select>
        {t.type === "changed" && (
          <>
            <select className="select sm" value={t.propId} onChange={(e) => onChange({ trigger: { type: "changed", propId: e.target.value } })}>
              <option value="title">Name</option>
              {editable.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select sm"
              value={t.to ?? ""}
              onChange={(e) => onChange({ trigger: { ...t, to: e.target.value || undefined } })}
            >
              <option value="">changes at all</option>
              {triggerProp?.type === "checkbox" && (
                <>
                  <option value="checked">gets ticked</option>
                  <option value="unchecked">gets unticked</option>
                </>
              )}
              {triggerProp?.options?.map((o) => (
                <option key={o.id} value={o.id}>
                  {triggerProp.type === "multi_select" ? "gets" : "becomes"} {o.name}
                </option>
              ))}
            </select>
          </>
        )}
        {t.type === "date" && (
          <>
            <select
              className="select sm"
              value={t.offsetMinutes}
              onChange={(e) => onChange({ trigger: { ...t, offsetMinutes: Number(e.target.value) } })}
            >
              {OFFSETS.map(([m, label]) => (
                <option key={m} value={m}>
                  {label}
                </option>
              ))}
            </select>
            <select className="select sm" value={t.propId} onChange={(e) => onChange({ trigger: { ...t, propId: e.target.value } })}>
              {dates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.type === "formula" ? " (formula)" : ""}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <ActionsEditor actions={a.actions} dbApi={dbApi} kinds={AUTOMATION_STEPS} onChange={(actions) => onChange({ actions })} />
      {t.type === "date" && (
        <p className="muted small auto-note">
          Dates without a time go off at your{" "}
          <a className="link" href="#/settings">
            reminder time in Settings
          </a>
          . Only dates after this rule was made set it off.
        </p>
      )}
    </div>
  );
}

/** Kinds of step, in the order the "Add a step" menu lists them. */
export type StepKind = "set" | "timer" | "createRow" | "editRows" | "updateRelated" | "open" | "insert" | "notify" | "confirm";
export const AUTOMATION_STEPS: StepKind[] = ["set", "timer", "createRow", "editRows", "updateRelated", "notify"];
export const ROW_BUTTON_STEPS: StepKind[] = ["set", "timer", "createRow", "editRows", "updateRelated", "open", "notify", "confirm"];
export const PAGE_BUTTON_STEPS: StepKind[] = ["createRow", "editRows", "open", "insert", "notify", "confirm"];

const STEP_INFO: Record<StepKind, [string, string]> = {
  set: ["Set a column", "on this row"],
  timer: ["Start or stop the clock", "a time tracking column"],
  createRow: ["Add a page", "to a database, from a template if you like"],
  editRows: ["Edit pages", "change a column in many rows at once"],
  updateRelated: ["Change linked pages", "the rows linked to this one"],
  open: ["Open a page or link", "go somewhere in Mage, or a website"],
  insert: ["Add content below", "a line of text, a to-do or a heading"],
  notify: ["Notify me", "a notification on this computer"],
  confirm: ["Ask first", '"Are you sure?" before the next steps'],
};

const kindOfStep = (a: AutomationAction): StepKind => (a.type === "setFormula" ? "set" : a.type);

/**
 * The steps of an automation or a button. "Add a step" lists what a step can do; pick one and fill
 * in its blanks. `dbApi` is the database of the row the steps run on (none for a button in a page).
 */
export function ActionsEditor({
  actions,
  dbApi,
  onChange,
  first = "Then",
  kinds = AUTOMATION_STEPS,
}: {
  actions: AutomationAction[];
  dbApi: DatabaseApi | null;
  onChange: (next: AutomationAction[]) => void;
  first?: string;
  kinds?: StepKind[];
}) {
  const addPop = usePopover();
  const props = dbApi?.schema.properties ?? [];
  const hostId = dbApi?.db?.id ?? "";
  const editable = props.filter((p) => !["formula", "rollup", "button", "timer"].includes(p.type));
  const timers = props.filter((p) => p.type === "timer");
  const relations = props.filter((p) => p.type === "relation");
  const setAction = (i: number, act: AutomationAction) => onChange(actions.map((x, j) => (j === i ? act : x)));
  const dbs = otherDatabases();
  const possible = kinds.filter((k) =>
    k === "set" ? dbApi && editable.length : k === "timer" ? timers.length : k === "updateRelated" ? relations.length : k === "createRow" || k === "editRows" ? dbs.length : true,
  );
  const make = (k: StepKind): AutomationAction => {
    switch (k) {
      case "set":
        return { type: "set", propId: editable[0].id, value: null };
      case "timer":
        return { type: "timer", propId: timers[0].id, mode: "toggle" };
      case "createRow": {
        const db = dbs.find((d) => d.id !== hostId) ?? dbs[0];
        const link = props.find((p) => p.type === "relation" && p.relation?.databaseId === db.id);
        return { type: "createRow", databaseId: db.id, title: "", linkVia: link?.id, ...(kinds.includes("open") ? { open: true } : {}) };
      }
      case "editRows": {
        const db = dbs.find((d) => d.id === hostId) ?? dbs[0];
        const target = changeable(db.schema?.properties ?? [])[0];
        return { type: "editRows", databaseId: db.id, filters: [], propId: target?.id ?? "", formula: '""' };
      }
      case "updateRelated": {
        const rel = relations[0];
        const target = changeable(useStore.getState().pages[rel.relation?.databaseId ?? ""]?.schema?.properties ?? [])[0];
        return { type: "updateRelated", relationId: rel.id, propId: target?.id ?? "", formula: '""' };
      }
      case "open":
        return { type: "open", pageId: "" };
      case "insert":
        return { type: "insert", kind: "checkListItem", text: "" };
      case "notify":
        return { type: "notify", message: dbApi ? "{Name}" : "" };
      case "confirm":
        return { type: "confirm", message: "Are you sure?" };
    }
  };
  return (
    <>
      {actions.map((act, i) => {
        if (!kinds.includes(kindOfStep(act))) return null;
        return (
          <div className="auto-row" key={i}>
            <span className="auto-label">{i === 0 ? first : "then"}</span>
            {act.type === "notify" ? (
              <>
                <Bell size={14} className="muted" />
                <span>notify me:</span>
                <input
                  className="input sm grow"
                  value={act.message}
                  placeholder={dbApi ? "Notify me: {Name} is due {Due}" : "Notify me: Time for a break ({today})"}
                  onChange={(e) => setAction(i, { ...act, message: e.target.value })}
                />
              </>
            ) : act.type === "createRow" ? (
              <CreateRowAction act={act} props={props} hostId={hostId} canOpen={kinds.includes("open")} onChange={(x) => setAction(i, x)} />
            ) : act.type === "updateRelated" ? (
              <UpdateRelatedAction act={act} props={props} onChange={(x) => setAction(i, x)} />
            ) : act.type === "editRows" ? (
              <EditRowsAction act={act} hostId={hostId} onChange={(x) => setAction(i, x)} />
            ) : act.type === "open" ? (
              <OpenAction act={act} hasThis={Boolean(dbApi)} onChange={(x) => setAction(i, x)} />
            ) : act.type === "insert" ? (
              <InsertAction act={act} onChange={(x) => setAction(i, x)} />
            ) : act.type === "confirm" ? (
              <>
                <span>ask</span>
                <input className="input sm grow" value={act.message} placeholder="Are you sure?" onChange={(e) => setAction(i, { ...act, message: e.target.value })} />
                <span className="muted small">and stop if I say no</span>
              </>
            ) : act.type === "timer" ? (
              <>
                <TimerIcon size={14} className="muted" />
                <select className="select sm" value={act.mode} onChange={(e) => setAction(i, { ...act, mode: e.target.value as typeof act.mode })}>
                  <option value="toggle">start or stop</option>
                  <option value="start">start</option>
                  <option value="stop">stop</option>
                </select>
                <span>the clock in</span>
                <select className="select sm" value={act.propId} onChange={(e) => setAction(i, { ...act, propId: e.target.value })}>
                  {timers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </>
            ) : dbApi ? (
              <SetAction act={act} dbApi={dbApi} editable={editable} onChange={(x) => setAction(i, x)} />
            ) : null}
            <span className="step-tools">
              <button className="icon-btn sm" aria-label="Move up" title="Move up" disabled={i === 0} onClick={() => onChange(move(actions, i, -1))}>
                <ArrowUp size={13} />
              </button>
              <button className="icon-btn sm" aria-label="Remove step" title="Remove step" onClick={() => onChange(actions.filter((_, j) => j !== i))}>
                <X size={13} />
              </button>
            </span>
          </div>
        );
      })}
      <div className="auto-add">
        <button className="link-btn" onClick={(e) => addPop.toggle(e.currentTarget)}>
          + Add a step
        </button>
        {addPop.anchor && (
          <Popover anchor={addPop.anchor} onClose={addPop.close} width={300}>
            {possible.map((k) => (
              <button
                key={k}
                className="menu-item"
                onClick={() => {
                  addPop.close();
                  onChange([...actions, make(k)]);
                }}
              >
                <span className="menu-label">
                  {STEP_INFO[k][0]}
                  <span className="menu-desc">{STEP_INFO[k][1]}</span>
                </span>
              </button>
            ))}
          </Popover>
        )}
      </div>
    </>
  );
}

function move<T>(list: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Columns a step can change. */
const changeable = (props: Property[]) => props.filter((p) => !["formula", "rollup", "button", "relation", "timer"].includes(p.type));

/**
 * What to set a column to, as a formula underneath: pick a choice, tick/untick, a date like
 * "Today", or type a value. "ƒ" switches to typing a formula (e.g. prop("Hours") + 1).
 */
function ValueInput({ prop, formula, onChange }: { prop: Property | undefined; formula: string; onChange: (f: string) => void }) {
  const choices = prop ? valueChoices(prop) : null;
  const literal = literalOf(formula);
  const [asFormula, setAsFormula] = useState(
    () => formula.trim() !== "" && formula.trim() !== '""' && (choices ? !choices.some(([f]) => f === formula) : literal === undefined),
  );
  if (!prop) return null;
  if (asFormula)
    return (
      <>
        <input className="input sm grow mono" value={formula} placeholder='e.g. "Done", today(), prop("Hours") + 1' onChange={(e) => onChange(e.target.value)} />
        <button className="link-btn" title="Pick a value instead" onClick={() => (setAsFormula(false), onChange('""'))}>
          value
        </button>
      </>
    );
  if (choices)
    return (
      <select
        className="select sm"
        value={choices.some(([f]) => f === formula) ? formula : '""'}
        onChange={(e) => (e.target.value === "\u0000f" ? setAsFormula(true) : onChange(e.target.value))}
      >
        {choices.map(([f, label]) => (
          <option key={f} value={f}>
            {label}
          </option>
        ))}
        <option value={"\u0000f"}>a formula…</option>
      </select>
    );
  return (
    <>
      <input
        className="input sm grow"
        type={prop.type === "number" ? "number" : "text"}
        value={literal === undefined ? "" : String(literal)}
        placeholder="(empty)"
        onChange={(e) =>
          onChange(prop.type === "number" ? (e.target.value.trim() === "" ? '""' : String(Number(e.target.value))) : JSON.stringify(e.target.value))
        }
      />
      <button className="link-btn mono" title="Use a formula instead" onClick={() => setAsFormula(true)}>
        ƒ
      </button>
    </>
  );
}

function literalOf(f: string): string | number | undefined {
  if (f.trim() === "") return "";
  try {
    const v = JSON.parse(f);
    return typeof v === "string" || typeof v === "number" ? v : undefined;
  } catch {
    return undefined;
  }
}

function valueChoices(p: Property): [string, string][] | null {
  if (p.type === "select" || p.type === "status" || p.type === "multi_select")
    return [['""', "(empty)"], ...(p.options ?? []).map((o): [string, string] => [JSON.stringify(o.name), o.name])];
  if (p.type === "checkbox")
    return [
      ["true", "ticked"],
      ["false", "not ticked"],
      [`not(prop(${JSON.stringify(p.name)}))`, "the opposite"],
    ];
  if (p.type === "date") return [['""', "(empty)"], ...DATE_FORMULAS];
  return null;
}

/** Filter conditions a step can use, by kind of column. */
function conditionOps(p: Property | undefined): [FilterOp, string][] {
  const t = p ? effectiveType(p) : "text";
  if (p?.type === "select" || p?.type === "status" || p?.type === "multi_select") return [["is", "is"], ["is_not", "is not"], ["is_empty", "is empty"]];
  if (t === "checkbox") return [["checked", "is ticked"], ["unchecked", "is not ticked"]];
  if (t === "date") return [["before", "is before today"], ["is", "is today"], ["after", "is after today"], ["is_empty", "is empty"], ["is_not_empty", "is not empty"]];
  if (t === "number") return [["is", "is"], ["before", "is less than"], ["after", "is more than"], ["is_empty", "is empty"]];
  if (p?.type === "relation" || p?.type === "files") return [["is_empty", "is empty"], ["is_not_empty", "is not empty"]];
  return [["contains", "contains"], ["is", "is"], ["is_empty", "is empty"], ["is_not_empty", "is not empty"]];
}

/** "In [Tasks] where [Status] [is] [Done] … set [Archived] to [ticked]". */
function EditRowsAction({
  act,
  hostId,
  onChange,
}: {
  act: Extract<AutomationAction, { type: "editRows" }>;
  hostId: string;
  onChange: (a: AutomationAction) => void;
}) {
  const pages = useStore((s) => s.pages);
  const props = pages[act.databaseId]?.schema?.properties ?? [];
  const targets = changeable(props);
  const target = targets.find((p) => p.id === act.propId);
  const cols = [{ id: "title", name: "Name", type: "text" } as Property, ...props.filter((p) => p.type !== "button")];
  const setFilter = (i: number, f: Filter) => onChange({ ...act, filters: act.filters.map((x, j) => (j === i ? f : x)) });
  return (
    <>
      <span>in</span>
      <select
        className="select sm"
        value={act.databaseId}
        onChange={(e) => {
          const next = changeable(pages[e.target.value]?.schema?.properties ?? [])[0];
          onChange({ ...act, databaseId: e.target.value, filters: [], propId: next?.id ?? "", formula: '""' });
        }}
      >
        {otherDatabases().map((d) => (
          <option key={d.id} value={d.id}>
            {displayTitle(d)}
            {d.id === hostId ? " (this database)" : ""}
          </option>
        ))}
      </select>
      {act.filters.length === 0 && <span>, every page</span>}
      {act.filters.map((f, i) => {
        const p = cols.find((c) => c.id === f.propertyId);
        const ops = conditionOps(p);
        const needsValue = !["is_empty", "is_not_empty", "checked", "unchecked"].includes(f.op) && !(effectiveTypeOf(p) === "date");
        return (
          <span className="step-cond" key={f.id}>
            <span>{i === 0 ? "where" : "and"}</span>
            <select
              className="select sm"
              value={f.propertyId}
              onChange={(e) => setFilter(i, { ...f, propertyId: e.target.value, op: conditionOps(cols.find((c) => c.id === e.target.value))[0][0], value: "" })}
            >
              {cols.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="select sm"
              value={f.op}
              onChange={(e) => {
                const op = e.target.value as FilterOp;
                setFilter(i, { ...f, op, value: effectiveTypeOf(p) === "date" && ["before", "after", "is"].includes(op) ? "today" : f.value });
              }}
            >
              {ops.map(([op, label]) => (
                <option key={op} value={op}>
                  {label}
                </option>
              ))}
            </select>
            {needsValue &&
              (p?.options ? (
                <select className="select sm" value={f.value ?? ""} onChange={(e) => setFilter(i, { ...f, value: e.target.value })}>
                  <option value="">choose…</option>
                  {p.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="input sm" value={f.value ?? ""} onChange={(e) => setFilter(i, { ...f, value: e.target.value })} />
              ))}
            <button className="icon-btn sm" aria-label="Remove condition" onClick={() => onChange({ ...act, filters: act.filters.filter((_, j) => j !== i) })}>
              <X size={12} />
            </button>
          </span>
        );
      })}
      <button
        className="link-btn"
        onClick={() =>
          onChange({ ...act, filters: [...act.filters, { id: newId(), propertyId: cols[1]?.id ?? "title", op: conditionOps(cols[1] ?? cols[0])[0][0], value: "" }] })
        }
      >
        {act.filters.length ? "+ and" : "+ only where…"}
      </button>
      <span>set</span>
      <select className="select sm" value={act.propId} onChange={(e) => onChange({ ...act, propId: e.target.value, formula: '""' })}>
        {targets.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <span>to</span>
      <ValueInput key={act.propId} prop={target} formula={act.formula} onChange={(formula) => onChange({ ...act, formula })} />
    </>
  );
}

/** "Open [a page: Weekly plan]" or "open [a link: https://…]". */
function OpenAction({ act, hasThis, onChange }: { act: Extract<AutomationAction, { type: "open" }>; hasThis: boolean; onChange: (a: AutomationAction) => void }) {
  const pages = useStore((s) => s.pages);
  const isLink = act.url !== undefined;
  const choices = Object.values(pages)
    .filter((p) => !p.trashedAt && !isTemplateRow(p) && !(p.parentId && pages[p.parentId]?.kind === "database"))
    .sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)));
  return (
    <>
      <span>open</span>
      <select className="select sm" value={isLink ? "link" : "page"} onChange={(e) => onChange(e.target.value === "link" ? { type: "open", url: "" } : { type: "open", pageId: "" })}>
        <option value="page">a page</option>
        <option value="link">a link</option>
      </select>
      {isLink ? (
        <input className="input sm grow" value={act.url} placeholder="https://…" onChange={(e) => onChange({ type: "open", url: e.target.value })} />
      ) : (
        <select className="select sm grow" value={act.pageId ?? ""} onChange={(e) => onChange({ type: "open", pageId: e.target.value })}>
          <option value="" disabled>
            choose a page…
          </option>
          {hasThis && <option value="@this">this row's page</option>}
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {displayTitle(p)}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

/** "Add [a to-do] [Water the plants ({today})] below the button". */
function InsertAction({ act, onChange }: { act: Extract<AutomationAction, { type: "insert" }>; onChange: (a: AutomationAction) => void }) {
  return (
    <>
      <span>add</span>
      <select className="select sm" value={act.kind} onChange={(e) => onChange({ ...act, kind: e.target.value as typeof act.kind })}>
        <option value="checkListItem">a to-do</option>
        <option value="bulletListItem">a bullet</option>
        <option value="paragraph">a line of text</option>
        <option value="heading">a heading</option>
      </select>
      <input className="input sm grow" value={act.text} placeholder="e.g. {today}: " title="{today} becomes the date, {now} the time" onChange={(e) => onChange({ ...act, text: e.target.value })} />
      <span>below the button</span>
    </>
  );
}

function SetAction({
  act,
  dbApi,
  editable,
  onChange,
}: {
  act: Extract<AutomationAction, { type: "set" | "setFormula" }>;
  dbApi: DatabaseApi;
  editable: Property[];
  onChange: (a: AutomationAction) => void;
}) {
  const prop = editable.find((p) => p.id === act.propId) ?? editable[0];
  if (!prop) return null;
  return (
    <>
      <span>set</span>
      <select
        className="select sm"
        value={prop.id}
        onChange={(e) => onChange({ type: "set", propId: e.target.value, value: null })}
      >
        {editable.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <span>to</span>
      <select
        className="select sm"
        value={act.type === "set" ? "value" : (DATE_FORMULAS.find(([f]) => f === act.formula)?.[0] ?? "formula")}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "value") onChange({ type: "set", propId: prop.id, value: null });
          else onChange({ type: "setFormula", propId: prop.id, formula: v === "formula" ? (act.type === "setFormula" ? act.formula : "") : v });
        }}
      >
        <option value="value">a value…</option>
        {prop.type === "date" &&
          DATE_FORMULAS.map(([f, label]) => (
            <option key={f} value={f}>
              {label}
            </option>
          ))}
        <option value="formula">a formula…</option>
      </select>
      {act.type === "set" ? (
        <div className="auto-value">
          <PropValue
            prop={prop}
            value={act.value}
            variant="panel"
            onChange={(value) => onChange({ ...act, value })}
            onAddOption={(name) => dbApi.addOption(prop.id, name)}
          />
        </div>
      ) : (
        !DATE_FORMULAS.some(([f]) => f === act.formula) && (
          <input
            className="input sm grow mono"
            value={act.formula}
            placeholder='e.g. dateAdd(prop("Due"), 7, "days")'
            onChange={(e) => onChange({ ...act, formula: e.target.value })}
          />
        )
      )}
    </>
  );
}

const otherDatabases = () =>
  Object.values(useStore.getState().pages).filter((p) => p.kind === "database" && !p.trashedAt && p.schema && !p.schema.sources);

/** "Add a row to [database] named [Review {Name}], linked through [relation]". */
function CreateRowAction({
  act,
  props,
  hostId,
  canOpen,
  onChange,
}: {
  act: Extract<AutomationAction, { type: "createRow" }>;
  props: Property[];
  hostId: string;
  canOpen: boolean;
  onChange: (a: AutomationAction) => void;
}) {
  const links = props.filter((p) => p.type === "relation" && p.relation?.databaseId === act.databaseId);
  const templates = templatesOf(useStore.getState().pages, act.databaseId);
  return (
    <>
      <span>add a row to</span>
      <select
        className="select sm"
        value={act.databaseId}
        onChange={(e) => {
          const link = props.find((p) => p.type === "relation" && p.relation?.databaseId === e.target.value);
          onChange({ ...act, databaseId: e.target.value, linkVia: link?.id, templateId: undefined });
        }}
      >
        {otherDatabases().map((d) => (
          <option key={d.id} value={d.id}>
            {displayTitle(d)}
            {d.id === hostId ? " (this database)" : ""}
          </option>
        ))}
      </select>
      {templates.length > 0 && (
        <>
          <span>from</span>
          <select className="select sm" value={act.templateId ?? ""} onChange={(e) => onChange({ ...act, templateId: e.target.value || undefined })}>
            <option value="">a blank page</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                template: {displayTitle(t)}
              </option>
            ))}
          </select>
        </>
      )}
      <span>named</span>
      <input
        className="input sm grow"
        value={act.title}
        placeholder={act.templateId ? "(the template's name)" : "{Name}"}
        onChange={(e) => onChange({ ...act, title: e.target.value })}
      />
      {links.length > 0 && (
        <>
          <span>linked by</span>
          <select className="select sm" value={act.linkVia ?? ""} onChange={(e) => onChange({ ...act, linkVia: e.target.value || undefined })}>
            <option value="">(not linked)</option>
            {links.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </>
      )}
      {canOpen && (
        <label className="check-label">
          <input type="checkbox" checked={act.open === true} onChange={(e) => onChange({ ...act, open: e.target.checked || undefined })} /> and open it
        </label>
      )}
      {templates.length === 0 && act.databaseId && (
        <span className="step-hint">
          To start new pages from a template, first make one: open {displayTitle(useStore.getState().pages[act.databaseId])}, click
          ▾ next to its New button, then New template. It then shows up here.
        </span>
      )}
    </>
  );
}

/** "In every row linked by [Tasks], set [Status] to [formula]". */
function UpdateRelatedAction({
  act,
  props,
  onChange,
}: {
  act: Extract<AutomationAction, { type: "updateRelated" }>;
  props: Property[];
  onChange: (a: AutomationAction) => void;
}) {
  const relations = props.filter((p) => p.type === "relation");
  const rel = relations.find((p) => p.id === act.relationId) ?? relations[0];
  const targetProps =
    useStore.getState().pages[rel?.relation?.databaseId ?? ""]?.schema?.properties.filter(
      (p) => p.type !== "formula" && p.type !== "rollup",
    ) ?? [];
  return (
    <>
      <span>in every row linked by</span>
      <select className="select sm" value={rel?.id ?? ""} onChange={(e) => onChange({ ...act, relationId: e.target.value })}>
        {relations.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <span>set</span>
      <select className="select sm" value={act.propId} onChange={(e) => onChange({ ...act, propId: e.target.value })}>
        {targetProps.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <span>to</span>
      <ValueInput key={act.propId} prop={targetProps.find((p) => p.id === act.propId)} formula={act.formula} onChange={(formula) => onChange({ ...act, formula })} />
    </>
  );
}

const effectiveTypeOf = (p: Property | undefined) => (p ? effectiveType(p) : "text");
