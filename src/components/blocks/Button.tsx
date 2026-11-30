// A button in any page. When clicked, it runs the steps you give it, in order: add a page to a
// database (from a template), edit pages, open a page or link, add a to-do under the button,
// notify you, ask "Are you sure?" first… In a database row's page it can also change that row.
import { useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { MousePointerClick, Settings2 } from "lucide-react";
import { runSteps, useStore } from "../../store.ts";
import type { AutomationAction } from "../../lib/types.ts";
import { useDatabase } from "../useDatabase.ts";
import { editorPage } from "../editorPage.ts";
import { Popover, usePopover } from "../Popover.tsx";
import { ActionsEditor, PAGE_BUTTON_STEPS, ROW_BUTTON_STEPS } from "../AutomationsDialog.tsx";

type InsertKind = "paragraph" | "checkListItem" | "bulletListItem" | "heading";

/** The steps saved in the block (older buttons kept one "add a page" step in separate settings). */
function stepsOf(p: Record<string, unknown>): AutomationAction[] {
  try {
    const list = JSON.parse(String(p.steps || "[]"));
    if (Array.isArray(list) && list.length) return list as AutomationAction[];
  } catch {
    /* fall through */
  }
  if (p.databaseId)
    return [
      { type: "createRow", databaseId: String(p.databaseId), templateId: String(p.templateId || "") || undefined, title: String(p.title || ""), open: p.open !== false },
    ];
  return [];
}

function ButtonView({
  label,
  steps,
  pageId,
  editable,
  onChange,
  insert,
}: {
  label: string;
  steps: AutomationAction[];
  pageId: string | null;
  editable: boolean;
  onChange: (label: string, steps: AutomationAction[]) => void;
  insert: (kind: InsertKind, text: string) => void;
}) {
  const pages = useStore((s) => s.pages);
  const page = pageId ? pages[pageId] : undefined;
  // In a database row's page, the button can also change that row ("set a column", the clock…).
  const rowDb = page?.parentId && pages[page.parentId]?.kind === "database" ? page.parentId : "";
  const dbApi = useDatabase(rowDb);
  const pop = usePopover();
  const [setup, setSetup] = useState(!steps.length && !label);
  const run = () => {
    if (!steps.length) return setSetup(true);
    runSteps(steps, rowDb ? pageId : null, { pageId: pageId ?? undefined, insert }, label);
  };
  const settings = (
    <div className="button-setup">
      <div className="menu-hint">Button text</div>
      <input className="input sm" value={label} placeholder="e.g. New meeting notes" onChange={(e) => onChange(e.target.value, steps)} />
      <div className="menu-hint">When clicked</div>
      <ActionsEditor
        actions={steps}
        dbApi={rowDb ? dbApi : null}
        first="First"
        kinds={rowDb ? [...ROW_BUTTON_STEPS, "insert"] : PAGE_BUTTON_STEPS}
        onChange={(next) => onChange(label, next)}
      />
      {!steps.length && (
        <p className="muted small">
          Add steps, in order: add a page to a database (from a template), edit pages, open a page or link, add a to-do below
          the button, notify you, or ask "Are you sure?" first.
        </p>
      )}
      <div className="button-setup-foot">
        <button className="btn primary sm" onClick={() => (setSetup(false), pop.close())}>
          Done
        </button>
      </div>
    </div>
  );
  if (setup && editable)
    return (
      <div className="button-block setup" contentEditable={false}>
        {settings}
      </div>
    );
  return (
    <div className="button-block" contentEditable={false}>
      <button className="page-button" onClick={run} title={steps.length ? undefined : "Choose what this button does"}>
        <MousePointerClick size={14} /> {label || "Button"}
      </button>
      {editable && (
        <button className="icon-btn sm button-gear" aria-label="Button settings" onClick={(e) => pop.toggle(e.currentTarget)}>
          <Settings2 size={14} />
        </button>
      )}
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={520}>
          {settings}
        </Popover>
      )}
    </div>
  );
}

export const ButtonBlock = createReactBlockSpec(
  {
    type: "button",
    propSchema: {
      label: { default: "" },
      steps: { default: "[]" },
      // Older buttons: one "add a page" step.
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
        label={block.props.label}
        steps={stepsOf(block.props)}
        pageId={editorPage(editor)}
        editable={editor.isEditable}
        onChange={(label, steps) => editor.updateBlock(block, { props: { label, steps: JSON.stringify(steps), databaseId: "" } })}
        insert={(kind, text) =>
          editor.insertBlocks(
            [{ type: kind, content: text, ...(kind === "heading" ? { props: { level: 3 } } : {}) } as never],
            block.id,
            "after",
          )
        }
      />
    ),
  },
);
