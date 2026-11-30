// Decides where this notebook lives and opens it. There is one open notebook at a time.
import { Notebook } from "./notebook.ts";
import { seed } from "./seed.ts";
import type { Storage } from "./storage.ts";
import { askToKeepData, browserStorage } from "./browserStorage.ts";
import { pickFolder, reconnectFolder, savedFolder } from "./folderStorage.ts";
import { desktopBridge, desktopStorage } from "./desktopStorage.ts";
import { applyAccent } from "../lib/palette.ts";
import { applyFont } from "../lib/fonts.ts";
import { SETTING as COLORS_SETTING, applyThemeColors } from "../lib/themeColors.ts";

const CHOICE_KEY = "notebook.storage"; // "browser" | "folder"

let current: Notebook | null = null;
let listening = false;

/** The open notebook. Only call after the app has finished starting. */
export function notebook(): Notebook {
  if (!current) throw new Error("Notebook not open yet");
  return current;
}

export type StartState =
  | { status: "ready" }
  | { status: "choose" } // first visit: where should notes be saved?
  | { status: "reconnect"; folder: string }; // the browser needs permission for the folder again

function readChoice(): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}
function writeChoice(c: "browser" | "folder") {
  try {
    localStorage.setItem(CHOICE_KEY, c);
  } catch {
    /* ignore */
  }
}

/** The accent, font and your own colors from Settings. */
function applyLooks(nb: Notebook) {
  applyAccent(nb.getSetting<string>("theme.accent"));
  applyFont(nb.getSetting("theme.font"), nb.getSetting("theme.fontCustom"), nb.getSetting("theme.fontAll"));
  applyThemeColors(nb.getSetting(COLORS_SETTING));
}

async function use(storage: Storage, withStarterPages = true) {
  const nb = await Notebook.open(storage, withStarterPages ? seed : undefined);
  current = nb;
  applyLooks(nb);
  // Colors and fonts changed on another device arrive with sync.
  nb.subscribe((origin) => origin === "remote" && current === nb && applyLooks(nb));
  if (!listening) {
    listening = true;
    // Pick up changes from other apps using the same folder whenever you come back to this window.
    window.addEventListener("focus", () => void current?.save());
    window.addEventListener("beforeunload", () => void current?.save());
  }
  return current;
}

let starting: Promise<StartState> | null = null;

/** Opens the notebook kept last time. Safe to call more than once. */
export function start(): Promise<StartState> {
  starting ??= startOnce();
  return starting;
}

async function startOnce(): Promise<StartState> {
  const bridge = desktopBridge();
  if (bridge) {
    await use(desktopStorage(bridge));
    return { status: "ready" };
  }
  const choice = readChoice();
  if (choice === "folder") {
    const saved = await savedFolder();
    if (saved?.status === "ok") {
      await use(saved.storage);
      return { status: "ready" };
    }
    if (saved?.status === "needs-permission") return { status: "reconnect", folder: saved.name };
  }
  if (choice === "browser") {
    await use(browserStorage());
    return { status: "ready" };
  }
  return { status: "choose" };
}

/** First visit (or switching): keep notes in this browser. */
export async function startInBrowser(opts: { empty?: boolean } = {}) {
  writeChoice("browser");
  await askToKeepData();
  await use(browserStorage(), !opts.empty);
}

/** First visit (or switching): keep notes in a folder. Must be called from a click. */
export async function startInFolder(opts: { empty?: boolean } = {}) {
  const storage = await pickFolder();
  writeChoice("folder");
  await use(storage, !opts.empty);
}

export async function reconnect(): Promise<boolean> {
  const storage = await reconnectFolder();
  if (!storage) return false;
  await use(storage);
  return true;
}

/**
 * Moves everything from the open notebook into a newly picked folder (or into this browser)
 * and switches to it. Nothing is deleted from the old place.
 */
export async function moveTo(target: "folder" | "browser") {
  const from = notebook();
  await from.save();
  const to: Storage = target === "folder" ? await pickFolder() : browserStorage();
  for (const name of await from.storage.listFiles()) {
    const blob = await from.storage.readFile(name);
    if (blob && !(await to.readFile(name))) await to.writeFile(name, blob);
  }
  const next = await Notebook.open(to);
  next.merge(from.toFile());
  await next.save();
  writeChoice(target);
  if (target === "browser") await askToKeepData();
  current = next;
}
