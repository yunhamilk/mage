// The screens' copy of every page's title, icon, properties, etc.
// Changes go straight into the notebook engine, which saves them in the background.
import { create } from "zustand";
import { api } from "./lib/api.ts";
import type { NewPage, PageMeta, PagePatch } from "./lib/types.ts";
import { notebook } from "./engine/workspace.ts";
import { isDone } from "./lib/query.ts";
import { nextOccurrence, withoutRepeat } from "./lib/recurrence.ts";
import { runActions, triggeredBy } from "./lib/automations.ts";
import { applyFormulas } from "./lib/formula.ts";
import { nextColor } from "./lib/schemaOps.ts";
import { notify } from "./lib/notify.ts";
import type { Automation } from "./lib/types.ts";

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
    if (patch.props && before && schema && !isDone(before, schema) && isDone(page, schema)) {
      const next = nextOccurrence(page, schema);
      if (next) {
        const made = nb.createPage({ ...next, content: nb.getContent(id) ?? [] });
        const finished = nb.updatePage(id, { props: withoutRepeat(page) })!;
        set((s) => ({ pages: { ...s.pages, [id]: finished, [made.id]: made } }));
      }
    }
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

/** Does what an automation says for one row (set values, notify). Used by the scheduler too. */
export function runAutomation(a: Automation, rowId: string) {
  if (automationDepth > 3) return;
  const nb = notebook();
  const raw = nb.getPage(rowId);
  const db = raw?.parentId ? nb.getPage(raw.parentId) : null;
  if (!raw || !db?.schema) return;
  const { rows, schema } = applyFormulas([raw], db.schema);
  const { props, messages } = runActions(a, rows[0], schema, (propId, name) => optionFor(db.id, propId, name));
  automationDepth++;
  try {
    if (Object.keys(props).length) useStore.getState().update(rowId, { props: { ...raw.props, ...props } });
  } finally {
    automationDepth--;
  }
  for (const m of messages) notify({ title: m, body: db.title ? `From ${db.title}` : undefined, pageId: rowId });
}

function runChangeAutomations(before: PageMeta | null, after: PageMeta) {
  if (!after.parentId || automationDepth > 3) return;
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
  return Object.values(pages).filter((p) => p.parentId === dbId && !p.trashedAt);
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
