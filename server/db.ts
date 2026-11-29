// All reading and writing of the SQLite file happens here.
// To move to a hosted database later (e.g. Postgres), this is the only file to rewrite.
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { NewPage, PageMeta, PagePatch } from "../src/lib/types.ts";

interface Row {
  id: string;
  parent_id: string | null;
  kind: string;
  title: string;
  icon: string | null;
  schema: string | null;
  props: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  trashed_at: string | null;
}

const MIGRATIONS: string[] = [
  `CREATE TABLE pages (
     id TEXT PRIMARY KEY,
     parent_id TEXT,
     kind TEXT NOT NULL DEFAULT 'page',
     title TEXT NOT NULL DEFAULT '',
     icon TEXT,
     content TEXT NOT NULL DEFAULT '[]',
     plain_text TEXT NOT NULL DEFAULT '',
     schema TEXT,
     props TEXT,
     position REAL NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     trashed_at TEXT
   );
   CREATE INDEX pages_parent ON pages(parent_id);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // Add new migrations to the end of this list; never edit old ones.
];

function toMeta(r: Row): PageMeta {
  return {
    id: r.id,
    parentId: r.parent_id,
    kind: r.kind === "database" ? "database" : "page",
    title: r.title,
    icon: r.icon,
    schema: r.schema ? JSON.parse(r.schema) : null,
    props: r.props ? JSON.parse(r.props) : {},
    position: r.position,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    trashedAt: r.trashed_at,
  };
}

/** Pulls the readable words out of an editor document so search can find them. */
export function extractText(blocks: unknown): string {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      if (o.type === "text" && typeof o.text === "string") out.push(o.text);
      for (const k of ["content", "children", "rows", "cells"]) if (k in o) walk(o[k]);
    }
  };
  walk(blocks);
  return out.join(" ");
}

const META_COLUMNS =
  "id, parent_id, kind, title, icon, schema, props, position, created_at, updated_at, trashed_at";

export function openDb(file: string) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  // Run any migrations that haven't been applied yet.
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number })
    .user_version;
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec("BEGIN");
    db.exec(MIGRATIONS[i]);
    db.exec(`PRAGMA user_version = ${i + 1}`);
    db.exec("COMMIT");
  }

  const now = () => new Date().toISOString();

  const descendants = (id: string): string[] => {
    const rows = db
      .prepare(
        `WITH RECURSIVE tree(id) AS (
           SELECT id FROM pages WHERE id = ?
           UNION ALL SELECT p.id FROM pages p JOIN tree t ON p.parent_id = t.id
         ) SELECT id FROM tree`,
      )
      .all(id) as { id: string }[];
    return rows.map((r) => r.id);
  };

  const api = {
    listPages(): PageMeta[] {
      const rows = db
        .prepare(`SELECT ${META_COLUMNS} FROM pages ORDER BY position, created_at`)
        .all() as unknown as Row[];
      return rows.map(toMeta);
    },

    getPage(id: string): PageMeta | null {
      const r = db.prepare(`SELECT ${META_COLUMNS} FROM pages WHERE id = ?`).get(id) as
        | Row
        | undefined;
      return r ? toMeta(r) : null;
    },

    getContent(id: string): unknown[] | null {
      const r = db.prepare("SELECT content FROM pages WHERE id = ?").get(id) as
        | { content: string }
        | undefined;
      return r ? JSON.parse(r.content) : null;
    },

    setContent(id: string, content: unknown[]): boolean {
      const res = db
        .prepare("UPDATE pages SET content = ?, plain_text = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(content), extractText(content), now(), id);
      return res.changes > 0;
    },

    createPage(input: NewPage): PageMeta {
      const id = input.id ?? randomUUID();
      const t = now();
      const position =
        input.position ??
        ((
          db
            .prepare(
              "SELECT COALESCE(MAX(position), 0) + 1 AS p FROM pages WHERE parent_id IS ?",
            )
            .get(input.parentId ?? null) as { p: number }
        ).p);
      const content = input.content ?? [];
      db.prepare(
        `INSERT INTO pages (id, parent_id, kind, title, icon, content, plain_text, schema, props, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.parentId ?? null,
        input.kind ?? "page",
        input.title ?? "",
        input.icon ?? null,
        JSON.stringify(content),
        extractText(content),
        input.schema ? JSON.stringify(input.schema) : null,
        input.props ? JSON.stringify(input.props) : null,
        position,
        t,
        t,
      );
      return api.getPage(id)!;
    },

    /** Saves many pages at once (all or nothing), e.g. for an import. */
    createMany(inputs: NewPage[]): number {
      db.exec("BEGIN");
      try {
        for (const p of inputs) api.createPage(p);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return inputs.length;
    },

    updatePage(id: string, patch: PagePatch): PageMeta | null {
      const sets: string[] = [];
      const vals: (string | number | null)[] = [];
      const add = (col: string, v: string | number | null) => {
        sets.push(`${col} = ?`);
        vals.push(v);
      };
      if ("parentId" in patch) add("parent_id", patch.parentId ?? null);
      if ("title" in patch) add("title", patch.title ?? "");
      if ("icon" in patch) add("icon", patch.icon ?? null);
      if ("schema" in patch) add("schema", patch.schema ? JSON.stringify(patch.schema) : null);
      if ("props" in patch) add("props", JSON.stringify(patch.props ?? {}));
      if ("position" in patch) add("position", patch.position ?? 0);
      add("updated_at", now());
      db.prepare(`UPDATE pages SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
      return api.getPage(id);
    },

    /** Moves a page and everything inside it to the trash. Returns the affected ids. */
    trashPage(id: string): string[] {
      const ids = descendants(id);
      const t = now();
      const stmt = db.prepare("UPDATE pages SET trashed_at = ? WHERE id = ? AND trashed_at IS NULL");
      for (const x of ids) stmt.run(t, x);
      return ids;
    },

    restorePage(id: string): string[] {
      const ids = descendants(id);
      const stmt = db.prepare("UPDATE pages SET trashed_at = NULL WHERE id = ?");
      for (const x of ids) stmt.run(x);
      // If its parent is still in the trash, put it back at the top level.
      const page = api.getPage(id);
      if (page?.parentId) {
        const parent = api.getPage(page.parentId);
        if (!parent || parent.trashedAt) api.updatePage(id, { parentId: null });
      }
      return ids;
    },

    /** Permanently deletes a page and everything inside it. */
    deletePage(id: string): string[] {
      const ids = descendants(id);
      const stmt = db.prepare("DELETE FROM pages WHERE id = ?");
      for (const x of ids) stmt.run(x);
      return ids;
    },

    search(q: string, limit = 20): { id: string; snippet: string }[] {
      const like = `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
      const rows = db
        .prepare(
          `SELECT id, title, plain_text FROM pages
           WHERE trashed_at IS NULL AND (title LIKE ? ESCAPE '\\' OR plain_text LIKE ? ESCAPE '\\')
           ORDER BY (title LIKE ? ESCAPE '\\') DESC, updated_at DESC LIMIT ?`,
        )
        .all(like, like, like, limit) as { id: string; title: string; plain_text: string }[];
      return rows.map((r) => {
        const i = r.plain_text.toLowerCase().indexOf(q.toLowerCase());
        const snippet = i < 0 ? "" : r.plain_text.slice(Math.max(0, i - 40), i + q.length + 60);
        return { id: r.id, snippet };
      });
    },

    getSettings(): Record<string, string> {
      const rows = db.prepare("SELECT key, value FROM settings").all() as {
        key: string;
        value: string;
      }[];
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },

    setSetting(key: string, value: string | null) {
      if (value === null) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
      else
        db.prepare(
          "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(key, value);
    },

    isEmpty(): boolean {
      return (db.prepare("SELECT COUNT(*) AS n FROM pages").get() as { n: number }).n === 0;
    },

    close() {
      db.close();
    },
  };
  return api;
}

export type Db = ReturnType<typeof openDb>;
