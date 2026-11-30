// Where a notebook is kept. The engine doesn't care which one it gets:
//   - browser storage (IndexedDB), any browser
//   - a folder on disk picked in Chrome/Edge (File System Access)
//   - a folder on disk in the desktop app
// Each keeps the same two things: "notebook.json" (all text and settings) and "uploads/<name>"
// files (images). A folder made by one can be opened by the others.

export type StorageKind = "browser" | "folder" | "desktop" | "memory";

export interface Storage {
  kind: StorageKind;
  /** Words for Settings, e.g. "This browser" or a folder name. */
  label: string;
  readNotebook(): Promise<string | null>;
  writeNotebook(json: string): Promise<void>;
  readFile(name: string): Promise<Blob | null>;
  writeFile(name: string, data: Blob): Promise<void>;
  listFiles(): Promise<string[]>;
  /** Files directly in the notebook folder (for syncing through a synced folder). Folders only. */
  listRoot?(): Promise<string[]>;
  /** Small per-device values that never sync (device id, last backup time…). */
  local: {
    get(key: string): string | null;
    set(key: string, value: string | null): void;
  };
}

export function memoryStorage(initial: string | null = null): Storage & { files: Map<string, Blob>; json: string | null } {
  const files = new Map<string, Blob>();
  const local = new Map<string, string>();
  const s = {
    kind: "memory" as const,
    label: "Memory",
    json: initial,
    files,
    async readNotebook() {
      return s.json;
    },
    async writeNotebook(json: string) {
      s.json = json;
    },
    async readFile(name: string) {
      return files.get(name) ?? null;
    },
    async writeFile(name: string, data: Blob) {
      files.set(name, data);
    },
    async listFiles() {
      return [...files.keys()];
    },
    local: {
      get: (k: string) => local.get(k) ?? null,
      set: (k: string, v: string | null) => (v === null ? local.delete(k) : local.set(k, v)),
    },
  };
  return s;
}

/** Per-device values kept in this browser's localStorage, separate for each notebook. */
export function localStorageKV(prefix: string): Storage["local"] {
  return {
    get(key) {
      try {
        return localStorage.getItem(`${prefix}.${key}`);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        if (value === null) localStorage.removeItem(`${prefix}.${key}`);
        else localStorage.setItem(`${prefix}.${key}`, value);
      } catch {
        /* ignore */
      }
    },
  };
}
