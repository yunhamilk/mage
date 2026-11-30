// The menu for one database column: rename, change type, edit choices, hide, delete.
import { useState } from "react";
import { EyeOff, Trash2, X, Plus } from "lucide-react";
import type { Property, PropertyType, SelectOption, StatusGroup } from "../lib/types.ts";
import { TYPE_LABELS, changeType, hasOptions, nextColor, removeProperty, updateProperty } from "../lib/schemaOps.ts";
import { newId } from "../lib/templates.ts";
import { useStore } from "../store.ts";
import { Popover, usePopover } from "./Popover.tsx";
import { FUNCTIONS, FormulaError, run, toText } from "../lib/formula.ts";
import { ROLLUP_LABELS } from "../lib/compute.ts";
import type { RollupFn } from "../lib/types.ts";
import { displayTitle } from "../store.ts";
import { ColorPicker, ColorSwatch, myColors } from "./ColorPicker.tsx";
import { PropIcon } from "./PropIcon.tsx";
import type { DatabaseApi } from "./useDatabase.ts";
import { ActionsEditor, ROW_BUTTON_STEPS } from "./AutomationsDialog.tsx";

const GROUP_LABELS: Record<StatusGroup, string> = {
  todo: "To-do",
  in_progress: "In progress",
  done: "Complete",
};

export function PropertyMenu({
  anchor,
  onClose,
  prop,
  dbApi,
  onHide,
}: {
  anchor: HTMLElement;
  onClose: () => void;
  prop: Property;
  dbApi: DatabaseApi;
  onHide?: () => void;
}) {
  const { schema, rows, setSchema } = dbApi;
  const [name, setName] = useState(prop.name);
  const update = (patch: Partial<Property>) => setSchema(updateProperty(schema, prop.id, patch));
  const options = prop.options ?? [];
  const setOptions = (next: SelectOption[]) => update({ options: next });

  const switchType = (type: PropertyType) => {
    if (type === prop.type) return;
    const { prop: next, values } = changeType(prop, type, rows);
    // A column still called by its type ("Text 2") takes the new type's name ("Files & media").
    const auto = new RegExp(`^${TYPE_LABELS[prop.type].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\d+)?$`);
    if (auto.test(prop.name.trim())) {
      const base = TYPE_LABELS[type];
      let fresh = base;
      for (let i = 2; schema.properties.some((p) => p.id !== prop.id && p.name === fresh); i++) fresh = `${base} ${i}`;
      next.name = fresh;
      setName(fresh);
    }
    // Sensible starting points: a relation links to the first other database; a rollup counts.
    const dbId = dbApi.db?.id ?? "";
    if (type === "relation") {
      const other = Object.values(useStore.getState().pages).find((p) => p.kind === "database" && !p.trashedAt && p.id !== dbId && !p.schema?.sources);
      next.relation = { databaseId: other?.id ?? dbId };
    }
    if (type === "rollup") {
      const rel = schema.properties.find((p) => p.type === "relation");
      next.rollup = { relationId: rel?.id ?? "", propertyId: "title", fn: "count" };
    }
    if (type === "button") {
      // A handy start: a button that starts/stops the first time tracking clock.
      const timer = schema.properties.find((p) => p.type === "timer");
      next.button = { label: timer ? "Start / stop" : next.name, actions: timer ? [{ type: "timer", propId: timer.id, mode: "toggle" }] : [] };
    }
    if (prop.type === "relation" && prop.relation?.reverseId) setTwoWay(prop, false);
    setSchema(updateProperty(useStore.getState().pages[dbId]?.schema ?? schema, prop.id, next));
    const store = useStore.getState();
    for (const [rowId, v] of values) {
      const row = store.pages[rowId];
      if (row) store.update(rowId, { props: { ...row.props, [prop.id]: v } });
    }
  };

  return (
    <Popover anchor={anchor} onClose={onClose} width={prop.type === "button" ? 480 : 280} className={prop.type === "button" ? "tall" : undefined}>
      <div className="prop-menu">
        <input
          autoFocus
          className="input"
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setName(e.target.value);
            update({ name: e.target.value });
          }}
          onKeyDown={(e) => e.key === "Enter" && onClose()}
        />
        <div className="menu-hint">Type</div>
        <div className="type-grid">
          {(Object.keys(TYPE_LABELS) as PropertyType[]).map((t) => (
            <button
              key={t}
              className={`type-btn ${t === prop.type ? "active" : ""}`}
              onClick={() => switchType(t)}
            >
              <PropIcon type={t} />
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>

        {prop.type === "formula" && <FormulaEditor prop={prop} dbApi={dbApi} onChange={(formula) => update({ formula })} />}
        {prop.type === "relation" && <RelationSettings prop={prop} dbApi={dbApi} />}
        {prop.type === "rollup" && <RollupSettings prop={prop} dbApi={dbApi} onChange={(rollup) => update({ rollup })} />}
        {prop.type === "button" && <ButtonSettings prop={prop} dbApi={dbApi} onChange={(button) => update({ button })} />}
        {prop.type === "files" && <p className="muted small menu-note">Photos, scans, PDFs or any file. They're kept in your notebook folder, so backups and sync include them.</p>}

        {hasOptions(prop.type) && (
          <>
            <div className="menu-hint">Options</div>
            <div className="option-editor">
              {options.map((o) => (
                <OptionRow
                  key={o.id}
                  option={o}
                  status={prop.type === "status"}
                  onChange={(patch) =>
                    setOptions(options.map((x) => (x.id === o.id ? { ...x, ...patch } : x)))
                  }
                  onDelete={() => setOptions(options.filter((x) => x.id !== o.id))}
                />
              ))}
              <button
                className="menu-item"
                onClick={() =>
                  setOptions([
                    ...options,
                    {
                      id: newId(),
                      name: `Option ${options.length + 1}`,
                      color: nextColor(options, myColors().map((c) => c.color)),
                      ...(prop.type === "status" ? { group: "todo" as const } : {}),
                    },
                  ])
                }
              >
                <span className="menu-icon">
                  <Plus size={14} />
                </span>
                <span className="menu-label">Add an option</span>
              </button>
            </div>
          </>
        )}

        <div className="menu-sep" />
        {onHide && (
          <button className="menu-item" onClick={() => (onHide(), onClose())}>
            <span className="menu-icon">
              <EyeOff size={14} />
            </span>
            <span className="menu-label">Hide in this view</span>
          </button>
        )}
        <button
          className="menu-item danger"
          onClick={() => {
            if (confirm(`Delete the "${prop.name}" property? Its values will be lost.`)) {
              if (prop.type === "relation" && prop.relation?.reverseId) setTwoWay(prop, false, dbApi.db?.id);
              // The columns as they are now (the line above may have changed the other side), with
              // the views shown here (a linked database has its own).
              const fresh = useStore.getState().pages[dbApi.db?.id ?? ""]?.schema ?? schema;
              setSchema(removeProperty({ ...fresh, views: schema.views }, prop.id));
              onClose();
            }
          }}
        >
          <span className="menu-icon">
            <Trash2 size={14} />
          </span>
          <span className="menu-label">Delete property</span>
        </button>
      </div>
    </Popover>
  );
}

function OptionRow({
  option,
  status,
  onChange,
  onDelete,
}: {
  option: SelectOption;
  status: boolean;
  onChange: (p: Partial<SelectOption>) => void;
  onDelete: () => void;
}) {
  const colorPop = usePopover();
  return (
    <div className="option-row">
      <button className="swatch-btn" title="Color" onClick={(e) => colorPop.toggle(e.currentTarget)}>
        <ColorSwatch color={option.color} />
      </button>
      {colorPop.anchor && (
        <ColorPicker
          anchor={colorPop.anchor}
          value={option.color}
          onPick={(color) => onChange({ color })}
          onClose={colorPop.close}
        />
      )}
      <input
        className="bare-input"
        value={option.name}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      {status && (
        <select
          className="group-select"
          value={option.group ?? "todo"}
          onChange={(e) => onChange({ group: e.target.value as StatusGroup })}
          title="Counts as"
        >
          {(Object.keys(GROUP_LABELS) as StatusGroup[]).map((g) => (
            <option key={g} value={g}>
              {GROUP_LABELS[g]}
            </option>
          ))}
        </select>
      )}
      <button className="icon-btn" onClick={onDelete} aria-label="Delete option">
        <X size={13} />
      </button>
    </div>
  );
}

/** A button column: its text, and the steps it runs on its row when clicked. */
function ButtonSettings({
  prop,
  dbApi,
  onChange,
}: {
  prop: Property;
  dbApi: DatabaseApi;
  onChange: (button: NonNullable<Property["button"]>) => void;
}) {
  const cfg = prop.button ?? { label: prop.name, actions: [] };
  return (
    <div className="button-settings">
      <div className="menu-hint">Button text</div>
      <input className="input sm" value={cfg.label} placeholder={prop.name} onChange={(e) => onChange({ ...cfg, label: e.target.value })} />
      <div className="menu-hint">When clicked</div>
      <ActionsEditor actions={cfg.actions} dbApi={dbApi} first="First" kinds={ROW_BUTTON_STEPS} onChange={(actions) => onChange({ ...cfg, actions })} />
      {!cfg.actions.length && (
        <p className="muted small">
          Add as many steps as you like: set columns, start or stop the clock, add or edit pages, open a page or link, notify you,
          or ask "Are you sure?" first.
        </p>
      )}
    </div>
  );
}

/** Type a formula; see its result for the first row (or what's wrong) as you type. */
function FormulaEditor({
  prop,
  dbApi,
  onChange,
}: {
  prop: Property;
  dbApi: DatabaseApi;
  onChange: (formula: string) => void;
}) {
  const [draft, setDraft] = useState(prop.formula ?? "");
  const [help, setHelp] = useState(false);
  const sample = dbApi.rows[0];
  let preview: { ok: boolean; text: string } | null = null;
  if (draft.trim()) {
    try {
      const v = sample ? run(draft, { row: sample, schema: { ...dbApi.schema, properties: dbApi.schema.properties.map((p) => (p.id === prop.id ? { ...p, formula: draft } : p)) } }) : null;
      preview = { ok: true, text: sample ? `${sample.title || "Untitled"}: ${toText(v) || "(empty)"}` : "Add a row to see a result" };
    } catch (e) {
      preview = { ok: false, text: e instanceof FormulaError ? e.message : String(e) };
    }
  }
  const columns = dbApi.schema.properties.filter((p) => p.id !== prop.id);
  return (
    <div className="formula-editor">
      <div className="menu-hint">Formula</div>
      <textarea
        className="input formula-input"
        rows={3}
        spellCheck={false}
        placeholder={'e.g. dateAdd(prop("Due"), -3, "days")'}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(e.target.value);
        }}
      />
      {preview && <div className={`formula-preview ${preview.ok ? "" : "error"}`}>{preview.text}</div>}
      <div className="formula-chips">
        {columns.slice(0, 12).map((p) => (
          <button
            key={p.id}
            className="formula-chip"
            onClick={() => {
              const next = `${draft}prop("${p.name}")`;
              setDraft(next);
              onChange(next);
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      <button className="link-btn" onClick={() => setHelp((h) => !h)}>
        {help ? "Hide" : "Show"} functions
      </button>
      {help && (
        <ul className="formula-help">
          {FUNCTIONS.map(([sig, what]) => (
            <li key={sig}>
              <code>{sig}</code> {what}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Turns the matching column in the linked database on or off ("two-way"): with it, linking a task to
 * a project also lists the task on the project.
 */
function setTwoWay(prop: Property, on: boolean, hostDbId?: string) {
  const store = useStore.getState();
  const targetId = prop.relation?.databaseId;
  const target = targetId ? store.pages[targetId] : null;
  const hostId = hostDbId ?? Object.values(store.pages).find((p) => p.schema?.properties.some((x) => x.id === prop.id))?.id;
  if (!target?.schema || !hostId) return;
  const host = store.pages[hostId];
  if (on) {
    const reverse: Property = {
      id: newId(),
      name: targetId === hostId ? `${prop.name} (back)` : displayTitle(host),
      type: "relation",
      relation: { databaseId: hostId, reverseId: prop.id },
    };
    const withLink = (s: NonNullable<typeof target.schema>) =>
      s.properties.map((p) => (p.id === prop.id ? { ...p, relation: { databaseId: targetId!, reverseId: reverse.id } } : p));
    if (targetId === hostId) {
      store.update(hostId, { schema: { ...host.schema!, properties: [...withLink(host.schema!), reverse] } });
    } else {
      store.update(targetId!, { schema: { ...target.schema, properties: [...target.schema.properties, reverse] } });
      store.update(hostId, { schema: { ...host.schema!, properties: withLink(host.schema!) } });
    }
    // Fill the new column from the links that already exist.
    const pages = useStore.getState().pages;
    const back = new Map<string, string[]>();
    for (const r of Object.values(pages)) {
      if (r.parentId !== hostId) continue;
      const ids = r.props[prop.id];
      if (Array.isArray(ids)) for (const id of ids) back.set(id, [...(back.get(id) ?? []), r.id]);
    }
    for (const [id, from] of back) {
      const t = useStore.getState().pages[id];
      if (t) useStore.getState().update(id, { props: { ...t.props, [reverse.id]: from } });
    }
  } else {
    const reverseId = prop.relation?.reverseId;
    const fresh = useStore.getState().pages;
    const t = fresh[targetId!];
    if (t?.schema) store.update(targetId!, { schema: { ...t.schema, properties: t.schema.properties.filter((p) => p.id !== reverseId) } });
    const h = useStore.getState().pages[hostId];
    if (h?.schema)
      store.update(hostId, {
        schema: { ...h.schema, properties: h.schema.properties.map((p) => (p.id === prop.id ? { ...p, relation: { databaseId: targetId! } } : p)) },
      });
  }
}

function RelationSettings({ prop, dbApi }: { prop: Property; dbApi: DatabaseApi }) {
  const pages = useStore((s) => s.pages);
  const dbs = Object.values(pages).filter((p) => p.kind === "database" && !p.trashedAt && !p.schema?.sources);
  const hostId = dbApi.db?.id ?? "";
  const twoWay = Boolean(prop.relation?.reverseId);
  return (
    <div className="relation-settings">
      <div className="menu-hint">Links to rows in</div>
      <select
        className="select sm"
        value={prop.relation?.databaseId ?? ""}
        onChange={(e) => {
          if (twoWay) setTwoWay(prop, false, hostId);
          const h = useStore.getState().pages[hostId];
          useStore.getState().update(hostId, {
            schema: updateProperty(h.schema!, prop.id, { relation: { databaseId: e.target.value } }),
          });
          // Old links pointed at the other database; clear them.
          for (const r of Object.values(useStore.getState().pages))
            if (r.parentId === hostId && Array.isArray(r.props[prop.id])) useStore.getState().update(r.id, { props: { ...r.props, [prop.id]: [] } });
        }}
      >
        {dbs.map((d) => (
          <option key={d.id} value={d.id}>
            {displayTitle(d)}
            {d.id === hostId ? " (this database)" : ""}
          </option>
        ))}
      </select>
      <label className="row-toggle pad">
        <input type="checkbox" checked={twoWay} onChange={(e) => setTwoWay(prop, e.target.checked, hostId)} />
        Show on {prop.relation?.databaseId === hostId ? "the linked rows" : displayTitle(pages[prop.relation?.databaseId ?? ""])} too
      </label>
      {prop.relation?.databaseId === hostId && (
        <p className="menu-desc pad">Linking a database to itself makes sub-tasks or "blocked by" links.</p>
      )}
    </div>
  );
}

function RollupSettings({
  prop,
  dbApi,
  onChange,
}: {
  prop: Property;
  dbApi: DatabaseApi;
  onChange: (r: NonNullable<Property["rollup"]>) => void;
}) {
  const pages = useStore((s) => s.pages);
  const relations = dbApi.schema.properties.filter((p) => p.type === "relation");
  const cfg = prop.rollup ?? { relationId: relations[0]?.id ?? "", propertyId: "title", fn: "count" as RollupFn };
  const rel = relations.find((p) => p.id === cfg.relationId);
  const targetProps = pages[rel?.relation?.databaseId ?? ""]?.schema?.properties ?? [];
  if (!relations.length) return <p className="menu-desc pad">Add a Relation column first; a rollup looks through it.</p>;
  return (
    <div className="relation-settings">
      <label className="opt-row">
        <span>Through</span>
        <select className="select sm" value={cfg.relationId} onChange={(e) => onChange({ ...cfg, relationId: e.target.value, propertyId: "title" })}>
          {relations.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="opt-row">
        <span>Look at</span>
        <select className="select sm" value={cfg.propertyId} onChange={(e) => onChange({ ...cfg, propertyId: e.target.value })}>
          <option value="title">Name</option>
          {targetProps.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.type === "rollup" ? " (rollup)" : p.type === "formula" ? " (formula)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="opt-row">
        <span>Show</span>
        <select className="select sm" value={cfg.fn} onChange={(e) => onChange({ ...cfg, fn: e.target.value as RollupFn })}>
          {(Object.keys(ROLLUP_LABELS) as RollupFn[]).map((fn) => (
            <option key={fn} value={fn}>
              {ROLLUP_LABELS[fn]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
