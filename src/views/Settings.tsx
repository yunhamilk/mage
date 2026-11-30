import { useEffect, useRef, useState } from "react";
import { notebook, moveTo } from "../engine/workspace.ts";
import { canUseFolders } from "../engine/folderStorage.ts";
import { daysSinceBackup, downloadBackup, restoreBackup } from "../engine/backup.ts";
import { desktopBridge } from "../engine/desktopStorage.ts";
import { Notebook } from "../engine/notebook.ts";
import { memoryStorage } from "../engine/storage.ts";
import { setSyncMode, syncNow, useSync } from "../components/syncRunner.ts";
import { forgetDriveFolder } from "../engine/syncTargets.ts";
import {
  connectGoogle,
  disconnectGoogle,
  googleCalendars,
  googleConfigured,
  type GoogleCalendarInfo,
} from "../lib/calendar/google.ts";
import { linksSupported } from "../lib/calendar/links.ts";
import { refreshCalendars, useCalendarStatus } from "../components/useCalendar.ts";
import { setThemePref, useThemePref, type ThemePref } from "../components/theme.ts";
import { displayTitle, useStore } from "../store.ts";
import { exportEverything } from "../components/exportAll.ts";
import { taskDatabases } from "../components/blocks/Task.tsx";
import { askNotificationPermission, notificationPermission, notify } from "../lib/notify.ts";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { Plus, X } from "lucide-react";
import { ACCENTS, PRESETS, applyAccent, applyFont } from "../lib/palette.ts";
import { ColorSwatch, addMyColor, myColors } from "../components/ColorPicker.tsx";

export function Settings() {
  const pref = useThemePref();
  const [fullWidth, setFullWidth] = useState(() => notebook().getSetting<boolean>("layout.fullWidth") !== false);
  const [font, setFont] = useState(() => notebook().getSetting<string>("theme.font"));
  return (
    <div className="simple-page">
      <h1>Settings</h1>

      <StorageSettings />

      <SyncSettings />

      <section className="settings-section">
        <h2>Appearance</h2>
        <div className="segmented">
          {(["system", "light", "dark"] as ThemePref[]).map((t) => (
            <button key={t} className={pref === t ? "active" : ""} onClick={() => setThemePref(t)}>
              {t === "system" ? "Match system" : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
        <div className="setting-row">
          <span>Font for page text</span>
          <div className="segmented">
            {(
              [
                ["default", "Default"],
                ["serif", "Serif"],
                ["mono", "Mono"],
              ] as const
            ).map(([f, label]) => (
              <button
                key={f}
                className={(font ?? "default") === f ? "active" : ""}
                style={{ fontFamily: f === "serif" ? "Georgia, serif" : f === "mono" ? "ui-monospace, Menlo, monospace" : undefined }}
                onClick={() => {
                  notebook().setSetting("theme.font", f === "default" ? null : f);
                  applyFont(f);
                  setFont(f);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="setting-row">
          <span>Full width pages (each page can still change it in its ••• menu)</span>
          <span className="switch">
            <input
              type="checkbox"
              checked={fullWidth}
              onChange={(e) => {
                notebook().setSetting("layout.fullWidth", e.target.checked);
                setFullWidth(e.target.checked);
              }}
            />
            <span />
          </span>
        </label>
      </section>

      <TaskSettings />

      <PrivacySettings />

      <ReminderSettings />

      <ColorSettings />

      <CalendarSettings />

      <p className="muted small settings-foot">
        <a className="link" href="privacy.html" target="_blank" rel="noreferrer">
          Privacy policy
        </a>
      </p>
    </div>
  );
}

// ---------- Sync between devices ----------

function SyncSettings() {
  const sync = useSync();
  const nb = notebook();
  const [error, setError] = useState<string | null>(null);
  const kind = nb.storage.kind;
  const offline = nb.getSetting<boolean>("privacy.offline") === true;
  const when = sync.last ? new Date(sync.last).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;

  return (
    <section className="settings-section">
      <h2>Sync between devices</h2>
      <p>
        Optional. Each device keeps its own full copy and shares it through a place you choose, so nothing
        depends on a server, and nothing costs anything. Changes made on two devices at once are merged; a page
        edited on both keeps both versions.
      </p>
      {offline && <p className="notice warn">Offline mode is on, so sync is paused.</p>}
      {sync.mode && (
        <p className={`notice ${sync.status === "error" || sync.status === "needs-sign-in" ? "error" : "ok"}`}>
          {sync.status === "syncing"
            ? "Syncing…"
            : sync.status === "needs-sign-in"
              ? "Google Drive needs one click to reconnect (Google asks every hour while the page is open)."
              : sync.status === "error"
                ? `Couldn't sync: ${sync.message}`
                : `Syncing ${sync.mode === "drive" ? "with Google Drive" : "through this folder"}${when ? `. Last synced at ${when}` : ""}${sync.devices ? `, with ${sync.devices} other device${sync.devices === 1 ? "" : "s"}` : ""}.`}
          {sync.message && sync.status === "ok" ? ` ${sync.message}` : ""}
        </p>
      )}
      <div className="button-row">
        {!sync.mode && googleConfigured() && !desktopBridge() && (
          <button
            className="btn primary"
            disabled={offline}
            onClick={async () => {
              setError(null);
              try {
                await connectGoogle("drive");
                setSyncMode("drive");
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Sync with Google Drive
          </button>
        )}
        {!sync.mode && (kind === "folder" || kind === "desktop") && (
          <button className="btn" disabled={offline} onClick={() => setSyncMode("folder")}>
            This folder is synced (iCloud, Dropbox, Google Drive…)
          </button>
        )}
        {sync.status === "needs-sign-in" && (
          <button
            className="btn primary"
            onClick={async () => {
              try {
                await connectGoogle("drive");
                await syncNow();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Reconnect Google Drive
          </button>
        )}
        {sync.mode && (
          <>
            <button className="btn" onClick={() => void syncNow()} disabled={sync.status === "syncing"}>
              Sync now
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                if (sync.mode === "drive") {
                  disconnectGoogle("drive");
                  forgetDriveFolder();
                }
                setSyncMode(null);
              }}
            >
              Turn off sync
            </button>
          </>
        )}
      </div>
      {error && <p className="notice error">{error}</p>}
      <details className="howto">
        <summary>How do I sync the desktop app with the website or my phone?</summary>
        <ol className="steps">
          <li>
            On the website (on your phone or another computer), choose <em>Sync with Google Drive</em>. It makes a
            folder called <em>Mage sync</em> in your Google Drive.
          </li>
          <li>
            On your Mac, install{" "}
            <a className="link" href="https://www.google.com/drive/download/" target="_blank" rel="noreferrer">
              Google Drive for desktop
            </a>
            . In the Mage app, Settings → <em>Change folder…</em> and pick <em>Google Drive → My Drive → Mage sync</em>.
          </li>
          <li>
            Then click <em>This folder is synced</em> here. Both now share the same notes.
          </li>
        </ol>
        <p className="muted small">
          Your Google account's own 2-step verification protects synced notes. The app can only see the files it made in
          that folder, never the rest of your Drive.
        </p>
      </details>
      {!googleConfigured() && !desktopBridge() && kind === "browser" && (
        <p className="muted small">Google Drive sync isn't set up in this copy of the website.</p>
      )}
    </section>
  );
}

// ---------- Offline mode & duplicating ----------

function PrivacySettings() {
  const nb = notebook();
  const [offline, setOffline] = useState(() => nb.getSetting<boolean>("privacy.offline") === true);
  const [copy, setCopy] = useState(() => nb.getSetting<boolean>("duplicate.addCopy") === true);
  return (
    <section className="settings-section">
      <h2>Privacy &amp; habits</h2>
      <label className="setting-row">
        <span>
          <strong>Offline mode.</strong> Never connect to the internet: no calendar downloads and no Google sign-in.
          Your notes never leave this computer either way.
        </span>
        <span className="switch">
          <input
            type="checkbox"
            checked={offline}
            onChange={(e) => {
              nb.setSetting("privacy.offline", e.target.checked);
              setOffline(e.target.checked);
              refreshCalendars();
            }}
          />
          <span />
        </span>
      </label>
      <label className="setting-row">
        <span>Add "(copy)" to the names of duplicated pages</span>
        <span className="switch">
          <input
            type="checkbox"
            checked={copy}
            onChange={(e) => {
              nb.setSetting("duplicate.addCopy", e.target.checked);
              setCopy(e.target.checked);
            }}
          />
          <span />
        </span>
      </label>
      <p className="muted small">Pages and rows always open as full pages (no pop-up previews).</p>
    </section>
  );
}

// ---------- Tasks ----------

function TaskSettings() {
  const pages = useStore((s) => s.pages);
  const nb = notebook();
  const [chosen, setChosen] = useState(() => nb.getSetting<string>("tasks.defaultDatabase") ?? "");
  const dbs = taskDatabases(pages);
  return (
    <section className="settings-section">
      <h2>Tasks</h2>
      <p>
        Type <em>/task</em> in any page to add a task that's also a row in a database, so it shows up in both places.
      </p>
      <label className="setting-row">
        <span>New tasks go into</span>
        <select
          className="select sm"
          style={{ width: "auto" }}
          value={chosen}
          onChange={(e) => {
            nb.setSetting("tasks.defaultDatabase", e.target.value || null);
            setChosen(e.target.value);
          }}
        >
          <option value="">Ask me each time</option>
          {dbs.map((d) => (
            <option key={d.id} value={d.id}>
              {displayTitle(d)}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

// ---------- Reminders & notifications ----------

function ReminderSettings() {
  const nb = notebook();
  const bridge = desktopBridge();
  const [perm, setPerm] = useState(notificationPermission());
  const [time, setTime] = useState(nb.getSetting<string>("reminders.time") ?? "09:00");
  const [atLogin, setAtLogin] = useState<boolean | null>(null);
  useEffect(() => {
    bridge?.getOpenAtLogin?.().then(setAtLogin);
  }, [bridge]);

  return (
    <section className="settings-section">
      <h2>Reminders &amp; notifications</h2>
      <p>
        Set a reminder on any date (open the date, then <em>Remind me</em>), or make an automation that notifies you,
        for example 2 days before a formula date.
      </p>
      <div className="setting-row">
        <span>
          {perm === "granted"
            ? "Notifications are on."
            : perm === "denied"
              ? "Notifications are blocked. Turn them on for Mage in your system or browser settings."
              : perm === "unsupported"
                ? "This browser can't show notifications; reminders appear inside the app."
                : "Allow notifications so reminders reach you even when you're in another app."}
        </span>
        {perm === "default" && (
          <button className="btn primary sm" onClick={async () => setPerm(await askNotificationPermission())}>
            Allow notifications
          </button>
        )}
        <button
          className="btn sm"
          onClick={() => notify({ title: "Test reminder", body: "This is what a reminder looks like." })}
        >
          Send a test
        </button>
      </div>
      <label className="setting-row">
        <span>Dates without a time remind you at</span>
        <input
          type="time"
          className="input sm"
          value={time}
          onChange={(e) => {
            setTime(e.target.value);
            if (e.target.value) nb.setSetting("reminders.time", e.target.value);
          }}
        />
      </label>
      {bridge ? (
        <>
          {atLogin !== null && (
            <label className="setting-row">
              <span>Open Mage when you log in, so reminders arrive after a restart</span>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={atLogin}
                  onChange={async (e) => {
                    await bridge.setOpenAtLogin?.(e.target.checked);
                    setAtLogin(e.target.checked);
                  }}
                />
                <span />
              </span>
            </label>
          )}
          <p className="muted small">
            Closing the window keeps Mage running in the background so reminders still arrive. Quit with ⌘Q to stop
            them.
          </p>
        </>
      ) : (
        <p className="muted small">
          On the website, reminders arrive while this tab is open. For reminders any time, use the desktop app, or{" "}
          <em>Add to a calendar</em> next to a date (Google Calendar can also email you).
        </p>
      )}
    </section>
  );
}

// ---------- Colors ----------

function ColorSettings() {
  const nb = notebook();
  const [, rerender] = useState(0);
  const refresh = () => rerender((n) => n + 1);
  const accent = nb.getSetting<string>("theme.accent");
  const mine = myColors();
  const setAccent = (c: string | null) => {
    nb.setSetting("theme.accent", c);
    applyAccent(c);
    refresh();
  };
  const accentInput = useRef<HTMLInputElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const a = accentInput.current;
    const c = colorInput.current;
    const onAccent = () => setAccent(a!.value);
    const onColor = () => {
      addMyColor(c!.value);
      refresh();
    };
    a?.addEventListener("change", onAccent);
    c?.addEventListener("change", onColor);
    return () => {
      a?.removeEventListener("change", onAccent);
      c?.removeEventListener("change", onColor);
    };
  });

  return (
    <section className="settings-section">
      <h2>Colors</h2>
      <h3>Accent</h3>
      <div className="palette-row">
        {ACCENTS.map((c) => (
          <button
            key={c}
            className={`accent-dot ${(accent ?? ACCENTS[0]) === c ? "on" : ""}`}
            style={{ background: c }}
            title={c}
            onClick={() => setAccent(c === ACCENTS[0] ? null : c)}
          />
        ))}
        <label className="accent-custom" title="Pick any color">
          <Plus size={13} />
          <input ref={accentInput} type="color" defaultValue={accent ?? "#2383e2"} />
        </label>
      </div>

      <h3>My colors</h3>
      <p className="muted small">
        Use these for tags and statuses (click a choice's color in a column's menu). New choices use them in turn.
      </p>
      <div className="palette-row">
        {mine.map((c) => (
          <span key={c.id} className="my-color" title={c.color}>
            <ColorSwatch color={c.color} />
            {c.name}
            <button
              aria-label={`Remove ${c.name}`}
              onClick={() => {
                nb.setSetting("palette.custom", mine.filter((x) => x.id !== c.id));
                refresh();
              }}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <label className="accent-custom" title="Add a color">
          <Plus size={13} />
          <input ref={colorInput} type="color" defaultValue="#7c5cff" />
        </label>
      </div>
      <div className="button-row">
        {PRESETS.map((p) => (
          <button
            key={p.name}
            className="btn sm"
            onClick={() => {
              for (const [name, color] of p.colors) addMyColor(color, name);
              refresh();
            }}
          >
            <span className="preset-dots">
              {p.colors.slice(0, 4).map(([, c]) => (
                <span key={c} style={{ background: c }} />
              ))}
            </span>
            Add {p.name}
          </button>
        ))}
        {mine.length > 0 && (
          <button
            className="btn sm ghost"
            onClick={() => {
              if (confirm("Remove all your colors? Tags already using them keep their color.")) {
                nb.setSetting("palette.custom", []);
                refresh();
              }
            }}
          >
            Clear my colors
          </button>
        )}
      </div>
    </section>
  );
}

// ---------- Where notes are saved, backups ----------

function StorageSettings() {
  const nb = notebook();
  const kind = nb.storage.kind;
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [desktopFolder, setDesktopFolder] = useState<string | null>(null);
  const [, rerender] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const days = daysSinceBackup(nb);

  useEffect(() => {
    desktopBridge()?.folder().then(setDesktopFolder);
  }, []);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setMessage(null);
    try {
      const text = await fn();
      if (text) setMessage({ ok: true, text });
    } catch (e) {
      if ((e as DOMException).name !== "AbortError")
        setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
      rerender((n) => n + 1);
    }
  };

  return (
    <section className="settings-section first">
      <h2>Where your notes are saved</h2>
      {kind === "browser" && (
        <div className="notice warn">
          <strong>Your notes are saved only in this browser.</strong> They stay on your computer, but the
          browser can erase them, for example if you clear browsing data, or in Safari after a few weeks
          without opening this site. Download a backup now and then to keep them safe.
          {canUseFolders() && " Or move them to a folder, which the browser can't erase."}
        </div>
      )}
      {kind === "folder" && (
        <p>
          In the <strong>{nb.storage.label.replace(/^Folder /, "")}</strong> folder on this computer. The desktop
          app can open the same folder.
        </p>
      )}
      {kind === "desktop" && (
        <p>
          In <code className="inline">{desktopFolder ?? "…"}</code>. Pick a folder in iCloud Drive or Dropbox
          to have it copied to your other computers.
        </p>
      )}
      <p className="muted small">
        {days === null ? "You haven't downloaded a backup yet." : `Last backup: ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}.`}
      </p>
      <div className="button-row">
        <button className="btn primary" disabled={!!busy} onClick={() => run("backup", () => downloadBackup(nb))}>
          {busy === "backup" ? "Preparing…" : "Download backup"}
        </button>
        <button className="btn" disabled={!!busy} onClick={() => fileInput.current?.click()}>
          Restore from backup
        </button>
        <button className="btn" disabled={!!busy} onClick={() => run("export", exportEverything)}>
          {busy === "export" ? "Preparing…" : "Export everything (Markdown + CSV)"}
        </button>
        {kind === "browser" && canUseFolders() && (
          <button
            className="btn"
            disabled={!!busy}
            onClick={() =>
              run("move", async () => {
                await moveTo("folder");
                await useStore.getState().load();
                return "Moved. Your notes are now saved in that folder.";
              })
            }
          >
            Move to a folder…
          </button>
        )}
        {kind === "desktop" && (
          <button
            className="btn"
            disabled={!!busy}
            onClick={() =>
              run("move", async () => {
                const bridge = desktopBridge()!;
                await nb.save();
                // Take everything along: the notes, and the images they use.
                const mine = nb.toFile();
                const images: [string, Blob][] = [];
                for (const name of await nb.storage.listFiles()) {
                  const blob = await nb.storage.readFile(name);
                  if (blob) images.push([name, blob]);
                }
                const chosen = await bridge.chooseFolder();
                if (!chosen) return;
                // The new folder may already have a notebook (e.g. synced from another computer):
                // merge the two instead of replacing either.
                const there = await bridge.readText("notebook.json");
                let merged = mine;
                if (there) {
                  const tmp = await Notebook.open(memoryStorage(there));
                  tmp.merge(mine);
                  merged = tmp.toFile();
                }
                await bridge.writeText("notebook.json", JSON.stringify(merged));
                for (const [name, blob] of images) {
                  if (!(await bridge.readBytes(name))) await bridge.writeBytes(name, new Uint8Array(await blob.arrayBuffer()));
                }
                // Reopen so the app uses the new folder. The old folder is left as it was.
                window.location.reload();
              })
            }
          >
            Change folder…
          </button>
        )}
        {kind === "folder" && (
          <button
            className="btn"
            disabled={!!busy}
            onClick={() =>
              run("move", async () => {
                await moveTo("folder");
                await useStore.getState().load();
                return "Moved. Your notes are now saved in the new folder.";
              })
            }
          >
            Use a different folder…
          </button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".zip,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          run("restore", async () => {
            const r = await restoreBackup(nb, f);
            await useStore.getState().load();
            return r.changed
              ? "Restored. Pages from the backup are back; anything newer was kept."
              : "Nothing to restore: everything in that backup is already here.";
          });
        }}
      />
      {message && <p className={`notice ${message.ok ? "ok" : "error"}`}>{message.text}</p>}
    </section>
  );
}

// ---------- Calendars ----------

function CalendarSettings() {
  const status = useCalendarStatus();
  return (
    <section className="settings-section">
      <h2>Calendars</h2>
      <p>Events show on Home and in calendar views. The app only reads them and never changes your calendar.</p>
      {googleConfigured() && !desktopBridge() && <GoogleSettings state={status.google} />}
      {linksSupported() ? (
        <CalendarLinks />
      ) : (
        <p className="muted small">
          {googleConfigured()
            ? "Private calendar links (Apple, Outlook, any .ics) work in the desktop app."
            : "Calendars aren't set up in this copy of the website. In the desktop app you can add a private calendar link."}
        </p>
      )}
    </section>
  );
}

function GoogleSettings({ state }: { state: string }) {
  const [cals, setCals] = useState<GoogleCalendarInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chosen = notebook().getSetting<string[]>("google.calendars");

  useEffect(() => {
    if (state === "connected") googleCalendars().then(setCals).catch(() => setCals(null));
  }, [state]);

  const connect = async () => {
    setError(null);
    try {
      await connectGoogle();
      refreshCalendars();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const isChosen = (c: GoogleCalendarInfo) => (chosen ? chosen.includes(c.id) : c.primary);
  const toggle = (c: GoogleCalendarInfo) => {
    if (!cals) return;
    const next = cals.filter((x) => (x.id === c.id ? !isChosen(x) : isChosen(x))).map((x) => x.id);
    notebook().setSetting("google.calendars", next);
    refreshCalendars();
  };

  return (
    <div className="cal-source">
      <h3>Google Calendar</h3>
      {state === "disconnected" && (
        <button className="btn primary" onClick={connect}>
          Sign in with Google
        </button>
      )}
      {state === "expired" && (
        <>
          <p className="muted small">Google asks you to reconnect every hour or so while the page is open. It's one click.</p>
          <div className="button-row">
            <button className="btn primary" onClick={connect}>
              Reconnect
            </button>
            <button className="btn ghost" onClick={() => (disconnectGoogle(), refreshCalendars())}>
              Disconnect
            </button>
          </div>
        </>
      )}
      {state === "connected" && (
        <>
          {cals && (
            <ul className="cal-list">
              {cals.map((c) => (
                <li key={c.id}>
                  <label className="row-toggle">
                    <input type="checkbox" checked={isChosen(c)} onChange={() => toggle(c)} />
                    <span className="cal-dot" style={{ background: c.color }} />
                    {c.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <button className="btn" onClick={() => (disconnectGoogle(), refreshCalendars())}>
            Disconnect
          </button>
        </>
      )}
      {error && <p className="notice error">{error}</p>}
    </div>
  );
}
