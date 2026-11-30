// Sync between devices without a server. Every device keeps its own full copy of the notebook and
// puts it in a shared place as its own file, "notebook-<device>.json". To sync, a device reads the
// other devices' files, merges them in (newest change per field wins; clashing page bodies keep a
// conflicted copy), then writes its own file. Because each device only ever writes its own file,
// two devices can never overwrite each other.
//
// The shared place can be the user's Google Drive (website), their own WebDAV server (webdav.ts),
// or a folder that's already synced between computers, like iCloud Drive, Dropbox or Google Drive
// for desktop (desktop app). Any of them can be locked with a passphrase (syncLock.ts).
import type { Notebook, NotebookFile } from "./notebook.ts";

export interface SyncTarget {
  /** Names of the files in the shared place. */
  list(): Promise<string[]>;
  read(name: string): Promise<string | Blob | null>;
  write(name: string, data: string | Blob): Promise<void>;
  /** Whether images (uploads/…) should be copied too (not needed when the target is the notebook folder itself). */
  images?: boolean;
}

export interface SyncResult {
  devices: number; // other devices seen
  changed: boolean; // something arrived from another device
  conflicts: number;
  imagesUp: number;
  imagesDown: number;
}

const PEER = /^notebook-([A-Za-z0-9]+)\.json$/;
const UPLOAD_PREFIX = "upload-";

/** What this device last wrote, so it doesn't upload again when nothing changed. */
const lastWritten = new WeakMap<Notebook, string>();

export interface SyncOptions {
  /** Upload every image and this device's notes even if they're already there (after the lock
   * was turned on or off, so nothing is left in the old form). */
  rewrite?: boolean;
}

export async function syncWith(nb: Notebook, target: SyncTarget, options: SyncOptions = {}): Promise<SyncResult> {
  const names = await target.list();
  const mine = `notebook-${nb.clock.device}.json`;
  let changed = false;
  let conflicts = 0;
  let devices = 0;
  for (const name of names) {
    if (!PEER.test(name) || name === mine) continue;
    const data = await target.read(name);
    if (!data) continue;
    const text = typeof data === "string" ? data : await data.text();
    try {
      const r = nb.merge(JSON.parse(text) as NotebookFile);
      devices++;
      changed ||= r.changed;
      conflicts += r.conflicts;
    } catch {
      /* a half-written or damaged file from another device: skip it this time */
    }
  }

  let imagesUp = 0;
  let imagesDown = 0;
  if (target.images) {
    const remote = new Set(names.filter((n) => n.startsWith(UPLOAD_PREFIX)).map((n) => n.slice(UPLOAD_PREFIX.length)));
    const local = (await nb.storage.listFiles()).filter((n) => n.startsWith("uploads/")).map((n) => n.slice("uploads/".length));
    for (const name of local) {
      if (remote.has(name) && !options.rewrite) continue;
      const blob = await nb.storage.readFile(`uploads/${name}`);
      if (blob) {
        await target.write(UPLOAD_PREFIX + name, blob);
        imagesUp++;
      }
    }
    const have = new Set(local);
    for (const name of remote) {
      if (have.has(name)) continue;
      const data = await target.read(UPLOAD_PREFIX + name);
      if (data) {
        await nb.storage.writeFile(`uploads/${name}`, typeof data === "string" ? new Blob([data]) : data);
        imagesDown++;
      }
    }
  }

  const text = JSON.stringify(nb.toFile());
  if (options.rewrite || lastWritten.get(nb) !== text || !names.includes(mine)) {
    await target.write(mine, text);
    lastWritten.set(nb, text);
  }
  await nb.save();
  return { devices, changed, conflicts, imagesUp, imagesDown };
}

/** An in-memory shared place, for tests. */
export function memoryTarget(images = true): SyncTarget & { files: Map<string, string | Blob> } {
  const files = new Map<string, string | Blob>();
  return {
    files,
    images,
    list: async () => [...files.keys()],
    read: async (n) => files.get(n) ?? null,
    write: async (n, d) => {
      files.set(n, d);
    },
  };
}
