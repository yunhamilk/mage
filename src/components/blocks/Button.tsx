// A button in any page: one click adds a page to a database, from one of its templates if you like
// (e.g. "New meeting notes" or "Today's journal"), and opens it.
import { useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { MousePointerClick, Settings2 } from "lucide-react";
import { displayTitle, useStore } from "../../store.ts";
import { templatesOf } from "../../lib/rowTemplates.ts";
import { createRowIn } from "../useDatabase.ts";
import { taskDatabases } from "./Task.tsx";
import { Popover, usePopover } from "../Popover.tsx";

interface ButtonProps {
  label: string;
  databaseId: string;
  templateId: string;
  title: string;
  open: boolean;
}

function ButtonView({ cfg, editable, onChange }: { cfg: ButtonProps; editable: boolean; onChange: (p: Partial<ButtonProps>) => void }) {
  const pages = useStore((s) => s.pages);
  const pop = usePopover();
  const [setup, setSetup] = useState(!cfg.databaseId);
  const db = pages[cfg.databaseId];
  const ready = db && !db.trashedAt && db.schema;
  const run = () => {
    if (!ready) return setSetup(true);
    const made = createRowIn(db.id, {}, cfg.title.trim(), cfg.templateId || null);
    if (cfg.open) window.location.hash = `/p/${made.id}`;
  };
  const settings = <ButtonSettings cfg={cfg} onChange={onChange} onDone={() => (setSetup(false), pop.close())} />;
  if (setup && editable) return <div className="button-block setup" contentEditable={false}>{settings}</div>;
  return (
    <div className="button-block" contentEditable={false}>
      <button className="page-button" onClick={run} title={ready ? `Adds a page to ${displayTitle(db)}` : "Choose what this button does"}>
        <MousePointerClick size={14} /> {cfg.label || "Button"}
      </button>
      {editable && (
        <button className="icon-btn sm button-gear" aria-label="Button settings" onClick={(e) => pop.toggle(e.currentTarget)}>
          <Settings2 size={14} />
        </button>
      )}
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={340}>
          {settings}
        </Popover>
      )}
    </div>
  );
}

function ButtonSettings({ cfg, onChange, onDone }: { cfg: ButtonProps; onChange: (p: Partial<ButtonProps>) => void; onDone: () => void }) {
  const pages = useStore((s) => s.pages);
  const dbs = taskDatabases(pages);
  const templates = cfg.databaseId ? templatesOf(pages, cfg.databaseId) : [];
  return (
    <div className="button-setup">
      <div className="menu-hint">Button text</div>
      <input className="input sm" value={cfg.label} placeholder="e.g. New meeting notes" onChange={(e) => onChange({ label: e.target.value })} />
      <div className="menu-hint">When clicked, add a page to</div>
      {dbs.length ? (
        <select className="select sm" value={cfg.databaseId} onChange={(e) => onChange({ databaseId: e.target.value, templateId: "" })}>
          <option value="" disabled>
            Choose a database…
          </option>
          {dbs.map((d) => (
            <option key={d.id} value={d.id}>
              {displayTitle(d)}
            </option>
          ))}
        </select>
      ) : (
        <p className="muted small">Make a database first (+ → To-do list).</p>
      )}
      {templates.length > 0 && (
        <>
          <div className="menu-hint">Starting from</div>
          <select className="select sm" value={cfg.templateId} onChange={(e) => onChange({ templateId: e.target.value })}>
            <option value="">A blank page</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {displayTitle(t)}
              </option>
            ))}
          </select>
        </>
      )}
      {cfg.databaseId && !templates.length && (
        <p className="muted small">Tip: make a template with that database's New ▾ menu to start pages with ready-made content.</p>
      )}
      <div className="menu-hint">Name of the new page</div>
      <input
        className="input sm"
        value={cfg.title}
        placeholder={cfg.templateId ? "The template's name" : "Untitled"}
        title="Use {today} for today's date"
        onChange={(e) => onChange({ title: e.target.value })}
      />
      <label className="check-label">
        <input type="checkbox" checked={cfg.open} onChange={(e) => onChange({ open: e.target.checked })} /> Open the new page
      </label>
      <div className="button-setup-foot">
        <button className="btn primary sm" disabled={!cfg.databaseId} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

export const ButtonBlock = createReactBlockSpec(
  {
    type: "button",
    propSchema: {
      label: { default: "" },
      databaseId: { default: "" },
      templateId: { default: "" },
      title: { default: "" },
      open: { default: true },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <ButtonView
        cfg={block.props as ButtonProps}
        editable={editor.isEditable}
        onChange={(p) => editor.updateBlock(block, { props: p })}
      />
    ),
  },
);
