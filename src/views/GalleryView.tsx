// Gallery: each row as a card with a preview of its page (first image, or the start of its text).
// Options (toolbar → Gallery): preview, card size, grid or waterfall layout, group by a column,
// hide icons / the New button, and show details only when you hover a card.
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import type { PageMeta, Property, View } from "../lib/types.ts";
import { groupRows, isDone, ruleColor } from "../lib/query.ts";
import { tint } from "../lib/palette.ts";
import { notebook } from "../engine/workspace.ts";
import { api } from "../lib/api.ts";
import { Chip, PropValue } from "../components/PropValue.tsx";
import type { DatabaseApi } from "../components/useDatabase.ts";
import { prefillFromFilters } from "./TableView.tsx";
import { buttonProps, timerProps } from "../components/RelationValue.tsx";

/** The first image in a page body, if any. */
function firstImage(content: unknown[]): string | null {
  for (const b of content as { type?: string; props?: { url?: string }; children?: unknown[] }[]) {
    if (b?.type === "image" && b.props?.url) return b.props.url;
    const inner = b?.children?.length ? firstImage(b.children) : null;
    if (inner) return inner;
  }
  return null;
}

function Preview({ row }: { row: PageMeta }) {
  const nb = notebook();
  const url = firstImage(nb.getContent(row.id) ?? []);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (url) api.resolveFileUrl(url).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [url]);
  if (url) return <div className="card-preview image">{src && <img src={src} alt="" loading="lazy" />}</div>;
  const text = nb.textOf(row.id).trim();
  // Nothing to preview: leave the card compact instead of showing an empty box.
  if (!text) return null;
  return <div className="card-preview text">{text.slice(0, 220)}</div>;
}

// Checkboxes, choices and dates can be changed right on the card.
const INTERACTIVE = new Set(["checkbox", "select", "status", "multi_select", "date", "relation", "timer"]);

function Card({ row, view, dbApi, props }: { row: PageMeta; view: View; dbApi: DatabaseApi; props: Property[] }) {
  const { schema, setValue, addOption } = dbApi;
  const showTitle = !view.hiddenProperties.includes("title");
  const filled = props.filter((p) => {
    const v = row.props[p.id];
    return !(v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) || p.type === "checkbox";
  });
  return (
    <div
      className={`gcard ${view.detailsOnHover ? "hover-details" : ""}`}
      style={ruleColor(row, view.colorRules, schema) ? { background: tint(ruleColor(row, view.colorRules, schema)!) } : undefined}
      onClick={() => dbApi.open(row.id)}
    >
      {view.cardPreview !== "none" && <Preview row={row} />}
      <div className="gcard-body">
        {showTitle && (
          <div className="gcard-title">
            {!view.hideIcons && row.icon && <span>{row.icon} </span>}
            {row.title || <span className="muted">Untitled</span>}
          </div>
        )}
        {filled.length > 0 && (
          <div className="gcard-props" onClick={(e) => e.stopPropagation()}>
            {filled.map((p) => (
              <div key={p.id} className="gcard-prop">
                <PropValue
                  prop={p}
                  value={row.props[p.id] ?? null}
                  variant={INTERACTIVE.has(p.type) ? "cell" : "card"}
                  onChange={(v) => setValue(row.id, p.id, v)}
                  onAddOption={(name) => addOption(p.id, name)}
                  warnOverdue={!isDone(row, schema)}
                  {...(p.type === "timer" ? timerProps(row.id, p) : {})}
                  {...(p.type === "button" ? buttonProps(row.id, p) : {})}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GalleryView({ view, rows, dbApi }: { view: View; rows: PageMeta[]; dbApi: DatabaseApi }) {
  const { schema, addRow } = dbApi;
  const props = schema.properties.filter((p) => !view.hiddenProperties.includes(p.id));
  const size = view.cardSize ?? "medium";
  const groupProp = view.groupBy
    ? schema.properties.find((p) => p.id === view.groupBy && (p.type === "select" || p.type === "status"))
    : undefined;
  const groups = groupProp ? groupRows(rows, groupProp) : [{ option: null, rows }];

  const grid = (list: PageMeta[], extra: Record<string, string> = {}) => (
    <div className={`gallery size-${size} ${view.galleryLayout === "waterfall" ? "waterfall" : "grid"}`}>
      {list.map((r) => (
        <Card key={r.id} row={r} view={view} dbApi={dbApi} props={props} />
      ))}
      {!view.hideNew && (
        <button
          className="gcard new"
          onClick={() => dbApi.open(addRow({ ...prefillFromFilters(view, dbApi.contextPageId), ...extra }).id)}
        >
          <Plus size={16} /> New
        </button>
      )}
    </div>
  );

  if (!groupProp) return grid(rows);
  return (
    <div className="gallery-groups">
      {groups.map((g) => (
        <section key={g.option?.id ?? "none"}>
          <div className="gallery-group-head">
            {g.option ? <Chip option={g.option} /> : <span className="muted">No {groupProp.name}</span>}
            <span className="count">{g.rows.length}</span>
          </div>
          {grid(g.rows, g.option ? { [groupProp.id]: g.option.id } : {})}
        </section>
      ))}
    </div>
  );
}
