// A task inside any page that is also a row in a database you choose (e.g. Tasks).
// Ticking it, renaming it or changing its date here changes the row, and the other way round,
// because it's the same row shown in two places. The row's page lists this page under "Linked from".
import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { ArrowUpRight, CircleAlert } from "lucide-react";
import { useStore, displayTitle } from "../../store.ts";
import { isDone } from "../../lib/query.ts";
import type { DatabaseSchema, PageMeta } from "../../lib/types.ts";
import { notebook } from "../../engine/workspace.ts";
import { createRowIn } from "../useDatabase.ts";
import { PropValue } from "../PropValue.tsx";
import { PageIcon } from "../PageIcon.tsx";

const DEFAULT_KEY = "tasks.defaultDatabase";

/** Databases a task can go into (not combined views), best ones first. */
export function taskDatabases(pages: Record<string, PageMeta>): PageMeta[] {
  const score = (p: PageMeta) =>
    (p.schema?.properties.some((x) => x.type === "status" || x.type === "checkbox") ? 2 : 0) +
    (p.schema?.properties.some((x) => x.type === "date") ? 1 : 0);
  return Object.values(pages)
    .filter((p) => p.kind === "database" && !p.trashedAt && p.schema && !p.schema.sources)
    .sort((a, b) => score(b) - score(a) || displayTitle(a).localeCompare(displayTitle(b)));
}

export function defaultTaskDatabase(): string | null {
  const id = notebook().getSetting<string>(DEFAULT_KEY);
  const db = id ? useStore.getState().pages[id] : null;
  return db && !db.trashedAt ? id : null;
}

/** Marks a row done (status → its first "done" choice, or tick its checkbox) or not done. */
export function setDone(row: PageMeta, schema: DatabaseSchema, done: boolean) {
  const props = { ...row.props };
  const status = schema.properties.find((p) => p.type === "status");
  const box = schema.properties.find((p) => p.type === "checkbox");
  if (status?.options?.length) {
    const pick = status.options.find((o) => o.group === (done ? "done" : "todo")) ?? status.options[done ? status.options.length - 1 : 0];
    props[status.id] = pick.id;
  } else if (box) props[box.id] = done;
  else return;
  useStore.getState().update(row.id, { props });
}

function TaskView({
  rowId,
  editable,
  onChoose,
  onRemove,
}: {
  rowId: string;
  editable: boolean;
  onChoose: (rowId: string) => void;
  onRemove: () => void;
}) {
  const pages = useStore((s) => s.pages);
  const wrap = useRef<HTMLDivElement>(null);
  const [remember, setRemember] = useState(true);

  // Typing in the task's own boxes shouldn't also go to the page editor around it.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    const kinds = ["keydown", "keypress", "keyup", "beforeinput", "input", "paste", "mousedown"];
    kinds.forEach((k) => el.addEventListener(k, stop));
    return () => kinds.forEach((k) => el.removeEventListener(k, stop));
  }, []);

  if (!rowId) {
    const dbs = taskDatabases(pages);
    return (
      <div ref={wrap} className="task-block choosing" contentEditable={false}>
        <div className="task-choose-title">Add this task to which database?</div>
        {dbs.length === 0 && <div className="muted small">Make a database first (+ → To-do list).</div>}
        <div className="task-choose-list">
          {dbs.map((db) => (
            <button
              key={db.id}
              className="task-choose"
              disabled={!editable}
              onClick={() => {
                if (remember) notebook().setSetting(DEFAULT_KEY, db.id);
                onChoose(createRowIn(db.id, {}, "").id);
              }}
            >
              <PageIcon page={db} size={14} /> {displayTitle(db)}
            </button>
          ))}
        </div>
        {dbs.length > 0 && (
          <label className="row-toggle small muted">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Always use this one for new tasks (change any time: Settings → Tasks)
          </label>
        )}
      </div>
    );
  }

  const row = pages[rowId];
  const db = row?.parentId ? pages[row.parentId] : undefined;
  if (!row || row.trashedAt || !db?.schema) {
    return (
      <div ref={wrap} className="task-block missing" contentEditable={false}>
        <CircleAlert size={14} /> This task was deleted.
        {editable && (
          <button className="link-btn" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    );
  }
  const schema = db.schema;
  const done = isDone(row, schema);
  const date = schema.properties.find((p) => p.type === "date");
  return (
    <div ref={wrap} className={`task-block ${done ? "done" : ""}`} contentEditable={false}>
      <input
        type="checkbox"
        className="checkbox task-check"
        checked={done}
        disabled={!editable}
        onChange={(e) => setDone(row, schema, e.target.checked)}
        aria-label="Done"
      />
      <input
        className="bare-input task-title"
        value={row.title}
        placeholder="Task name"
        readOnly={!editable}
        autoFocus={editable && !row.title}
        onChange={(e) => useStore.getState().update(row.id, { title: e.target.value })}
      />
      {date && (
        <div className="task-date">
          <PropValue
            prop={date}
            value={row.props[date.id] ?? null}
            variant="cell"
            warnOverdue={!done}
            onChange={(v) => useStore.getState().update(row.id, { props: { ...row.props, [date.id]: v } })}
            onAddOption={() => ({ id: "", name: "", color: "gray" })}
          />
        </div>
      )}
      <a className="task-db" href={`#/p/${row.id}`} title={`Open this task (in ${displayTitle(db)})`}>
        {displayTitle(db)} <ArrowUpRight size={12} />
      </a>
    </div>
  );
}

export const TaskBlock = createReactBlockSpec(
  { type: "task", propSchema: { rowId: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => (
      <TaskView
        rowId={block.props.rowId}
        editable={editor.isEditable}
        onChoose={(rowId) => editor.updateBlock(block, { props: { rowId } })}
        onRemove={() => editor.removeBlocks([block])}
      />
    ),
  },
);
