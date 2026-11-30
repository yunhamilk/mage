// The screens' copy of every page's title, icon, properties, etc.
// Changes go straight into the notebook engine, which saves them in the background.
import { create } from "zustand";
import { api } from "./lib/api.ts";
import type { NewPage, PageMeta, PagePatch, PropertyValue } from "./lib/types.ts";
import { notebook } from "./engine/workspace.ts";
import { isDone, matchesFilter } from "./lib/query.ts";
import { nextOccurrence, withoutRepeat } from "./lib/recurrence.ts";
import { fitValue, runActions, triggeredBy } from "./lib/automations.ts";
import { run } from "./lib/formula.ts";
import { Computer } from "./lib/compute.ts";
import { nextColor } from "./lib/schemaOps.ts";
import { notify } from "./lib/notify.ts";
import type { Automation, AutomationAction, Filter, Property } from "./lib/types.ts";
import { fromTemplate, isTemplateRow } from "./lib/rowTemplates.ts";

interface State {
  pages: Record<string, PageMeta>;
  loaded: boolean;
  error: string | null;
  load(): Promise<void>;
  create(input: NewPage): PageMeta;
  update(id: string, patch: PagePatch): void;
  trash(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  purge(id: string): Promise<void>;
  setError(msg: string | null): void;
}

const byId = (list: PageMeta[]) => Object.fromEntries(list.map((p) => [p.id, p]));
const refresh = () => ({ pages: byId(notebook().listPages()) });

let unsubscribe: (() => void) | null = null;

export const useStore = create<State>((set) => ({
  pages: {},
  loaded: false,
  error: null,

  setError: (error) => set({ error }),

  async load() {
    const nb = notebook();
    nb.onSaveError = () =>
      set({ error: "Couldn't save your last change. Check that the notebook folder is still there." });
    // When another device or app changes the notebook, refresh what's on screen.
    unsubscribe?.();
    unsubscribe = nb.subscribe((origin) => {
      if (origin === "remote") set(refresh());
    });
    set({ ...refresh(), loaded: true, error: null });
  },

  create(input) {
    const page = notebook().createPage(input);
    set((s) => ({ pages: { ...s.pages, [page.id]: page } }));
    runChangeAutomations(null, page);
    return page;
  },

  update(id, patch) {
    const nb = notebook();
    const before = nb.getPage(id);
    const page = nb.updatePage(id, patch);
    if (!page) return;
    set((s) => ({ pages: { ...s.pages, [id]: page } }));
    // A repeating task that was just finished makes its next one.
    const schema = page.parentId ? nb.getPage(page.parentId)?.schema : null;
    if (patch.props && before && schema && !isTemplateRow(page) && !isDone(before, schema) && isDone(page, schema)) {
      const next = nextOccurrence(page, schema);
      if (next) {
        const made = nb.createPage({ ...next, content: nb.getContent(id) ?? [] });
        const finished = nb.updatePage(id, { props: withoutRepeat(page) })!;
        set((s) => ({ pages: { ...s.pages, [id]: finished, [made.id]: made } }));
      }
    }
    if (before && patch.props) syncRelations(before, page);
    if (before && (patch.props || "title" in patch)) runChangeAutomations(before, page);
  },

  async trash(id) {
    await api.trash(id);
    set(refresh());
  },

  async restore(id) {
    await api.restore(id);
    set(refresh());
  },

  async purge(id) {
    await api.purge(id);
    set(refresh());
  },
}));

// ---- Automations ----

// An automation can change a value that sets off another automation; stop after a few rounds
// so two rules can never keep setting each other off forever.
let automationDepth = 0;

/** Finds a choice by name in a database column, making it if it doesn't exist yet. */
function optionFor(dbId: string, propId: string, name: string): string {
  const nb = notebook();
  const schema = nb.getPage(dbId)?.schema;
  const prop = schema?.properties.find((p) => p.id === propId);
  if (!schema || !prop) return name;
  const found = prop.options?.find((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (found) return found.id;
  const option = {
    id: crypto.randomUUID(),
    name,
    color: nextColor(prop.options ?? []),
    ...(prop.type === "status" ? { group: "todo" as const } : {}),
  };
  nb.updatePage(dbId, {
    schema: {
      ...schema,
      properties: schema.properties.map((p) => (p.id === propId ? { ...p, options: [...(p.options ?? []), option] } : p)),
    },
  });
  return option.id;
}

/** Where a set of steps runs: a row (button column, automation), and/or a page with a button in it. */
export interface StepContext {
  /** The page the button is in (for "open this page", {Name} and notifications). */
  pageId?: string;
  /** Adds a line right under the button (only buttons inside pages can). */
  insert?: (kind: "paragraph" | "checkListItem" | "bulletListItem" | "heading", text: string) => void;
}

const EMPTY_SCHEMA = { properties: [], views: [] };

/**
 * Does what an automation (or a button) says. With a row: set its values, link new rows to it…
 * Without one (a button in an ordinary page), only the steps that don't need a row run.
 */
export function runAutomation(a: Automation, rowId: string | null, ctx: StepContext = {}) {
  if (automationDepth > 3) return;
  const nb = notebook();
  const raw = rowId ? nb.getPage(rowId) : undefined;
  const db = raw?.parentId ? nb.getPage(raw.parentId) : undefined;
  if (rowId && (!raw || !db?.schema)) return;
  const calc = new Computer(useStore.getState().pages);
  const schema = db ? calc.schema(db.id) : EMPTY_SCHEMA;
  const host = ctx.pageId ? nb.getPage(ctx.pageId) : undefined;
  const row: PageMeta = raw
    ? (calc.row(raw.id) ?? raw)
    : { id: host?.id ?? "", parentId: null, kind: "page", title: host?.title ?? "", icon: null, schema: null, props: {}, position: 0, createdAt: "", updatedAt: "", trashedAt: null };
  const { props, messages, creates, related, edits, opens, inserts } = runActions(a, row, schema, (propId, name) =>
    db ? optionFor(db.id, propId, name) : name,
  );
  const goTo: string[] = [];
  automationDepth++;
  try {
    let current = { ...(raw?.props ?? {}), ...props };
    if (raw && Object.keys(props).length) useStore.getState().update(raw.id, { props: current });
    // New rows (in this or another database), maybe from a template, linked back to this one.
    for (const c of creates) {
      const target = nb.getPage(c.databaseId);
      if (!target?.schema) continue;
      const made = createFromTemplate(target.id, c.templateId ?? null, defaultStatus(target.schema), c.title);
      if (c.open) goTo.push(made.id);
      if (c.linkVia && raw) {
        const ids = Array.isArray(current[c.linkVia]) ? (current[c.linkVia] as string[]) : [];
        current = { ...current, [c.linkVia]: [...ids, made.id] };
        useStore.getState().update(raw.id, { props: current });
      }
    }
    // Change a column in every linked row.
    for (const r of raw ? related : []) {
      const rel = schema.properties.find((p) => p.id === r.relationId);
      const targetDb = rel?.relation ? nb.getPage(rel.relation.databaseId) : null;
      const targetProp = targetDb?.schema?.properties.find((p) => p.id === r.propId);
      if (!targetDb?.schema || !targetProp) continue;
      const tcalc = new Computer(useStore.getState().pages);
      for (const id of calc.linked(row, rel!).map((x) => x.id)) {
        const target = tcalc.row(id);
        if (!target) continue;
        try {
          const v = fitValue(targetProp, run(r.formula, tcalc.context(target, tcalc.schema(targetDb.id))), (name) =>
            optionFor(targetDb.id, targetProp.id, name),
          );
          useStore.getState().update(id, { props: { ...nb.getPage(id)!.props, [targetProp.id]: v } });
        } catch {
          /* a broken formula changes nothing */
        }
      }
    }
    // Change a column in many rows of a database at once.
    for (const e of edits) editRowsIn(e);
    for (const i of inserts) ctx.insert?.(i.kind, i.text);
  } finally {
    automationDepth--;
  }
  for (const m of messages) notify({ title: m, body: db?.title ? `From ${db.title}` : undefined, pageId: rowId ?? ctx.pageId });
  for (const o of opens) {
    if (o.url) window.open(/^[a-z][a-z0-9+.-]*:/i.test(o.url) ? o.url : `https://${o.url}`, "_blank", "noopener");
    else if (o.pageId) goTo.push(o.pageId === "@this" ? (rowId ?? ctx.pageId ?? "") : o.pageId);
  }
  const last = goTo.filter(Boolean).pop();
  if (last) window.location.hash = `/p/${last}`;
}

/** Sets a column in every row of a database that matches the conditions. Returns how many changed. */
function editRowsIn(e: { databaseId: string; filters: Filter[]; propId: string; formula: string }): number {
  const nb = notebook();
  const db = nb.getPage(e.databaseId);
  const target = db?.schema?.properties.find((p) => p.id === e.propId);
  if (!db?.schema || !target || ["formula", "rollup", "button"].includes(target.type)) return 0;
  const calc = new Computer(useStore.getState().pages);
  const schema = calc.schema(db.id);
  const rows = calc.rows(db.id).filter((r) => e.filters.every((f) => matchesFilter(r, f, schema)));
  let changed = 0;
  for (const r of rows) {
    try {
      const v = fitValue(target, run(e.formula, calc.context(r, schema)), (name) => optionFor(db.id, target.id, name));
      const cur = nb.getPage(r.id);
      if (!cur) continue;
      useStore.getState().update(r.id, { props: { ...cur.props, [target.id]: v } });
      changed++;
    } catch {
      /* a broken formula changes nothing */
    }
  }
  return changed;
}

/**
 * Runs a button's steps in order. An "Ask first" step asks "Are you sure?"; saying no stops
 * there. `rowId`: the row the button belongs to (a button column, or a button inside a row's page).
 */
export function runSteps(actions: AutomationAction[], rowId: string | null, ctx: StepContext = {}, label = "") {
  let batch: AutomationAction[] = [];
  const flush = () => {
    if (batch.length)
      runAutomation({ id: "button", name: label, enabled: true, createdAt: "", trigger: { type: "created" }, actions: batch }, rowId, ctx);
    batch = [];
  };
  for (const act of actions) {
    if (act.type !== "confirm") {
      batch.push(act);
      continue;
    }
    flush();
    if (!window.confirm(act.message.trim() || "Are you sure?")) return;
  }
  flush();
}

/**
 * Makes a row in a database, starting from a template (its properties, icon and page content) when
 * one is given or the database has a default. `templateId: null` means a blank row.
 */
export function createFromTemplate(
  dbId: string,
  templateId: string | null | undefined,
  props: Record<string, PropertyValue>,
  title: string,
): PageMeta {
  const nb = notebook();
  const schema = nb.getPage(dbId)?.schema;
  const id = templateId === undefined ? schema?.defaultTemplate : templateId;
  const t = id ? nb.getPage(id) : undefined;
  if (!t || t.trashedAt || !isTemplateRow(t) || t.parentId !== dbId) return useStore.getState().create({ parentId: dbId, title, props });
  const start = fromTemplate(t, props, title);
  return useStore.getState().create({ parentId: dbId, ...start, content: structuredClone(nb.getContent(t.id) ?? []) });
}

/** Runs a button column's steps on one row. */
export function runButton(rowId: string, prop: Property) {
  const actions = prop.button?.actions ?? [];
  if (actions.length) runSteps(actions, rowId, { pageId: rowId }, prop.button?.label ?? prop.name);
}

/** A new row's starting status ("Not started"), like Notion. */
function defaultStatus(schema: NonNullable<PageMeta["schema"]>) {
  const props: Record<string, PropertyValue> = {};
  for (const p of schema.properties)
    if (p.type === "status" && p.options?.length) props[p.id] = (p.options.find((o) => o.group === "todo") ?? p.options[0]).id;
  return props;
}

/**
 * Two-way relations: linking Task → Project also lists the task on the project, and unlinking
 * removes it there too.
 */
function syncRelations(before: PageMeta, after: PageMeta) {
  const nb = notebook();
  const schema = after.parentId ? nb.getPage(after.parentId)?.schema : null;
  if (!schema) return;
  for (const p of schema.properties) {
    if (p.type !== "relation" || !p.relation?.reverseId) continue;
    const was = Array.isArray(before.props[p.id]) ? (before.props[p.id] as string[]) : [];
    const now = Array.isArray(after.props[p.id]) ? (after.props[p.id] as string[]) : [];
    const reverse = p.relation.reverseId;
    for (const id of now.filter((x) => !was.includes(x))) {
      const t = nb.getPage(id);
      const cur = Array.isArray(t?.props[reverse]) ? (t!.props[reverse] as string[]) : [];
      if (t && !cur.includes(after.id)) nb.updatePage(id, { props: { ...t.props, [reverse]: [...cur, after.id] } });
    }
    for (const id of was.filter((x) => !now.includes(x))) {
      const t = nb.getPage(id);
      const cur = Array.isArray(t?.props[reverse]) ? (t!.props[reverse] as string[]) : [];
      if (t && cur.includes(after.id)) nb.updatePage(id, { props: { ...t.props, [reverse]: cur.filter((x) => x !== after.id) } });
    }
  }
  useStore.setState({ pages: Object.fromEntries(nb.listPages().map((x) => [x.id, x])) });
}

function runChangeAutomations(before: PageMeta | null, after: PageMeta) {
  if (!after.parentId || automationDepth > 3 || isTemplateRow(after)) return;
  const automations = notebook().getPage(after.parentId)?.schema?.automations ?? [];
  for (const a of automations) if (triggeredBy(a, before, after)) runAutomation(a, after.id);
}

// ---- Handy lookups ----

export const isRow = (p: PageMeta, pages: Record<string, PageMeta>) =>
  p.parentId !== null && pages[p.parentId]?.kind === "database";

/** Pages shown in the sidebar under `parentId` (database rows are shown in the database instead). */
export function sidebarChildren(pages: Record<string, PageMeta>, parentId: string | null) {
  if (parentId && pages[parentId]?.kind === "database") return [];
  return Object.values(pages)
    .filter((p) => p.parentId === parentId && !p.trashedAt)
    .sort((a, b) => a.position - b.position);
}

export function rowsOf(pages: Record<string, PageMeta>, dbId: string) {
  return Object.values(pages).filter((p) => p.parentId === dbId && !p.trashedAt && !isTemplateRow(p));
}

export function ancestors(pages: Record<string, PageMeta>, id: string): PageMeta[] {
  const out: PageMeta[] = [];
  let cur = pages[id]?.parentId;
  while (cur && pages[cur] && out.length < 50) {
    out.unshift(pages[cur]);
    cur = pages[cur].parentId;
  }
  return out;
}

export const displayTitle = (p: PageMeta | undefined) => p?.title.trim() || "Untitled";
