import { describe, expect, it } from "vitest";
import { groupRows, isDone, queryRows, upcoming } from "./query.ts";
import { TEMPLATES } from "./templates.ts";
import type { NewPage, PageMeta } from "./types.ts";

function toMeta(p: NewPage, i: number): PageMeta {
  return {
    id: p.id ?? `row${i}`,
    parentId: p.parentId ?? null,
    kind: p.kind ?? "page",
    title: p.title ?? "",
    icon: p.icon ?? null,
    schema: p.schema ?? null,
    props: p.props ?? {},
    position: i,
    createdAt: "",
    updatedAt: "",
    trashedAt: null,
  };
}

// A real to-do database built from the template.
function todo() {
  const { page, rows } = TEMPLATES.find((t) => t.id === "todo")!.build();
  const db = toMeta(page, 0);
  const schema = db.schema!;
  const [status, due, priority] = schema.properties;
  const [notStarted, , done] = status.options!;
  const [high, , low] = priority.options!;
  const mk = (title: string, s: string, d: string | null, p: string, i: number) =>
    toMeta({ parentId: db.id, title, props: { [status.id]: s, [due.id]: d, [priority.id]: p } }, i);
  const list = [
    mk("Essay", notStarted.id, "2026-12-03", high.id, 1),
    mk("Laundry", done.id, "2026-11-28", low.id, 2),
    mk("Read ch. 4", notStarted.id, null, low.id, 3),
    mk("Overdue thing", notStarted.id, "2026-11-20", high.id, 4),
  ];
  return { db, schema, status, due, priority, done, notStarted, high, list, templateRows: rows };
}

describe("queryRows", () => {
  it("the template's 'To do' view hides finished tasks and sorts by due date, empty last", () => {
    const { schema, list } = todo();
    const view = schema.views[0];
    const names = queryRows(list, schema, view.filters, view.sorts).map((r) => r.title);
    expect(names).toEqual(["Overdue thing", "Essay", "Read ch. 4"]);
  });

  it("keeps empty values last when sorting descending too", () => {
    const { schema, list, due } = todo();
    const names = queryRows(list, schema, [], [{ propertyId: due.id, direction: "desc" }]).map((r) => r.title);
    expect(names).toEqual(["Essay", "Laundry", "Overdue thing", "Read ch. 4"]);
  });

  it("sorts select options in their listed order, not alphabetically", () => {
    const { schema, list, priority } = todo();
    const names = queryRows(list, schema, [], [{ propertyId: priority.id, direction: "asc" }]).map((r) => r.title);
    expect(names).toEqual(["Essay", "Overdue thing", "Laundry", "Read ch. 4"]);
  });

  it("filters by title text, ignoring case", () => {
    const { schema, list } = todo();
    const out = queryRows(list, schema, [{ id: "f", propertyId: "title", op: "contains", value: "LAUN" }], []);
    expect(out.map((r) => r.title)).toEqual(["Laundry"]);
  });

  it("filters dates before a day", () => {
    const { schema, list, due } = todo();
    const out = queryRows(list, schema, [{ id: "f", propertyId: due.id, op: "before", value: "2026-11-29" }], []);
    expect(out.map((r) => r.title).sort()).toEqual(["Laundry", "Overdue thing"]);
  });
});

describe("groupRows", () => {
  it("makes one board column per status option", () => {
    const { list, status } = todo();
    const groups = groupRows(list, status);
    expect(groups.map((g) => [g.option?.name, g.rows.length])).toEqual([
      ["Not started", 3],
      ["In progress", 0],
      ["Done", 1],
    ]);
  });
});

describe("tasks", () => {
  it("knows which tasks are done", () => {
    const { schema, list } = todo();
    expect(list.map((r) => isDone(r, schema))).toEqual([false, true, false, false]);
  });

  it("lists unfinished tasks due within a week, including overdue ones", () => {
    const { db, list } = todo();
    const items = upcoming([db, ...list], 7, "2026-11-29");
    expect(items.map((i) => i.row.title)).toEqual(["Overdue thing", "Essay"]);
  });

  it("the to-do template comes with sample tasks that fit its schema", () => {
    const { schema, templateRows } = todo();
    for (const r of templateRows) {
      for (const key of Object.keys(r.props!)) expect(schema.properties.some((p) => p.id === key)).toBe(true);
    }
  });
});

describe("synced filters", () => {
  it("filters by the page the database is shown in", async () => {
    const { queryRows, PAGE_REF } = await import("./query.ts");
    const schema = { properties: [{ id: "proj", name: "Project", type: "relation" as const, relation: { databaseId: "P" } }], views: [] };
    const rows = [toMeta({ parentId: "db", title: "A", props: { proj: ["p1"] } }, 1), toMeta({ parentId: "db", title: "B", props: { proj: ["p2"] } }, 2)];
    const f = [{ id: "f", propertyId: "proj", op: "contains" as const, value: PAGE_REF }];
    expect(queryRows(rows, schema, f, [], { pageId: "p2" }).map((r) => r.title)).toEqual(["B"]);
    expect(queryRows(rows, schema, f, [], {}).map((r) => r.title)).toEqual([]);
  });
  it("uses a shared value, matching choices by name", async () => {
    const { queryRows, VAR_PREFIX } = await import("./query.ts");
    const { schema, list, status } = todo();
    const f = [{ id: "f", propertyId: status.id, op: "is" as const, value: `${VAR_PREFIX}v1` }];
    expect(queryRows(list, schema, f, [], { vars: { v1: "done" } }).map((r) => r.title)).toEqual(["Laundry"]);
    expect(queryRows(list, schema, f, [], { vars: { v1: "Not started" } }).length).toBe(3);
  });
});
