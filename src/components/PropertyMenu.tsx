// The menu for one database column: rename, change type, edit choices, hide, delete.
import { useState } from "react";
import { EyeOff, Trash2, X, Plus } from "lucide-react";
import type { Property, PropertyType, SelectOption, StatusGroup } from "../lib/types.ts";
import { TYPE_LABELS, changeType, hasOptions, nextColor, removeProperty, updateProperty } from "../lib/schemaOps.ts";
import { newId } from "../lib/templates.ts";
import { useStore } from "../store.ts";
import { Popover, usePopover } from "./Popover.tsx";
import { FUNCTIONS, FormulaError, run, toText } from "../lib/formula.ts";
import { ColorPicker, ColorSwatch, myColors } from "./ColorPicker.tsx";
import { PropIcon } from "./PropIcon.tsx";
import type { DatabaseApi } from "./useDatabase.ts";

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
    setSchema(updateProperty(schema, prop.id, next));
    const store = useStore.getState();
    for (const [rowId, v] of values) {
      const row = store.pages[rowId];
      if (row) store.update(rowId, { props: { ...row.props, [prop.id]: v } });
    }
  };

  return (
    <Popover anchor={anchor} onClose={onClose} width={280}>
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
              setSchema(removeProperty(schema, prop.id));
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
