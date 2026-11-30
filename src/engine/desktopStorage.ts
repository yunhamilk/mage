// Notes kept in a folder by the desktop app. The app's preload script (electron/preload.cjs)
// provides `window.notebookDesktop`; only these few file operations are exposed to the page.
import type { Storage } from "./storage.ts";

export interface DesktopBridge {
  folder(): Promise<string>;
  chooseFolder(): Promise<string | null>;
  readText(name: string): Promise<string | null>;
  writeText(name: string, text: string): Promise<void>;
  readBytes(name: string): Promise<Uint8Array | null>;
  writeBytes(name: string, bytes: Uint8Array): Promise<void>;
  list(dir: string): Promise<string[]>;
  /** Downloads a calendar link (desktop apps aren't blocked the way web pages are). */
  fetchText(url: string): Promise<string>;
  /** Talks to a WebDAV sync server from the app, so the server needn't allow web pages (CORS). */
  http?(url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array }): Promise<{ status: number; body: Uint8Array }>;
  /** Brings the window back (e.g. clicking a notification while it's hidden). */
  show?(): Promise<void>;
  getOpenAtLogin?(): Promise<boolean>;
  setOpenAtLogin?(on: boolean): Promise<void>;
}

declare global {
  interface Window {
    notebookDesktop?: DesktopBridge;
  }
}

export const desktopBridge = (): DesktopBridge | null =>
  typeof window !== "undefined" ? (window.notebookDesktop ?? null) : null;

const LOCAL_KEY = "notebook.desktop";

export function desktopStorage(bridge: DesktopBridge): Storage {
  return {
    kind: "desktop",
    label: "Folder on this computer",
    readNotebook: () => bridge.readText("notebook.json"),
    writeNotebook: (json) => bridge.writeText("notebook.json", json),
    async readFile(name) {
      const bytes = await bridge.readBytes(name);
      return bytes ? new Blob([bytes as BlobPart]) : null;
    },
    async writeFile(name, data) {
      await bridge.writeBytes(name, new Uint8Array(await data.arrayBuffer()));
    },
    async listRoot() {
      return bridge.list("");
    },
    async listFiles() {
      return (await bridge.list("uploads")).map((n) => `uploads/${n}`);
    },
    local: {
      get(key) {
        try {
          return localStorage.getItem(`${LOCAL_KEY}.${key}`);
        } catch {
          return null;
        }
      },
      set(key, value) {
        try {
          if (value === null) localStorage.removeItem(`${LOCAL_KEY}.${key}`);
          else localStorage.setItem(`${LOCAL_KEY}.${key}`, value);
        } catch {
          /* ignore */
        }
      },
    },
  };
}
