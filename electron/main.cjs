// The Mage desktop app. It shows the same app as the website, but saves notes to a real folder
// (Documents/Mage unless you pick another) and can download private calendar links.
const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require("electron");
const fs = require("node:fs/promises");
const { cpSync, existsSync } = require("node:fs");
const path = require("node:path");

// For testing: NOTEBOOK_PROFILE keeps app data elsewhere, NOTEBOOK_FOLDER picks the notebook
// folder, NOTEBOOK_HIDDEN runs without showing a window.
if (process.env.NOTEBOOK_PROFILE) app.setPath("userData", process.env.NOTEBOOK_PROFILE);
else {
  // The app used to be called "Notebook". Bring its saved settings along the first time (copied,
  // so the old ones stay untouched).
  const oldDir = path.join(app.getPath("appData"), "Notebook");
  const newDir = app.getPath("userData");
  if (existsSync(oldDir) && !existsSync(newDir)) {
    try {
      cpSync(oldDir, newDir, { recursive: true });
    } catch {
      /* starting fresh is fine */
    }
  }
}

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

async function readSettings() {
  try {
    return JSON.parse(await fs.readFile(settingsFile(), "utf8"));
  } catch {
    return {};
  }
}

async function notebookFolder() {
  if (process.env.NOTEBOOK_FOLDER) return process.env.NOTEBOOK_FOLDER;
  const s = await readSettings();
  if (s.folder) return s.folder;
  // New: Documents/Mage. Anyone who already has notes in the old Documents/Notebook keeps using them.
  const docs = app.getPath("documents");
  const fresh = path.join(docs, "Mage");
  const old = path.join(docs, "Notebook");
  if (!existsSync(fresh) && existsSync(path.join(old, "notebook.json"))) return old;
  return fresh;
}

/** Only files inside the notebook folder can be touched. */
async function inside(name) {
  const root = await notebookFolder();
  const full = path.resolve(root, name);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error("Outside the notebook folder");
  return full;
}

async function writeSafely(full, data) {
  await fs.mkdir(path.dirname(full), { recursive: true });
  // Write a temporary file, then swap it in, so a crash never leaves a half-written notebook.
  const tmp = `${full}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, full);
}

const missing = (e) => e && e.code === "ENOENT";

ipcMain.handle("nb:folder", () => notebookFolder());

ipcMain.handle("nb:chooseFolder", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  // Tests answer the folder picker themselves (NOTEBOOK_TEST_CHOOSE); people get the real one.
  const r = process.env.NOTEBOOK_TEST_CHOOSE
    ? { canceled: false, filePaths: [process.env.NOTEBOOK_TEST_CHOOSE] }
    : await dialog.showOpenDialog(win, {
    title: "Choose where to keep your notebook",
    defaultPath: await notebookFolder(),
        properties: ["openDirectory", "createDirectory"],
      });
  if (r.canceled || !r.filePaths[0]) return null;
  const s = await readSettings();
  s.folder = r.filePaths[0];
  await writeSafely(settingsFile(), JSON.stringify(s, null, 2));
  return s.folder;
});

ipcMain.handle("nb:readText", async (_e, name) => {
  try {
    return await fs.readFile(await inside(name), "utf8");
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
});

ipcMain.handle("nb:writeText", async (_e, name, text) => writeSafely(await inside(name), text));

ipcMain.handle("nb:readBytes", async (_e, name) => {
  try {
    return new Uint8Array(await fs.readFile(await inside(name)));
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
});

ipcMain.handle("nb:writeBytes", async (_e, name, bytes) => writeSafely(await inside(name), Buffer.from(bytes)));

ipcMain.handle("nb:list", async (_e, dir) => {
  try {
    // Files only (not folders), skipping hidden ones like .DS_Store.
    const entries = await fs.readdir(await inside(dir), { withFileTypes: true });
    return entries.filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name);
  } catch (e) {
    if (missing(e)) return [];
    throw e;
  }
});

// Calendar links: only web addresses, at most 20 MB, give up after 20 seconds.
ipcMain.handle("nb:fetchText", async (_e, url) => {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only web links are allowed");
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
  if (!res.ok) throw new Error(`The calendar link answered ${res.status}`);
  const text = await res.text();
  if (text.length > 20_000_000) throw new Error("That calendar is too big");
  return text;
});

// Sync with your own WebDAV server. Only the few WebDAV requests sync needs, only web addresses.
const HTTP_METHODS = new Set(["GET", "PUT", "PROPFIND", "MKCOL"]);
ipcMain.handle("nb:http", async (_e, url, init) => {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only web addresses are allowed");
  const method = String(init?.method ?? "GET").toUpperCase();
  if (!HTTP_METHODS.has(method)) throw new Error(`${method} requests aren't allowed`);
  const headers = {};
  for (const [k, v] of Object.entries(init?.headers ?? {})) headers[String(k)] = String(v);
  const res = await fetch(u, {
    method,
    headers,
    body: init?.body ? Buffer.from(init.body) : undefined,
    signal: AbortSignal.timeout(120_000),
    redirect: "follow",
  });
  return { status: res.status, body: new Uint8Array(await res.arrayBuffer()) };
});

let quitting = false;
app.on("before-quit", () => {
  quitting = true;
});

ipcMain.handle("nb:show", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getAllWindows()[0];
  if (win) {
    win.show();
    win.focus();
  }
});
ipcMain.handle("nb:getOpenAtLogin", () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle("nb:setOpenAtLogin", (_e, on) => app.setLoginItemSettings({ openAtLogin: Boolean(on), openAsHidden: true }));

// The window's size and place are remembered; the very first time it fills the screen.
const windowFile = () => path.join(app.getPath("userData"), "window.json");
function savedWindow() {
  try {
    const s = JSON.parse(require("node:fs").readFileSync(windowFile(), "utf8"));
    const b = s.bounds;
    const onScreen = screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y);
    return onScreen ? s : null;
  } catch {
    return null;
  }
}
function rememberWindow(win) {
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const state = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullScreen: win.isFullScreen() };
      require("node:fs").writeFile(windowFile(), JSON.stringify(state), () => {});
    }, 400);
  };
  for (const e of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) win.on(e, save);
}

function createWindow() {
  const saved = process.env.NOTEBOOK_HIDDEN ? null : savedWindow();
  const win = new BrowserWindow({
    width: saved?.bounds.width ?? 1280,
    height: saved?.bounds.height ?? 840,
    ...(saved ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    minWidth: 420,
    minHeight: 400,
    title: "Mage",
    show: !process.env.NOTEBOOK_HIDDEN,
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Keep the reminder timer on time even while the window is hidden.
      backgroundThrottling: false,
      // Shows PDFs (scans, documents) inside the app.
      plugins: true,
    },
  });
  if (!process.env.NOTEBOOK_HIDDEN) {
    if (!saved || saved.maximized) win.maximize();
    if (saved?.fullScreen) win.setFullScreen(true);
    rememberWindow(win);
  }

  // Links to websites open in your normal browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file:") || url.startsWith(process.env.NOTEBOOK_DEV_URL || "\0")) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  // On a Mac, closing the window hides it instead, so reminders keep working in the background.
  // Quitting (⌘Q, or from the Dock) really closes it.
  win.on("close", (e) => {
    if (process.platform === "darwin" && !quitting) {
      e.preventDefault();
      win.hide();
    }
  });

  if (process.env.NOTEBOOK_DEV_URL) win.loadURL(process.env.NOTEBOOK_DEV_URL);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

// Only one copy of the app at a time, so two windows never write the notebook at once.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(createWindow);
  app.on("activate", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) win.show();
    else createWindow();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
