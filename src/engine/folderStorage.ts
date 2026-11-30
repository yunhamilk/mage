// Notes kept in a real folder on the computer, picked by the person (Chrome and Edge only).
// The folder holds notebook.json and an uploads/ folder, the same layout the desktop app uses.
import { idbGet, idbSet } from "./browserStorage.ts";
import { localStorageKV, type Storage } from "./storage.ts";

// The parts of the File System Access API we use (not yet in TypeScript's built-in types).
type Permission = "granted" | "denied" | "prompt";
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: "readwrite" }): Promise<Permission>;
  requestPermission(o: { mode: "readwrite" }): Promise<Permission>;
}
declare global {
  interface Window {
    showDirectoryPicker?: (o?: { id?: string; mode?: "readwrite"; startIn?: string }) => Promise<DirHandle>;
  }
}

export const canUseFolders = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

async function readText(dir: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(name);
    return await (await fh.getFile()).text();
  } catch (e) {
    if ((e as DOMException).name === "NotFoundError") return null;
    throw e;
  }
}

async function write(dir: FileSystemDirectoryHandle, name: string, data: Blob | string) {
  const fh = await dir.getFileHandle(name, { create: true });
  // The browser writes to a temporary copy and swaps it in on close(), so a crash
  // halfway through never leaves a broken file.
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

function folderStorage(dir: DirHandle): Storage {
  const uploads = () => dir.getDirectoryHandle("uploads", { create: true });
  const sub = (name: string) => {
    const i = name.lastIndexOf("/");
    return i < 0
      ? Promise.resolve({ folder: dir as FileSystemDirectoryHandle, file: name })
      : dir.getDirectoryHandle(name.slice(0, i), { create: true }).then((folder) => ({ folder, file: name.slice(i + 1) }));
  };
  return {
    kind: "folder",
    label: `Folder "${dir.name}"`,
    readNotebook: () => readText(dir, "notebook.json"),
    writeNotebook: (json) => write(dir, "notebook.json", json),
    async readFile(name) {
      try {
        const { folder, file } = await sub(name);
        return await (await folder.getFileHandle(file)).getFile();
      } catch {
        return null;
      }
    },
    async writeFile(name, data) {
      const { folder, file } = await sub(name);
      await write(folder, file, data);
    },
    async listRoot() {
      const out: string[] = [];
      for await (const [name, handle] of dir.entries()) if (handle.kind === "file") out.push(name);
      return out;
    },
    async listFiles() {
      const out: string[] = [];
      for await (const key of (await uploads()).keys()) out.push(`uploads/${key}`);
      return out;
    },
    local: localStorageKV(`notebook.folder.${dir.name}`),
  };
}

/** Asks the person to pick (or make) a folder. Must run from a click. */
export async function pickFolder(): Promise<Storage> {
  const dir = await window.showDirectoryPicker!({ id: "notebook", mode: "readwrite", startIn: "documents" });
  await idbSet("handles", "folder", dir);
  return folderStorage(dir);
}

/**
 * Reopens the folder used last time. Browsers forget permission between visits, so this may
 * report "needs-permission"; then `reconnectFolder()` has to be called from a click.
 */
export async function savedFolder(): Promise<{ status: "ok"; storage: Storage } | { status: "needs-permission"; name: string } | null> {
  const dir = await idbGet<DirHandle>("handles", "folder");
  if (!dir) return null;
  const perm = await dir.queryPermission({ mode: "readwrite" });
  if (perm === "granted") return { status: "ok", storage: folderStorage(dir) };
  return { status: "needs-permission", name: dir.name };
}

export async function reconnectFolder(): Promise<Storage | null> {
  const dir = await idbGet<DirHandle>("handles", "folder");
  if (!dir) return null;
  const perm = await dir.requestPermission({ mode: "readwrite" });
  return perm === "granted" ? folderStorage(dir) : null;
}
