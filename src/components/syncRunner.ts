// Runs sync in the background: every minute, when you come back to the app, and shortly after
// you change something. Shows its state in the sidebar ("Synced 2 min ago").
import { create } from "zustand";
import { notebook } from "../engine/workspace.ts";
import { syncWith, type SyncTarget } from "../engine/sync.ts";
import { SignInNeeded, driveTarget, folderTarget } from "../engine/syncTargets.ts";
import { googleState } from "../lib/calendar/google.ts";
import { useStore } from "../store.ts";

export type SyncMode = "drive" | "folder" | null;

interface SyncState {
  mode: SyncMode;
  status: "off" | "syncing" | "ok" | "needs-sign-in" | "error";
  last: number | null;
  message: string | null;
  devices: number;
}

export const useSync = create<SyncState>(() => ({ mode: null, status: "off", last: null, message: null, devices: 0 }));

const MODE_KEY = "sync.mode";

export function syncMode(): SyncMode {
  try {
    const m = notebook().storage.local.get(MODE_KEY);
    return m === "drive" || m === "folder" ? m : null;
  } catch {
    return null;
  }
}

export function setSyncMode(mode: SyncMode) {
  notebook().storage.local.set(MODE_KEY, mode);
  useSync.setState({ mode, status: mode ? "ok" : "off", message: null });
  if (mode) void syncNow();
}

let running: Promise<void> | null = null;

export async function syncNow(): Promise<void> {
  if (running) return running;
  const mode = syncMode();
  if (!mode || notebook().getSetting<boolean>("privacy.offline") === true) {
    useSync.setState({ mode, status: "off" });
    return;
  }
  running = (async () => {
    useSync.setState({ mode, status: "syncing" });
    try {
      let target: SyncTarget | null;
      if (mode === "drive") {
        if (googleState("drive") !== "connected") throw new SignInNeeded("Google Drive needs reconnecting");
        target = await driveTarget();
      } else target = folderTarget(notebook().storage);
      if (!target) throw new Error("This kind of storage can't sync through a folder.");
      const r = await syncWith(notebook(), target);
      if (r.changed) await useStore.getState().load();
      useSync.setState({ status: "ok", last: Date.now(), message: r.conflicts ? `${r.conflicts} page(s) changed on two devices; both versions kept.` : null, devices: r.devices });
    } catch (e) {
      if (e instanceof SignInNeeded) useSync.setState({ status: "needs-sign-in", message: e.message });
      else useSync.setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      running = null;
    }
  })();
  return running;
}

let started = false;
let soon: ReturnType<typeof setTimeout> | null = null;

export function startSync() {
  if (started) return;
  started = true;
  useSync.setState({ mode: syncMode(), status: syncMode() ? "ok" : "off" });
  setTimeout(() => void syncNow(), 1500);
  setInterval(() => void syncNow(), 60_000);
  window.addEventListener("focus", () => void syncNow());
  // After you change something, sync a little later (not on every keystroke).
  notebook().subscribe((origin) => {
    if (origin !== "local" || !syncMode()) return;
    if (soon) clearTimeout(soon);
    soon = setTimeout(() => void syncNow(), 10_000);
  });
}
