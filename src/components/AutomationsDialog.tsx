// "When … then …" rules for a database: e.g. "when Status becomes Done, set Finished to today",
// or "2 days before Due (a formula date works too), notify me".
import { createPortal } from "react-dom";
import { Bell, Plus, Timer as TimerIcon, Trash2, X, Zap } from "lucide-react";
import { templatesOf } from "../lib/rowTemplates.ts";
import type { Automation, AutomationAction, Property } from "../lib/types.ts";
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

      <ActionsEditor actions={a.actions} dbApi={dbApi} onChange={(actions) => onChange({ actions })} />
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

/** The "then …" steps of an automation or a button: set columns, notify, add rows, timers… */
export function ActionsEditor({
  actions,
  dbApi,
  onChange,
  first = "Then",
}: {
  actions: AutomationAction[];
  dbApi: DatabaseApi;
  onChange: (next: AutomationAction[]) => void;
  first?: string;
}) {
  const props = dbApi.schema.properties;
  const editable = props.filter((p) => !["formula", "rollup", "button", "timer"].includes(p.type));
  const timers = props.filter((p) => p.type === "timer");
  const setAction = (i: number, act: AutomationAction) => onChange(actions.map((x, j) => (j === i ? act : x)));
  return (
    <>
      {actions.map((act, i) => (
        <div className="auto-row" key={i}>
          <span className="auto-label">{i === 0 ? first : "and"}</span>
          {act.type === "notify" ? (
            <>
              <Bell size={14} className="muted" />
              <input
                className="input sm grow"
                value={act.message}
                placeholder="Notify me: {Name} is due {Due}"
                onChange={(e) => setAction(i, { ...act, message: e.target.value })}
              />
            </>
          ) : act.type === "createRow" ? (
            <CreateRowAction act={act} props={props} hostId={dbApi.db?.id ?? ""} onChange={(x) => setAction(i, x)} />
          ) : act.type === "updateRelated" ? (
            <UpdateRelatedAction act={act} props={props} onChange={(x) => setAction(i, x)} />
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
          ) : (
            <SetAction act={act} dbApi={dbApi} editable={editable} onChange={(x) => setAction(i, x)} />
          )}
          <button className="icon-btn sm" aria-label="Remove step" onClick={() => onChange(actions.filter((_, j) => j !== i))}>
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="auto-add">
        {editable.length > 0 && (
          <button className="link-btn" onClick={() => onChange([...actions, { type: "set", propId: editable[0].id, value: null }])}>
            + Set a column
          </button>
        )}
        {timers.length > 0 && (
          <button className="link-btn" onClick={() => onChange([...actions, { type: "timer", propId: timers[0].id, mode: "toggle" }])}>
            + Start/stop the clock
          </button>
        )}
        <button className="link-btn" onClick={() => onChange([...actions, { type: "notify", message: "{Name}" }])}>
          + Notify me
        </button>
        <button
          className="link-btn"
          onClick={() => {
            const db = otherDatabases()[0];
            if (!db) return alert("Make a database first.");
            const link = props.find((p) => p.type === "relation" && p.relation?.databaseId === db.id);
            onChange([...actions, { type: "createRow", databaseId: db.id, title: "", linkVia: link?.id }]);
          }}
        >
          + Add a row
        </button>
        {props.some((p) => p.type === "relation") && (
          <button
            className="link-btn"
            onClick={() => {
              const rel = props.find((p) => p.type === "relation")!;
              const target = useStore
                .getState()
                .pages[rel.relation?.databaseId ?? ""]?.schema?.properties.find((p) => p.type !== "formula" && p.type !== "rollup");
              onChange([...actions, { type: "updateRelated", relationId: rel.id, propId: target?.id ?? "", formula: '""' }]);
            }}
          >
            + Change linked rows
          </button>
        )}
      </div>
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
  onChange,
}: {
  act: Extract<AutomationAction, { type: "createRow" }>;
  props: Property[];
  hostId: string;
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
      <span>linked by</span>
      <select className="select sm" value={act.linkVia ?? ""} onChange={(e) => onChange({ ...act, linkVia: e.target.value || undefined })}>
        <option value="">(not linked)</option>
        {links.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <label className="check-label">
        <input type="checkbox" checked={act.open === true} onChange={(e) => onChange({ ...act, open: e.target.checked || undefined })} /> and open it
      </label>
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
      <input
        className="input sm grow mono"
        value={act.formula}
        placeholder='"Done"  or  today()'
        title='A formula: "Done" for a choice by name, today() for a date, true to tick a box'
        onChange={(e) => onChange({ ...act, formula: e.target.value })}
      />
    </>
  );
}
