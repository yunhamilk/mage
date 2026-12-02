// The notebook engine: every page, database row and setting, kept in memory and saved to a
// Storage. It replaces the old API server, so the same code runs in the browser and the desktop app.
//
// How changes are kept (this is what makes sync possible):
//   Each page is a set of fields (title, icon, content, one per property value…). Every field
//   remembers the timestamp of its last change. Merging two copies of a notebook keeps, for each
//   field, whichever change is newest. Deleting a page forever leaves a small "deleted" marker so
//   the page can't come back from an older copy.
//   Page bodies are the one place two devices can truly clash (both edited offline). Then the
//   newer body wins and the device whose edit lost saves it as a "conflicted copy" page.

import type { NewPage, PageMeta, PagePatch, PropertyValue } from "../lib/types.ts";
import { Clock, newDeviceId, parse, stampToIso } from "./clock.ts";
import type { Storage } from "./storage.ts";

interface Cell {
  v: unknown;
  t: string; // when this field last changed
  b?: string; // page bodies only: the timestamp of the body this edit started from
}
type Rec = Map<string, Cell>;

/** What's written to notebook.json. Each cell is [value, timestamp] or [value, timestamp, base]. */
export interface NotebookFile {
  format: "notebook";
  version: 1;
  records: Record<string, Record<string, [unknown, string] | [unknown, string, string]>>;
}

const SETTINGS = "$settings";
const FILE_PREFIX = "notebook://uploads/";

/** Pulls the readable words out of an editor document so search can find them. */
export function extractText(blocks: unknown): string {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      if (o.type === "text" && typeof o.text === "string") out.push(o.text);
      // Text typed in a drawing (saved as JSON in the drawing block).
      const props = o.props as Record<string, unknown> | undefined;
      if (o.type === "drawing" && typeof props?.texts === "string") {
        try {
          for (const t of JSON.parse(props.texts) as { text?: unknown }[]) if (typeof t?.text === "string") out.push(t.text);
        } catch {
          /* not readable */
        }
      }
      for (const k of ["content", "children", "rows", "cells"]) if (k in o) walk(o[k]);
    }
  };
  walk(blocks);
  return out.join(" ");
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export interface MergeResult {
  changed: boolean;
  conflicts: number;
}

export class Notebook {
  private recs = new Map<string, Rec>();
  private metaCache = new Map<string, PageMeta | null>();
  private textCache = new Map<string, string>();
  private linkCache = new Map<string, string[]>();
  private lastSnapshot = new Map<string, number>();
  private historyWrites = new Map<string, Promise<void>>();
  private listeners = new Set<(origin: "local" | "remote") => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private dirty = false;
  private lastDiskText: string | null = null;
  private fileUrls = new Map<string, Promise<string>>();
  readonly clock: Clock;
  readonly storage: Storage;
  onSaveError: (e: unknown) => void = () => {};

  private constructor(storage: Storage, device: string) {
    this.storage = storage;
    this.clock = new Clock(device);
  }

  /** Opens (or starts) the notebook kept in `storage`. `seed` fills a brand-new one. */
  static async open(storage: Storage, seed?: (nb: Notebook) => void): Promise<Notebook> {
    let device = storage.local.get("deviceId");
    if (!device) {
      device = newDeviceId();
      storage.local.set("deviceId", device);
    }
    const nb = new Notebook(storage, device);
    const text = await storage.readNotebook();
    nb.lastDiskText = text;
    if (text) nb.merge(JSON.parse(text) as NotebookFile, { silent: true });
    else if (seed) {
      seed(nb);
      await nb.save();
    }
    return nb;
  }

  // ---------- reading ----------

  private live(id: string): Rec | null {
    const r = this.recs.get(id);
    if (!r || r.get("deleted")?.v === true || !r.has("kind")) return null;
    return r;
  }

  getPage(id: string): PageMeta | null {
    if (this.metaCache.has(id)) return this.metaCache.get(id)!;
    const r = this.live(id);
    let meta: PageMeta | null = null;
    if (r && id !== SETTINGS) {
      const val = (f: string) => r.get(f)?.v;
      const props: Record<string, PropertyValue> = {};
      let latest = "";
      for (const [f, c] of r) {
        if (f.startsWith("p:") && c.v !== null && c.v !== undefined) props[f.slice(2)] = c.v as PropertyValue;
        if (c.t > latest) latest = c.t;
      }
      meta = {
        id,
        parentId: (val("parentId") as string | null) ?? null,
        kind: val("kind") === "database" ? "database" : "page",
        title: (val("title") as string) ?? "",
        icon: (val("icon") as string | null) ?? null,
        schema: (val("schema") as PageMeta["schema"]) ?? null,
        props,
        position: (val("position") as number) ?? 0,
        createdAt: (val("createdAt") as string) ?? stampToIso(latest),
        updatedAt: stampToIso(latest),
        trashedAt: (val("trashedAt") as string | null) ?? null,
        locked: val("locked") === true,
        fullWidth: (val("fullWidth") as boolean | null | undefined) ?? null,
      };
    }
    this.metaCache.set(id, meta);
    return meta;
  }

  listPages(): PageMeta[] {
    const out: PageMeta[] = [];
    for (const id of this.recs.keys()) {
      const p = this.getPage(id);
      if (p) out.push(p);
    }
    return out.sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
  }

  getContent(id: string): unknown[] | null {
    const r = this.live(id);
    if (!r) return null;
    return (r.get("content")?.v as unknown[]) ?? [];
  }

  /** The readable words of a page body (cached). */
  textOf(id: string): string {
    if (!this.textCache.has(id)) this.textCache.set(id, extractText(this.getContent(id) ?? []));
    return this.textCache.get(id)!;
  }

  /** A database row's column values as words (tags, status, text…), so search finds them too. */
  private propText(page: PageMeta): string {
    const schema = page.parentId ? this.getPage(page.parentId)?.schema : null;
    if (!schema) return "";
    const out: string[] = [];
    for (const p of schema.properties) {
      const v = page.props[p.id];
      if (v === null || v === undefined || v === "" || p.type === "checkbox") continue;
      if (p.options) {
        const ids = Array.isArray(v) ? v : [v];
        for (const id of ids) {
          const o = p.options.find((x) => x.id === id);
          if (o) out.push(o.name);
        }
      } else out.push(String(v));
    }
    return out.join(" ");
  }

  /**
   * Searches every page's title, text and column values. All words must appear somewhere
   * ("quoted phrases" stay together). Title matches come first, then the most recently edited.
   */
  search(q: string, limit = 50): { id: string; snippet: string }[] {
    const terms = (q.toLowerCase().match(/"[^"]+"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, "")).filter(Boolean);
    if (!terms.length) return [];
    const hits: { id: string; snippet: string; score: number; updated: string }[] = [];
    for (const p of this.listPages()) {
      if (p.trashedAt) continue;
      const title = p.title.toLowerCase();
      const body = this.textOf(p.id);
      const props = this.propText(p);
      const hay = `${title}\n${body.toLowerCase()}\n${props.toLowerCase()}`;
      if (!terms.every((t) => hay.includes(t))) continue;
      const inTitle = terms.filter((t) => title.includes(t)).length;
      // Show the body around the first word that isn't just in the title.
      const lower = body.toLowerCase();
      const at = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
      const snippet =
        at !== undefined
          ? (at > 40 ? "…" : "") + body.slice(Math.max(0, at - 40), at + 120).trim() + (at + 120 < body.length ? "…" : "")
          : props;
      hits.push({ id: p.id, snippet, score: inTitle * 10 + (title === terms.join(" ") ? 50 : 0), updated: p.updatedAt });
    }
    hits.sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated));
    return hits.slice(0, limit).map(({ id, snippet }) => ({ id, snippet }));
  }

  getSetting<T = unknown>(key: string): T | null {
    return (this.recs.get(SETTINGS)?.get(key)?.v as T) ?? null;
  }

  // ---------- changing ----------

  private set(id: string, field: string, v: unknown, t: string, b?: string) {
    let r = this.recs.get(id);
    if (!r) this.recs.set(id, (r = new Map()));
    r.set(field, b === undefined ? { v, t } : { v, t, b });
    this.metaCache.delete(id);
    if (field === "content") {
      this.textCache.delete(id);
      this.linkCache.delete(id);
    }
  }

  private changed(origin: "local" | "remote") {
    this.dirty = true;
    this.scheduleSave();
    for (const l of this.listeners) l(origin);
  }

  setSetting(key: string, value: unknown) {
    this.set(SETTINGS, key, value, this.clock.tick());
    this.changed("local");
  }

  createPage(input: NewPage): PageMeta {
    this.writePage(input);
    this.changed("local");
    return this.getPage(input.id!)!;
  }

  /** Adds many pages at once (an import). */
  createMany(inputs: NewPage[]): number {
    for (const p of inputs) this.writePage(p);
    this.changed("local");
    return inputs.length;
  }

  private writePage(input: NewPage) {
    const id = (input.id ??= crypto.randomUUID());
    const t = this.clock.tick();
    const parentId = input.parentId ?? null;
    const position =
      input.position ??
      Math.max(0, ...this.listPages().filter((p) => p.parentId === parentId).map((p) => p.position)) + 1;
    this.set(id, "kind", input.kind ?? "page", t);
    this.set(id, "parentId", parentId, t);
    this.set(id, "title", input.title ?? "", t);
    this.set(id, "icon", input.icon ?? null, t);
    this.set(id, "schema", input.schema ?? null, t);
    this.set(id, "position", position, t);
    this.set(id, "createdAt", new Date().toISOString(), t);
    this.set(id, "trashedAt", null, t);
    for (const [k, v] of Object.entries(input.props ?? {})) this.set(id, `p:${k}`, v, t);
    if (input.content?.length) this.set(id, "content", input.content, t, "");
  }

  updatePage(id: string, patch: PagePatch): PageMeta | null {
    const r = this.live(id);
    if (!r) return null;
    const t = this.clock.tick();
    for (const f of ["parentId", "title", "icon", "schema", "position", "locked", "fullWidth"] as const) {
      if (f in patch && !same(r.get(f)?.v, patch[f])) this.set(id, f, patch[f] ?? null, t);
    }
    if (patch.props) {
      // Only the property values that actually changed, so edits on two devices to
      // different columns of the same row both survive a merge.
      const current = this.getPage(id)!.props;
      for (const [k, v] of Object.entries(patch.props)) if (!same(current[k], v)) this.set(id, `p:${k}`, v, t);
      for (const k of Object.keys(current)) if (!(k in patch.props)) this.set(id, `p:${k}`, null, t);
    }
    this.changed("local");
    return this.getPage(id);
  }

  setContent(id: string, content: unknown[]): boolean {
    const r = this.live(id);
    if (!r) return false;
    const prev = r.get("content");
    if (prev && same(prev.v, content)) return true;
    // Keep the version from before each editing session (at most one every 10 minutes).
    const now = Date.now();
    if (prev && Array.isArray(prev.v) && prev.v.length && now - (this.lastSnapshot.get(id) ?? 0) > 10 * 60_000) {
      this.lastSnapshot.set(id, now);
      void this.saveVersion(id, prev.v as unknown[], prev.t);
    }
    this.set(id, "content", content, this.clock.tick(), prev?.t ?? "");
    this.changed("local");
    return true;
  }

  private descendants(id: string): string[] {
    const children = new Map<string, string[]>();
    for (const [pid, r] of this.recs) {
      if (!this.live(pid)) continue;
      const parent = r.get("parentId")?.v as string | null;
      if (parent) children.set(parent, [...(children.get(parent) ?? []), pid]);
    }
    const out: string[] = [];
    const walk = (x: string) => {
      out.push(x);
      for (const c of children.get(x) ?? []) walk(c);
    };
    walk(id);
    return out;
  }

  /** Moves a page and everything inside it to the trash. */
  trashPage(id: string): string[] {
    const t = this.clock.tick();
    const when = new Date().toISOString();
    const ids = this.descendants(id);
    for (const x of ids) if (!this.getPage(x)?.trashedAt) this.set(x, "trashedAt", when, t);
    this.changed("local");
    return ids;
  }

  restorePage(id: string): string[] {
    const t = this.clock.tick();
    const ids = this.descendants(id);
    for (const x of ids) this.set(x, "trashedAt", null, t);
    const page = this.getPage(id);
    if (page?.parentId) {
      const parent = this.getPage(page.parentId);
      if (!parent || parent.trashedAt) this.set(id, "parentId", null, t);
    }
    this.changed("local");
    return ids;
  }

  /** Deletes a page and everything inside it for good. */
  deletePage(id: string): string[] {
    const t = this.clock.tick();
    const ids = this.descendants(id);
    for (const x of ids) {
      this.recs.set(x, new Map([["deleted", { v: true, t }]]));
      this.metaCache.delete(x);
      this.textCache.delete(x);
    }
    this.changed("local");
    return ids;
  }

  // ---------- links between pages ----------

  /** Pages this page links to (with @ links, or links copied from Notion). */
  linksFrom(id: string): string[] {
    if (!this.linkCache.has(id)) {
      const out = new Set<string>();
      const walk = (node: unknown) => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (node && typeof node === "object") {
          const o = node as Record<string, unknown>;
          if (typeof o.href === "string") {
            const m = o.href.match(/^#\/p\/([^/?#]+)/);
            if (m && m[1] !== id) out.add(m[1]);
          }
          // Task blocks point at their database row.
          const props = o.props as Record<string, unknown> | undefined;
          if (o.type === "task" && typeof props?.rowId === "string" && props.rowId) out.add(props.rowId);
          if (o.type === "database" && typeof props?.dbId === "string" && props.dbId && props.dbId !== id) out.add(props.dbId);
          for (const k of ["content", "children", "rows", "cells"]) if (k in o) walk(o[k]);
        }
      };
      walk(this.getContent(id) ?? []);
      this.linkCache.set(id, [...out]);
    }
    return this.linkCache.get(id)!;
  }

  /** Pages that link to this page. */
  backlinks(id: string): string[] {
    return this.listPages()
      .filter((p) => !p.trashedAt && this.linksFrom(p.id).includes(id))
      .map((p) => p.id);
  }

  // ---------- page history ----------
  // Earlier versions of each page body are kept next to the notebook in history/<page>.json
  // (on this device only; they aren't synced). The newest 50 versions per page are kept.

  private saveVersion(id: string, content: unknown[], stamp: string): Promise<void> {
    const prev = this.historyWrites.get(id) ?? Promise.resolve();
    const next = prev.then(async () => {
      try {
        const list = await this.history(id);
        if (list[0]?.content && same(list[0].content, content)) return;
        list.unshift({ at: stampToIso(stamp), content });
        await this.storage.writeFile(
          `history/${id}.json`,
          new Blob([JSON.stringify(list.slice(0, 50))], { type: "application/json" }),
        );
      } catch {
        /* history is a nice-to-have; never block saving */
      }
    });
    this.historyWrites.set(id, next);
    return next;
  }

  /** Earlier versions of a page body, newest first. */
  async history(id: string): Promise<{ at: string; content: unknown[] }[]> {
    const blob = await this.storage.readFile(`history/${id}.json`);
    if (!blob) return [];
    try {
      return JSON.parse(await blob.text());
    } catch {
      return [];
    }
  }

  /** Puts an earlier version back (the current one is kept in history first). */
  async restoreVersion(id: string, content: unknown[]) {
    const cur = this.recs.get(id)?.get("content");
    if (cur && Array.isArray(cur.v) && cur.v.length) await this.saveVersion(id, cur.v as unknown[], cur.t);
    this.lastSnapshot.set(id, Date.now());
    this.setContent(id, content);
  }

  // ---------- files (images) ----------

  /** Saves an image next to the notebook and returns the address to put in a page. */
  async putFile(file: Blob, ext: string): Promise<string> {
    const name = `${crypto.randomUUID()}.${ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "bin"}`;
    await this.storage.writeFile(`uploads/${name}`, file);
    return FILE_PREFIX + name;
  }

  /** Turns a stored address into one the browser can show. */
  resolveFileUrl(url: string): Promise<string> {
    if (!url.startsWith(FILE_PREFIX)) return Promise.resolve(url);
    if (!this.fileUrls.has(url)) {
      const name = url.slice(FILE_PREFIX.length);
      this.fileUrls.set(
        url,
        this.storage.readFile(`uploads/${name}`).then((b) => (b ? URL.createObjectURL(b) : "")),
      );
    }
    return this.fileUrls.get(url)!;
  }

  // ---------- saving & merging ----------

  subscribe(fn: (origin: "local" | "remote") => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  toFile(): NotebookFile {
    const records: NotebookFile["records"] = {};
    for (const [id, r] of this.recs) {
      const out: NotebookFile["records"][string] = {};
      for (const [f, c] of r) out[f] = c.b === undefined ? [c.v, c.t] : [c.v, c.t, c.b];
      records[id] = out;
    }
    return { format: "notebook", version: 1, records };
  }

  /** Brings in another copy of this notebook (another device, a backup…). Newest change wins. */
  merge(file: NotebookFile, opts: { silent?: boolean } = {}): MergeResult {
    if (file?.format !== "notebook") throw new Error("Not a notebook file");
    let changed = false;
    let conflicts = 0;
    for (const [id, fields] of Object.entries(file.records)) {
      const local = this.recs.get(id);
      const remoteDeleted = fields.deleted?.[0] === true;
      if (remoteDeleted) {
        if (local?.get("deleted")?.v !== true) {
          this.recs.set(id, new Map([["deleted", { v: true, t: fields.deleted[1] }]]));
          this.metaCache.delete(id);
          this.textCache.delete(id);
          this.linkCache.delete(id);
          changed = true;
        }
        continue;
      }
      if (local?.get("deleted")?.v === true) continue;
      for (const [f, cell] of Object.entries(fields)) {
        const [v, t, b] = cell;
        this.clock.observe(t);
        const mine = local?.get(f);
        if (mine && mine.t >= t) {
          if (f === "content" && mine.t !== t) conflicts += this.maybeConflict(id, { v, t, b }, mine);
          continue;
        }
        if (f === "content" && mine) conflicts += this.maybeConflict(id, mine, { v, t, b });
        this.set(id, f, v, t, b);
        changed = true;
      }
    }
    if (changed && !opts.silent) this.changed("remote");
    return { changed, conflicts };
  }

  /**
   * `loser` is about to be replaced by (or was beaten by) `winner`. If the losing body was written
   * on this device and the winner wasn't based on it, both were edited separately: keep the loser.
   */
  private maybeConflict(id: string, loser: Cell, winner: Cell): number {
    const me = this.clock.device;
    if (parse(loser.t).device !== me) return 0;
    // Two versions both written here happened one after the other (e.g. restoring an old backup).
    if (parse(winner.t).device === me) return 0;
    if (winner.b === loser.t) return 0;
    const copyId = `conflict-${loser.t}`;
    if (this.recs.has(copyId)) return 0;
    const page = this.getPage(id);
    if (!page) return 0;
    this.writePage({
      id: copyId,
      parentId: page.parentId,
      kind: "page",
      title: `${page.title || "Untitled"} (conflicted copy)`,
      icon: page.icon,
      props: page.props,
      content: loser.v as unknown[],
    });
    return 1;
  }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save(), 400);
  }

  /**
   * Writes the notebook to storage. If something else changed the file since we last read it
   * (the desktop app and a browser using the same folder, or a synced folder), merge that first.
   */
  save(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saving = this.saving.then(async () => {
      try {
        await this.pullFromStorage();
        if (!this.dirty) return;
        this.dirty = false;
        const text = JSON.stringify(this.toFile());
        await this.storage.writeNotebook(text);
        this.lastDiskText = text;
      } catch (e) {
        this.dirty = true;
        this.onSaveError(e);
      }
    });
    return this.saving;
  }

  /** Picks up changes another app made to the same notebook file. */
  async pullFromStorage(): Promise<boolean> {
    const disk = await this.storage.readNotebook();
    if (disk === null || disk === this.lastDiskText) return false;
    this.lastDiskText = disk;
    const { changed, conflicts } = this.merge(JSON.parse(disk) as NotebookFile);
    if (conflicts) this.dirty = true;
    if (changed) this.dirty = true; // our copy now differs from the file; write the merged result
    return changed;
  }
}
