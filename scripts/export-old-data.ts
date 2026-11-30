// One-time move from the old version (data/notebook.db, used until Nov 2026) to the new
// notebook folder format. The old file is only read, never changed.
//
//   npm run export-old-data                    → ~/Documents/Notebook
//   npm run export-old-data -- /some/folder    → that folder
//
// Then open that folder from the app (desktop app, or "A folder on this computer" in Chrome/Edge),
// or use Settings → Restore from backup with the .zip this also makes.
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { Notebook } from "../src/engine/notebook.ts";
import { memoryStorage } from "../src/engine/storage.ts";
import type { NewPage } from "../src/lib/types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const oldData = process.env.OLD_DATA ?? join(root, "data");
const oldDb = join(oldData, "notebook.db");
const oldUploads = join(oldData, "uploads");
const target = process.argv[2] ?? join(homedir(), "Documents", "Notebook");

if (!existsSync(oldDb)) {
  console.log(`No old data found at ${oldDb}. Nothing to do.`);
  process.exit(0);
}
if (existsSync(join(target, "notebook.json"))) {
  console.error(`${target} already has a notebook.json. Choose an empty folder:\n  npm run export-old-data -- /path/to/folder`);
  process.exit(1);
}

const db = new DatabaseSync(oldDb, { readOnly: true });
const rows = db
  .prepare("SELECT id, parent_id, kind, title, icon, content, schema, props, position, trashed_at FROM pages ORDER BY position")
  .all() as Record<string, string | number | null>[];

// Old pages pointed at images as /api/uploads/<name>; the new format uses notebook://uploads/<name>.
const fixUrls = (json: string) => json.replaceAll('"/api/uploads/', '"notebook://uploads/');

const nb = await Notebook.open(memoryStorage());
const pages: NewPage[] = rows.map((r) => ({
  id: String(r.id),
  parentId: (r.parent_id as string | null) ?? null,
  kind: r.kind === "database" ? "database" : "page",
  title: String(r.title ?? ""),
  icon: (r.icon as string | null) ?? null,
  schema: r.schema ? JSON.parse(String(r.schema)) : null,
  props: r.props ? JSON.parse(String(r.props)) : {},
  content: JSON.parse(fixUrls(String(r.content ?? "[]"))),
  position: Number(r.position ?? 0),
}));
nb.createMany(pages);
// Keep things that were in the trash in the trash.
for (const r of rows) if (r.trashed_at) nb.trashPage(String(r.id));

mkdirSync(join(target, "uploads"), { recursive: true });
const json = JSON.stringify(nb.toFile());
writeFileSync(join(target, "notebook.json"), json);
const zipFiles: Record<string, Uint8Array> = { "notebook.json": strToU8(json) };
let images = 0;
if (existsSync(oldUploads)) {
  for (const name of readdirSync(oldUploads)) {
    copyFileSync(join(oldUploads, name), join(target, "uploads", name));
    zipFiles[`uploads/${name}`] = new Uint8Array(readFileSync(join(oldUploads, name)));
    images++;
  }
}
const zipPath = join(target, "..", "Notebook backup (from old version).zip");
writeFileSync(zipPath, zipSync(zipFiles, { level: 0 }));

console.log(`Moved ${pages.length} pages and ${images} images.`);
console.log(`  Folder: ${target}`);
console.log(`  Backup: ${zipPath}`);
