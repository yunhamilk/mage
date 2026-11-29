// Starts the API server. In development Vite serves the app on :5174 and forwards /api here.
import { mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { seed } from "./seed.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dbFile = process.env.NOTEBOOK_DB ?? join(root, "data", "notebook.db");
const port = Number(process.env.PORT ?? 3001);

mkdirSync(dirname(dbFile), { recursive: true });
const db = openDb(dbFile);
if (db.isEmpty()) seed(db);

const app = createApp(db, { uploadsDir: join(dirname(dbFile), "uploads") });

// `npm start` builds the app into dist/ and serves it from here, so only one process is needed.
const dist = join(root, "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

app.listen(port, () => {
  console.log(`Notebook API on http://localhost:${port} (data: ${dbFile})`);
});
