// The web API. The browser app calls these /api routes to load and save pages.
import express from "express";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Db } from "./db.ts";
import { registerGoogle } from "./google.ts";

const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function createApp(db: Db, opts: { uploadsDir?: string } = {}) {
  const app = express();

  // Imports can be big (a whole Notion workspace), so this route gets a larger size limit.
  app.post("/api/import", express.json({ limit: "200mb" }), (req, res) => {
    const pages = req.body?.pages;
    if (!Array.isArray(pages)) return res.status(400).json({ error: "Expected pages" });
    res.status(201).json({ count: db.createMany(pages) });
  });

  app.use(express.json({ limit: "10mb" }));

  app.get("/api/pages", (_req, res) => {
    res.json(db.listPages());
  });

  app.post("/api/pages", (req, res) => {
    res.status(201).json(db.createPage(req.body ?? {}));
  });

  app.get("/api/pages/:id", (req, res) => {
    const page = db.getPage(req.params.id);
    if (!page) return res.status(404).json({ error: "Not found" });
    res.json(page);
  });

  app.patch("/api/pages/:id", (req, res) => {
    const page = db.updatePage(req.params.id, req.body ?? {});
    if (!page) return res.status(404).json({ error: "Not found" });
    res.json(page);
  });

  app.get("/api/pages/:id/content", (req, res) => {
    const content = db.getContent(req.params.id);
    if (!content) return res.status(404).json({ error: "Not found" });
    res.json(content);
  });

  app.put("/api/pages/:id/content", (req, res) => {
    if (!Array.isArray(req.body)) return res.status(400).json({ error: "Expected an array" });
    if (!db.setContent(req.params.id, req.body)) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true });
  });

  app.post("/api/pages/:id/trash", (req, res) => {
    res.json({ ids: db.trashPage(req.params.id) });
  });

  app.post("/api/pages/:id/restore", (req, res) => {
    res.json({ ids: db.restorePage(req.params.id) });
  });

  app.delete("/api/pages/:id", (req, res) => {
    res.json({ ids: db.deletePage(req.params.id) });
  });

  app.get("/api/search", (req, res) => {
    const q = String(req.query.q ?? "").trim();
    res.json(q ? db.search(q) : []);
  });

  // Images pasted or dropped into a page are saved as files next to the database.
  if (opts.uploadsDir) {
    const dir = opts.uploadsDir;
    mkdirSync(dir, { recursive: true });
    app.post("/api/uploads", express.raw({ type: () => true, limit: "25mb" }), (req, res) => {
      const ext = IMAGE_TYPES[String(req.headers["content-type"])];
      if (!ext) return res.status(415).json({ error: "Unsupported file type" });
      const name = `${randomUUID()}.${ext}`;
      writeFileSync(join(dir, name), req.body as Buffer);
      res.status(201).json({ url: `/api/uploads/${name}` });
    });
    app.use("/api/uploads", express.static(dir, { maxAge: "365d", immutable: true }));
  }

  registerGoogle(app, db);

  return app;
}
