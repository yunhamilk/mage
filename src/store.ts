// The screens' copy of every page's title, icon, properties, etc.
// Changes go straight into the notebook engine, which saves them in the background.
import { create } from "zustand";
import { api } from "./lib/api.ts";
import type { NewPage, PageMeta, PagePatch } from "./lib/types.ts";
import { notebook } from "./engine/workspace.ts";
import { isDone } from "./lib/query.ts";
import { nextOccurrence, withoutRepeat } from "./lib/recurrence.ts";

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
