import { useState } from "react";
import { isTemplateRow } from "../lib/rowTemplates.ts";
import { Plus } from "lucide-react";
import type { PageMeta, View } from "../lib/types.ts";
import { groupRows, isDone, ruleColor } from "../lib/query.ts";
import { tint } from "../lib/palette.ts";
import { repeatKey } from "../lib/recurrence.ts";
import { remindKey } from "../lib/automations.ts";
import { buttonProps, timerProps } from "../components/RelationValue.tsx";
import { newProperty, updateView } from "../lib/schemaOps.ts";
import { pageHref } from "../lib/router.ts";
import { Chip, PropValue } from "../components/PropValue.tsx";
import type { DatabaseApi } from "../components/useDatabase.ts";
import { prefillFromFilters } from "./TableView.tsx";
import { useStore } from "../store.ts";

export function BoardView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const { schema, setSchema, setValue, addOption, addRow } = dbApi;
  const [dragOver, setDragOver] = useState<string | null>(null);
  const pages = useStore((s) => s.pages);
  const groupable = schema.properties.filter((p) => p.type === "select" || p.type === "status" || p.type === "relation");
  const groupProp =
    schema.properties.find((p) => p.id === view.groupBy) ?? groupable[0] ?? null;

  if (!groupProp) {
    return (
      <div className="empty-state">
        <p>A board groups cards by a Select or Status property.</p>
        <button
          className="btn"
          hidden={dbApi.combined || dbApi.locked}
          onClick={() => {
            const prop = newProperty(schema, "status");
            setSchema(
              updateView(
                { ...schema, properties: [...schema.properties, prop] },
                view.id,
                { groupBy: prop.id },
              ),
            );
          }}
        >
          Add a Status property
        </button>
      </div>
    );
  }

  const linkedRows =
    groupProp.type === "relation"
      ? Object.values(pages)
          .filter((p) => p.parentId === groupProp.relation?.databaseId && !p.trashedAt && !isTemplateRow(p))
          .sort((a, b) => a.position - b.position)
      : undefined;
  const groups = groupRows(rows, groupProp, linkedRows);
  const cardProps = schema.properties.filter(
    (p) => p.id !== groupProp.id && !view.hiddenProperties.includes(p.id) && p.type !== "text",
  );

  return (
    <div className="board">
      {groups.map((g) => {
        const key = g.option?.id ?? "none";
        return (
          <div
            key={key}
            className={`board-col ${dragOver === key ? "drag-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(key);
            }}
            onDragLeave={() => setDragOver((k) => (k === key ? null : k))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const id = e.dataTransfer.getData("text/row-id");
              if (!id) return;
              if (groupProp.type === "relation") {
                // Moving a card from one linked row's column to another swaps that link.
                const from = e.dataTransfer.getData("text/from-group");
                const cur = rows.find((r) => r.id === id)?.props[groupProp.id];
                const ids = (Array.isArray(cur) ? cur : []).filter((x) => x !== from);
                setValue(id, groupProp.id, g.option ? [...new Set([...ids, g.option.id])] : []);
              } else setValue(id, groupProp.id, g.option?.id ?? null);
            }}
          >
            <div className="board-col-head">
              {g.option && groupProp.type === "relation" ? (
                <a className="rel-chip board-rel" href={pageHref(g.option.id)}>
                  {g.option.name}
                </a>
              ) : g.option ? (
                <Chip option={g.option} />
              ) : (
                <span className="muted">No {groupProp.name}</span>
              )}
              <span className="count">{g.rows.length}</span>
            </div>
            {g.rows.map((r) => (
              <div
                key={r.id}
                className="card"
                style={ruleColor(r, view.colorRules, schema) ? { background: tint(ruleColor(r, view.colorRules, schema)!) } : undefined}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/row-id", r.id);
                  e.dataTransfer.setData("text/from-group", key);
                }}
                onClick={() => dbApi.open(r.id)}
              >
                {!view.hiddenProperties.includes("title") && (
                  <div className="card-title">
                    {r.icon && <span>{r.icon} </span>}
                    {r.title || <span className="muted">Untitled</span>}
                  </div>
                )}
                {cardProps.map((p) => {
                  const v = r.props[p.id];
                  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === false)
                    return null;
                  return (
                    <div key={p.id} className="card-prop">
                      <PropValue
                        prop={p}
                        value={v}
                        onChange={(nv) => setValue(r.id, p.id, nv)}
                        onAddOption={(name) => addOption(p.id, name)}
                        variant="card"
                        warnOverdue={!isDone(r, schema)}
                        repeat={p.type === "date" ? r.props[repeatKey(p.id)] : undefined}
                        remind={p.type === "date" ? r.props[remindKey(p.id)] : undefined}
                        {...(p.type === "timer" ? timerProps(r.id, p) : {})}
                        {...(p.type === "button" ? buttonProps(r.id, p) : {})}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
            <button
              className="add-row"
              onClick={() => {
                const row = addRow({
                  ...prefillFromFilters(view, dbApi.contextPageId),
                  [groupProp.id]: groupProp.type === "relation" ? (g.option ? [g.option.id] : []) : (g.option?.id ?? null),
                });
                dbApi.open(row.id);
              }}
            >
              <Plus size={14} /> New
            </button>
          </div>
        );
      })}
    </div>
  );
}
