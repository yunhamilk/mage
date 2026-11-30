// Runs sync in the background: every minute, when you come back to the app, and shortly after
// you change something. Shows its state in the sidebar ("Synced 2 min ago").
//
// Per-device settings (never synced): which place to sync through, the WebDAV server details, and
// the key for a passphrase lock (see engine/syncLock.ts).
import { create } from "zustand";
import { notebook } from "../engine/workspace.ts";
import { syncWith, type SyncTarget } from "../engine/sync.ts";
import { SignInNeeded, driveTarget, folderTarget } from "../engine/syncTargets.ts";
import { webdavTarget, type WebdavSettings } from "../engine/webdav.ts";
import {
  LockRemoved,
  PassphraseNeeded,
  changeHint,
  createLock,
  enterPassphrase,
  lockedTarget,
  openLock,
  removeLock,
  type DeviceLock,
} from "../engine/syncLock.ts";
import { googleState } from "../lib/calendar/google.ts";
import { useStore } from "../store.ts";

export type SyncMode = "drive" | "folder" | "webdav" | null;

interface SyncState {
  mode: SyncMode;
  status: "off" | "syncing" | "ok" | "needs-sign-in" | "needs-passphrase" | "lock-removed" | "error";
  last: number | null;
  message: string | null;
  devices: number;
  /** Whether synced notes are locked with a passphrase, and the hint to show. */
  locked: boolean;
  hint: string;
}

export const useSync = create<SyncState>(() => ({
  mode: null,
  status: "off",
  last: null,
  message: null,
  devices: 0,
  locked: false,
  hint: "",
}));

const MODE_KEY = "sync.mode";
const WEBDAV_KEY = "sync.webdav";
const LOCK_KEY = "sync.lock";
const REWRITE_KEY = "sync.rewrite";

const local = () => notebook().storage.local;

export function syncMode(): SyncMode {
  try {
    const m = local().get(MODE_KEY);
    return m === "drive" || m === "folder" || m === "webdav" ? m : null;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  try {
    const v = local().get(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

export const webdavSettings = () => readJson<WebdavSettings>(WEBDAV_KEY);
const deviceLock = () => readJson<DeviceLock>(LOCK_KEY);

function setDeviceLock(lock: DeviceLock | null) {
  local().set(LOCK_KEY, lock ? JSON.stringify(lock) : null);
  // What was uploaded before is in the old form (locked or not): upload everything again.
  local().set(REWRITE_KEY, "1");
  useSync.setState({ locked: !!lock, hint: lock?.hint ?? "" });
}

export function setSyncMode(mode: SyncMode, webdav?: WebdavSettings) {
  // A lock belongs to a place, so a new place starts without one.
  local().set(LOCK_KEY, null);
  local().set(REWRITE_KEY, null);
  local().set(WEBDAV_KEY, mode === "webdav" && webdav ? JSON.stringify(webdav) : null);
  local().set(MODE_KEY, mode);
  useSync.setState({ mode, status: mode ? "ok" : "off", message: null, locked: false, hint: "" });
  if (mode) void syncNow();
}

/** The shared place itself (without the lock). */
export async function placeFor(mode: Exclude<SyncMode, null>, webdav = webdavSettings()): Promise<SyncTarget> {
  if (mode === "drive") {
    if (googleState("drive") !== "connected") throw new SignInNeeded("Google Drive needs reconnecting");
    return driveTarget();
  }
  if (mode === "webdav") {
    if (!webdav) throw new Error("The server details are missing. Turn sync off and set it up again.");
    return webdavTarget(webdav);
  }
  const target = folderTarget(notebook().storage);
  if (!target) throw new Error("This kind of storage can't sync through a folder.");
  return target;
}

function showProblem(e: unknown) {
  if (e instanceof SignInNeeded) useSync.setState({ status: "needs-sign-in", message: e.message });
  else if (e instanceof PassphraseNeeded)
    useSync.setState({ status: "needs-passphrase", locked: true, hint: e.hint, message: e.changed ? `${e.message}.` : null });
  else if (e instanceof LockRemoved) useSync.setState({ status: "lock-removed", message: null });
  else useSync.setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
}

/** One sync. Shows how it went and returns whether it worked. */
async function syncOnce(): Promise<boolean> {
  const mode = syncMode();
  if (!mode || notebook().getSetting<boolean>("privacy.offline") === true) {
    useSync.setState({ mode, status: "off" });
    return false;
  }
  useSync.setState({ mode, status: "syncing" });
  try {
    const place = await placeFor(mode);
    const opened = await openLock(place, deviceLock());
    if (opened.forget) setDeviceLock(null);
    const lock = deviceLock();
    if (lock && opened.hint !== undefined && opened.hint !== lock.hint) {
      // The hint was changed on another device.
      local().set(LOCK_KEY, JSON.stringify({ ...lock, hint: opened.hint }));
    }
    const rewrite = local().get(REWRITE_KEY) === "1";
    const r = await syncWith(notebook(), lockedTarget(place, opened.key), { rewrite });
    if (rewrite) local().set(REWRITE_KEY, null);
    if (r.changed) await useStore.getState().load();
    useSync.setState({
      status: "ok",
      last: Date.now(),
      message: r.conflicts ? `${r.conflicts} page(s) changed on two devices; both versions kept.` : null,
      devices: r.devices,
      locked: !!opened.key,
      hint: deviceLock()?.hint ?? "",
    });
    return true;
  } catch (e) {
    showProblem(e);
    return false;
  }
}

let running: Promise<unknown> | null = null;

export async function syncNow(): Promise<void> {
  if (running) {
    await running;
    return;
  }
  running = syncOnce().finally(() => {
    running = null;
  });
  await running;
}

/** Runs `fn` when no sync is running, and holds off background syncs until it's done. */
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  while (running) await running;
  const p = fn();
  running = p.then(
    () => undefined,
    () => undefined,
  );
  try {
    return await p;
  } finally {
    running = null;
  }
}

async function currentPlace(): Promise<SyncTarget> {
  const mode = syncMode();
  if (!mode) throw new Error("Sync is off");
  return placeFor(mode);
}

// ---------- the passphrase lock (used by Settings) ----------

/** Locks synced notes with a new passphrase. Syncs first, so this device has everything. */
export async function lockSync(passphrase: string, hint: string) {
  await exclusive(async () => {
    if (!(await syncOnce())) throw new Error("Sync needs to be working before you can lock it.");
    setDeviceLock(await createLock(await currentPlace(), passphrase, hint));
  });
  await syncNow();
}

/** This device joins a locked place. */
export async function unlockSync(passphrase: string) {
  await exclusive(async () => setDeviceLock(await enterPassphrase(await currentPlace(), passphrase)));
  await syncNow();
}

/** Forgot the passphrase: lock again with a new one (or none), starting from this device's notes. */
export async function startOverLock(passphrase: string | null, hint: string) {
  await exclusive(async () => {
    const place = await currentPlace();
    if (passphrase) setDeviceLock(await createLock(place, passphrase, hint));
    else {
      await removeLock(place, null);
      setDeviceLock(null);
    }
  });
  await syncNow();
}

/** Turns the lock off for every device. */
export async function removeSyncLock() {
  await exclusive(async () => {
    if (!(await syncOnce())) throw new Error("Sync needs to be working before you can remove the lock.");
    await removeLock(await currentPlace(), deviceLock());
    setDeviceLock(null);
  });
  await syncNow();
}

/** Another device removed the lock, and this one agrees to carry on without it. */
export async function acceptLockRemoved() {
  await exclusive(async () => setDeviceLock(null));
  await syncNow();
}

export async function changeSyncHint(hint: string) {
  await exclusive(async () => {
    const lock = deviceLock();
    if (!lock) throw new Error("Sync isn't locked");
    const next = await changeHint(await currentPlace(), lock, hint);
    local().set(LOCK_KEY, JSON.stringify(next));
    useSync.setState({ hint: next.hint });
  });
}

let started = false;
let soon: ReturnType<typeof setTimeout> | null = null;

export function startSync() {
  if (started) return;
  started = true;
  const lock = deviceLock();
  useSync.setState({ mode: syncMode(), status: syncMode() ? "ok" : "off", locked: !!lock, hint: lock?.hint ?? "" });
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
