// "Download backup" and "Restore from backup". A backup is a .zip with notebook.json and the
// uploads/ folder: the same layout as a notebook folder, so it can also be unzipped and opened.
import { strToU8, unzipSync, zipSync } from "fflate";
import type { Notebook, NotebookFile } from "./notebook.ts";
import { today } from "../lib/dates.ts";

export async function makeBackup(nb: Notebook): Promise<Blob> {
  await nb.save();
  const files: Record<string, Uint8Array> = {
    "notebook.json": strToU8(JSON.stringify(nb.toFile())),
  };
  for (const name of await nb.storage.listFiles()) {
    const blob = await nb.storage.readFile(name);
    if (blob) files[name] = new Uint8Array(await blob.arrayBuffer());
  }
  // Images are already compressed, so only squeeze the text.
  return new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" });
}

export async function downloadBackup(nb: Notebook) {
  const blob = await makeBackup(nb);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Notebook backup ${today()}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  nb.storage.local.set("lastBackup", new Date().toISOString());
}

/**
 * Brings a backup back in. It's merged, not swapped: pages you made since the backup stay,
 * and pages in the backup come back (unless you deleted them forever).
 */
export async function restoreBackup(nb: Notebook, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let json: string;
  const files: [string, Uint8Array][] = [];
  if (file.name.toLowerCase().endsWith(".json")) json = new TextDecoder().decode(bytes);
  else {
    const all = unzipSync(bytes);
    const key = Object.keys(all).find((k) => k.endsWith("notebook.json"));
    if (!key) throw new Error("That zip doesn't contain a notebook.json");
    json = new TextDecoder().decode(all[key]);
    const root = key.slice(0, -"notebook.json".length);
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith(root + "uploads/") && !k.endsWith("/")) files.push([k.slice(root.length), v]);
    }
  }
  for (const [name, data] of files) {
    if (!(await nb.storage.readFile(name))) await nb.storage.writeFile(name, new Blob([data as BlobPart]));
  }
  const result = nb.merge(JSON.parse(json) as NotebookFile);
  await nb.save();
  return result;
}

export function daysSinceBackup(nb: Notebook): number | null {
  const last = nb.storage.local.get("lastBackup");
  if (!last) return null;
  return Math.floor((Date.now() - new Date(last).getTime()) / 86_400_000);
}
