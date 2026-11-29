// The app's shared state: every page's title, icon, properties, etc.
// Changes show up on screen immediately and are saved to the server in the background.
import { create } from "zustand";
import { api } from "./lib/api.ts";
import type { NewPage, PageMeta, PagePatch } from "./lib/types.ts";
import { newId } from "./lib/templates.ts";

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

// Edits are grouped for a moment before saving, so typing a title doesn't send a request per key.
const pending = new Map<string, PagePatch>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const SAVE_DELAY = 400;

function flush(id: string, onError: (e: unknown) => void) {
  const patch = pending.get(id);
  pending.delete(id);
  timers.delete(id);
  if (patch) api.updatePage(id, patch).catch(onError);
}

export function flushAll() {
  for (const id of [...timers.keys()]) {
    clearTimeout(timers.get(id));
    flush(id, () => {});
  }
}
window.addEventListener("beforeunload", flushAll);

const saveError = () =>
  useStore.getState().setError("Couldn't save. Is the server running? (npm run dev)");

export const useStore = create<State>((set, get) => ({
  pages: {},
  loaded: false,
  error: null,

  setError: (error) => set({ error }),

  async load() {
    try {
      const list = await api.listPages();
      set({ pages: Object.fromEntries(list.map((p) => [p.id, p])), loaded: true, error: null });
    } catch {
      set({ error: "Couldn't reach the server. Start it with: npm run dev", loaded: true });
    }
  },

  create(input) {
    const now = new Date().toISOString();
    const siblings = Object.values(get().pages).filter(
      (p) => p.parentId === (input.parentId ?? null),
    );
    const page: PageMeta = {
      id: input.id ?? newId(),
      parentId: input.parentId ?? null,
      kind: input.kind ?? "page",
      title: input.title ?? "",
      icon: input.icon ?? null,
      schema: input.schema ?? null,
      props: input.props ?? {},
      position: input.position ?? Math.max(0, ...siblings.map((s) => s.position)) + 1,
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
    };
    set((s) => ({ pages: { ...s.pages, [page.id]: page } }));
    api.createPage({ ...input, id: page.id, position: page.position }).catch(saveError);
    return page;
  },

  update(id, patch) {
    const page = get().pages[id];
    if (!page) return;
    set((s) => ({
      pages: { ...s.pages, [id]: { ...page, ...patch, updatedAt: new Date().toISOString() } },
    }));
    pending.set(id, { ...pending.get(id), ...patch });
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => flush(id, saveError), SAVE_DELAY));
  },

  async trash(id) {
    flushAll();
    const { ids } = await api.trash(id).catch((e) => {
      saveError();
      throw e;
    });
    const t = new Date().toISOString();
    set((s) => {
      const pages = { ...s.pages };
      for (const x of ids) if (pages[x] && !pages[x].trashedAt) pages[x] = { ...pages[x], trashedAt: t };
      return { pages };
    });
  },

  async restore(id) {
    await api.restore(id);
    await get().load(); // parent may have changed; simplest to reload
  },

  async purge(id) {
    const { ids } = await api.purge(id);
    set((s) => {
      const pages = { ...s.pages };
      for (const x of ids) delete pages[x];
      return { pages };
    });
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

