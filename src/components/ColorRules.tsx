// Color rules for a view: rows/cards matching the conditions get a color, e.g.
// "Due is before today and Status is not Done → red". The first matching rule wins.
import type { ComponentType } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ColorRule, View } from "../lib/types.ts";
import { newId } from "../lib/templates.ts";
import { effectiveType } from "../lib/formula.ts";
import { ColorPicker, ColorSwatch } from "./ColorPicker.tsx";
import { usePopover } from "./Popover.tsx";
import type { DatabaseApi } from "./useDatabase.ts";

type FilterEditorProps = { view: View; setView: (p: Partial<View>) => void; dbApi: DatabaseApi };

export function ColorRules({
  view,
  setView,
  dbApi,
  FilterEditor,
}: {
  view: View;
  setView: (p: Partial<View>) => void;
  dbApi: DatabaseApi;
  FilterEditor: ComponentType<FilterEditorProps>;
}) {
  const rules = view.colorRules ?? [];
  const save = (next: ColorRule[]) => setView({ colorRules: next });
  const { schema } = dbApi;
  const date = schema.properties.find((p) => effectiveType(p) === "date");
  const status = schema.properties.find((p) => p.type === "status");
  const done = status?.options?.find((o) => o.group === "done");
  const box = schema.properties.find((p) => p.type === "checkbox");

  return (
    <div className="color-rules">
      <div className="menu-hint">Color rows and cards when…</div>
      {rules.map((r, i) => (
        <Rule
          key={r.id}
          rule={r}
          view={view}
          dbApi={dbApi}
          FilterEditor={FilterEditor}
          onChange={(patch) => save(rules.map((x, j) => (j === i ? { ...x, ...patch } : x)))}
          onDelete={() => save(rules.filter((_, j) => j !== i))}
        />
      ))}
      {!rules.length && <div className="menu-empty">No color rules yet.</div>}
      <div className="rule-add">
        {date && (status || box) && (
          <button
            className="link-btn"
            onClick={() =>
              save([
                ...rules,
                {
                  id: newId(),
                  color: "red",
                  filters: [
                    { id: newId(), propertyId: date.id, op: "before", value: "today" },
                    status && done
                      ? { id: newId(), propertyId: status.id, op: "is_not", value: done.id }
                      : { id: newId(), propertyId: box!.id, op: "unchecked" },
                  ],
                },
              ])
            }
          >
            + Overdue → red
          </button>
        )}
        <button className="link-btn" onClick={() => save([...rules, { id: newId(), color: "blue", filters: [] }])}>
          <Plus size={12} /> Blank rule
        </button>
      </div>
    </div>
  );
}

function Rule({
  rule,
  view,
  dbApi,
  FilterEditor,
  onChange,
  onDelete,
}: {
  rule: ColorRule;
  view: View;
  dbApi: DatabaseApi;
  FilterEditor: ComponentType<FilterEditorProps>;
  onChange: (p: Partial<ColorRule>) => void;
  onDelete: () => void;
}) {
  const pop = usePopover();
  return (
    <div className="rule">
      <div className="rule-head">
        <button className="swatch-btn" title="Color" onClick={(e) => pop.toggle(e.currentTarget)}>
          <ColorSwatch color={rule.color} />
        </button>
        {pop.anchor && <ColorPicker anchor={pop.anchor} value={rule.color} onPick={(color) => onChange({ color })} onClose={pop.close} />}
        <span className="muted small">{rule.filters.length ? "when all of these are true:" : "add a condition below"}</span>
        <span className="spacer" />
        <button className="icon-btn sm" aria-label="Delete rule" onClick={onDelete}>
          <Trash2 size={13} />
        </button>
      </div>
      {/* The filter editor works on a view's filters; give it this rule's conditions instead. */}
      <FilterEditor
        view={{ ...view, filters: rule.filters }}
        setView={(p) => p.filters && onChange({ filters: p.filters })}
        dbApi={dbApi}
      />
    </div>
  );
}
