import { useEffect, useRef, useState, type ReactNode } from "react";
import { notebook, moveTo } from "../engine/workspace.ts";
import { canUseFolders } from "../engine/folderStorage.ts";
import { daysSinceBackup, downloadBackup, restoreBackup } from "../engine/backup.ts";
import { desktopBridge } from "../engine/desktopStorage.ts";
import { Notebook } from "../engine/notebook.ts";
import { memoryStorage } from "../engine/storage.ts";
import {
  acceptLockRemoved,
  changeSyncHint,
  lockSync,
  removeSyncLock,
  setSyncMode,
  startOverLock,
  syncNow,
  unlockSync,
  useSync,
  webdavSettings,
  type SyncMode,
} from "../components/syncRunner.ts";
import { forgetDriveFolder } from "../engine/syncTargets.ts";
import { folderUrl, webdavTarget } from "../engine/webdav.ts";
import {
  connectGoogle,
  disconnectGoogle,
  googleCalendars,
  googleConfigured,
  googleState,
  type GoogleCalendarInfo,
} from "../lib/calendar/google.ts";
import { linksSupported } from "../lib/calendar/links.ts";
import { refreshCalendars, useCalendarStatus } from "../components/useCalendar.ts";
import { TEXT_SIZES, setTextSize, setThemePref, useTextSize, useThemePref, type ThemePref } from "../components/theme.ts";
import { displayTitle, useStore } from "../store.ts";
import { exportEverything } from "../components/exportAll.ts";
import { taskDatabases } from "../components/blocks/Task.tsx";
import { askNotificationPermission, notificationPermission, notify } from "../lib/notify.ts";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { Lock, LockOpen, Plus, X } from "lucide-react";
import { ACCENTS, PRESETS, applyAccent } from "../lib/palette.ts";
import { FontSettings } from "../components/FontSettings.tsx";
import { ColorSwatch, addMyColor, myColors } from "../components/ColorPicker.tsx";
import { ThemeColorEditor } from "../components/ThemeColorEditor.tsx";
import { canConnectSheets, connectSheets } from "../components/sheetCells.ts";
import { PaperGrid } from "../components/Paper.tsx";
import { PaperMaker } from "../components/PaperMaker.tsx";
import { deletePaper, savePaper, setDefaultPaper, usePapers } from "../components/papers.ts";
import { BUILT_IN_PAPERS, type Paper } from "../lib/paper.ts";

export function Settings() {
  const pref = useThemePref();
  const textSize = useTextSize();
  const [fullWidth, setFullWidth] = useState(() => notebook().getSetting<boolean>("layout.fullWidth") !== false);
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
          <span>
            Text size
            <span className="setting-hint">All text: pages, databases, the sidebar and menus. Saved on this device.</span>
          </span>
          <div className="segmented">
            {TEXT_SIZES.map((t) => (
              <button key={t.pct} className={textSize === t.pct ? "active" : ""} onClick={() => setTextSize(t.pct)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <FontSettings />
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
        <ColorSettings />
      </section>

      <TaskSettings />

      <DrawingSettings />

      <PrivacySettings />

      <ReminderSettings />

      <CalendarSettings />

      {canConnectSheets() && <SheetsSettings />}

      <p className="muted small settings-foot">
        <a className="link" href="privacy.html" target="_blank" rel="noreferrer">
          Privacy policy
        </a>
      </p>
    </div>
  );
}

// ---------- Sync between devices ----------

const SELF_HOST_GUIDE = /^https?:$/.test(location.protocol) ? "./self-host.html" : "https://magenotes.pages.dev/self-host";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function syncPlaceName(mode: SyncMode): string {
  if (mode === "drive") return "with Google Drive";
  if (mode === "webdav") {
    try {
      return `with ${new URL(webdavSettings()?.url ?? "").host}`;
    } catch {
      return "with your server";
    }
  }
  return "through this folder";
}

function SyncSettings() {
  const sync = useSync();
  const nb = notebook();
  const [error, setError] = useState<string | null>(null);
  const [serverForm, setServerForm] = useState(false);
  const kind = nb.storage.kind;
  const offline = nb.getSetting<boolean>("privacy.offline") === true;
  const when = sync.last ? new Date(sync.last).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;
  const paused = sync.status === "needs-passphrase" || sync.status === "lock-removed";

  return (
    <section className="settings-section">
      <h2>Sync between devices</h2>
      <p>
        Optional. Each device keeps its own full copy and shares it through a place you choose, so nothing
        depends on our servers, and nothing costs anything. Changes made on two devices at once are merged; a page
        edited on both keeps both versions.
      </p>
      {offline && <p className="notice warn">Offline mode is on, so sync is paused.</p>}
      {sync.mode && (
        <p className={`notice ${sync.status === "error" || sync.status === "needs-sign-in" ? "error" : paused ? "warn" : "ok"}`}>
          {sync.status === "syncing"
            ? "Syncing…"
            : sync.status === "needs-sign-in"
              ? "Google Drive needs one click to reconnect (Google asks every hour while the page is open)."
              : sync.status === "needs-passphrase"
                ? "Sync is paused: your synced notes are locked with a passphrase."
                : sync.status === "lock-removed"
                  ? "Sync is paused: the passphrase lock was removed on another device."
                  : sync.status === "error"
                    ? `Couldn't sync: ${sync.message}`
                    : `Syncing ${syncPlaceName(sync.mode)}${when ? `. Last synced at ${when}` : ""}${sync.devices ? `, with ${sync.devices} other device${sync.devices === 1 ? "" : "s"}` : ""}.`}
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
                setError(errorText(e));
              }
            }}
          >
            Sync with Google Drive
          </button>
        )}
        {!sync.mode && (
          <button className="btn" disabled={offline || serverForm} onClick={() => setServerForm(true)}>
            Sync with your own server (WebDAV)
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
                setError(errorText(e));
              }
            }}
          >
            Reconnect Google Drive
          </button>
        )}
        {sync.mode && (
          <>
            {!paused && (
              <button className="btn" onClick={() => void syncNow()} disabled={sync.status === "syncing"}>
                Sync now
              </button>
            )}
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
      {!sync.mode && serverForm && <ServerForm onCancel={() => setServerForm(false)} />}
      {sync.mode && <SyncLockSettings />}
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
          Or use your own server on every device instead: same address, username and password everywhere.
        </p>
        <p className="muted small">
          Your Google account's own 2-step verification protects synced notes. The app can only see the files it made in
          that folder, never the rest of your Drive.
        </p>
      </details>
      <details className="howto">
        <summary>What's a WebDAV server, and how do I run my own?</summary>
        <p>
          WebDAV is a simple, standard way to keep files on a server. Many things speak it: a home storage box (Synology,
          QNAP), Nextcloud, or a tiny free server you run yourself with Docker and reach from anywhere with Tailscale.
        </p>
        <p>
          <a className="link" href={SELF_HOST_GUIDE} target="_blank" rel="noreferrer">
            Step-by-step guide to running your own
          </a>
          . On the website, the server has to allow this website to talk to it (the guide's settings do).
        </p>
      </details>
      {!googleConfigured() && !desktopBridge() && kind === "browser" && (
        <p className="muted small">Google Drive sync isn't set up in this copy of the website.</p>
      )}
    </section>
  );
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Server address, username and password for WebDAV sync. Checks them before turning sync on. */
function ServerForm({ onCancel }: { onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const settings = { url: folderUrl(url), user: user.trim(), password };
      const u = new URL(settings.url);
      if (!desktopBridge() && location.protocol === "https:" && u.protocol === "http:" && !LOCAL_HOSTS.has(u.hostname))
        throw new Error("This website can only reach servers whose address starts with https://. The guide shows how Tailscale gives your server one.");
      await webdavTarget(settings).list(); // checks the address and password, and makes the folder if needed
      setSyncMode("webdav", settings);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void connect();
      }}
    >
      <label>
        Folder address
        <input
          className="input"
          placeholder="https://my-server.tail1234.ts.net/mage/"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          autoFocus
          inputMode="url"
          autoCapitalize="off"
          spellCheck={false}
        />
      </label>
      <label>
        Username
        <input className="input" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="off" />
      </label>
      <label>
        Password
        <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </label>
      <p className="muted small">
        Saved only on this device. Use the same folder address on every device you want to sync. The folder is made if
        it doesn't exist yet.
      </p>
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={!url.trim() || busy}>
          {busy ? "Connecting…" : "Connect"}
        </button>
        <button className="btn ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error && <p className="notice error">{error}</p>}
    </form>
  );
}

/** Lock synced notes with a passphrase: set up, unlock on another device, change the hint, remove. */
function SyncLockSettings() {
  const sync = useSync();
  const [form, setForm] = useState<null | "lock" | "start-over" | "hint">(null);
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setForm(null);
      setPassphrase("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const problem = error && <p className="notice error">{error}</p>;
  const hint = sync.hint && (
    <p>
      Hint: <strong>{sync.hint}</strong>
    </p>
  );

  if (sync.status === "lock-removed") {
    return (
      <div className="lock-box">
        <h3>
          <LockOpen size={14} /> The passphrase lock was removed
        </h3>
        <p>
          It was turned off on another device (or by someone else who can reach your sync place). Carry on only if that
          was you. Otherwise turn off sync here and change your server or Google password.
        </p>
        <div className="button-row">
          <button className="btn primary" disabled={busy} onClick={() => run(acceptLockRemoved)}>
            That was me, sync without a lock
          </button>
        </div>
        {problem}
      </div>
    );
  }

  if (sync.status === "needs-passphrase") {
    return (
      <div className="lock-box">
        <h3>
          <Lock size={14} /> Locked with a passphrase
        </h3>
        {sync.message && <p>{sync.message}</p>}
        {hint}
        {form === "start-over" ? (
          <>
            <p>
              Start again from the notes on this device, with a new passphrase. Your other devices will ask for the new
              one, and anything they changed since they last synced comes along once they have it.
            </p>
            <PassphraseForm
              submit="Lock with the new passphrase"
              busy={busy}
              onSubmit={(p, h) => run(() => startOverLock(p, h))}
              onCancel={() => setForm(null)}
              extra={
                <button className="btn ghost" type="button" disabled={busy} onClick={() => run(() => startOverLock(null, ""))}>
                  Start again without a lock
                </button>
              }
            />
          </>
        ) : (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => unlockSync(passphrase));
            }}
          >
            <label>
              Passphrase
              <input
                className="input"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoComplete="current-password"
                autoFocus
              />
            </label>
            <div className="form-actions">
              <button className="btn primary" type="submit" disabled={!passphrase || busy}>
                {busy ? "Checking…" : "Unlock"}
              </button>
              <button className="btn ghost" type="button" onClick={() => setForm("start-over")}>
                Forgot it?
              </button>
            </div>
          </form>
        )}
        {problem}
      </div>
    );
  }

  if (sync.locked) {
    return (
      <div className="lock-box">
        <h3>
          <Lock size={14} /> Locked with a passphrase
        </h3>
        <p>Your notes are scrambled on this device before they're uploaded, so the sync place only ever stores gibberish.</p>
        {hint}
        {form === "hint" ? (
          <HintForm
            initial={sync.hint}
            busy={busy}
            onSubmit={(h) => run(() => changeSyncHint(h))}
            onCancel={() => setForm(null)}
          />
        ) : (
          <div className="button-row">
            <button className="btn" onClick={() => setForm("hint")}>
              Change hint
            </button>
            <button
              className="btn ghost"
              disabled={busy}
              onClick={() => {
                if (confirm("Remove the passphrase lock? Your synced notes will be uploaded unscrambled, and your other devices will stop asking for the passphrase."))
                  void run(removeSyncLock);
              }}
            >
              Remove lock
            </button>
          </div>
        )}
        {problem}
      </div>
    );
  }

  if (sync.mode === "folder") {
    return (
      <p className="muted small">
        A passphrase lock isn't offered when syncing through a folder: the folder already holds your notes unscrambled.
      </p>
    );
  }

  return (
    <div className="lock-box">
      <h3>
        <Lock size={14} /> Lock with a passphrase (optional)
      </h3>
      <p>
        Scramble your notes on this device before they're uploaded, so {sync.mode === "drive" ? "Google" : "the server"} only
        stores gibberish. Each of your other devices asks for the passphrase once.
      </p>
      {form === "lock" ? (
        <PassphraseForm submit="Lock" busy={busy} onSubmit={(p, h) => run(() => lockSync(p, h))} onCancel={() => setForm(null)} />
      ) : (
        <button className="btn" disabled={sync.status !== "ok"} onClick={() => setForm("lock")}>
          Lock with a passphrase…
        </button>
      )}
      {problem}
    </div>
  );
}

/** New passphrase (typed twice) and an optional hint. */
function PassphraseForm(props: {
  submit: string;
  busy: boolean;
  onSubmit: (passphrase: string, hint: string) => void;
  onCancel: () => void;
  extra?: ReactNode;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [again, setAgain] = useState("");
  const [hint, setHint] = useState("");
  const problem =
    passphrase.length > 0 && passphrase.length < 8
      ? "Use at least 8 characters. A few unrelated words make a strong one."
      : again && again !== passphrase
        ? "The two passphrases don't match."
        : hint && passphrase && hint.toLowerCase().includes(passphrase.toLowerCase())
          ? "The hint can't contain the passphrase."
          : null;
  const ready = passphrase.length >= 8 && again === passphrase && !problem;

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) props.onSubmit(passphrase, hint);
      }}
    >
      <label>
        New passphrase
        <input className="input" type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="new-password" autoFocus />
      </label>
      <label>
        Type it again
        <input className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      </label>
      <label>
        Hint (optional)
        <input className="input" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="e.g. the first line of grandma's recipe" maxLength={200} />
        <span className="muted small field-note">
          Shown whenever a device asks for the passphrase. Anyone who can see your sync place can read it too, so make it
          something only you would understand.
        </span>
      </label>
      <p className="notice warn">
        <strong>Write the passphrase down somewhere safe.</strong> If it's forgotten, nobody can unlock the synced copy,
        not even us. Your notes on each device stay safe, and you can start again from any of them.
      </p>
      {problem && <p className="notice error">{problem}</p>}
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={!ready || props.busy}>
          {props.busy ? "Locking…" : props.submit}
        </button>
        {props.extra}
        <button className="btn ghost" type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function HintForm(props: { initial: string; busy: boolean; onSubmit: (hint: string) => void; onCancel: () => void }) {
  const [hint, setHint] = useState(props.initial);
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(hint);
      }}
    >
      <label>
        Hint
        <input className="input" value={hint} onChange={(e) => setHint(e.target.value)} maxLength={200} autoFocus />
        <span className="muted small field-note">Anyone who can see your sync place can read the hint.</span>
      </label>
      <div className="form-actions">
        <button className="btn primary" type="submit" disabled={props.busy}>
          Save hint
        </button>
        <button className="btn ghost" type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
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

// ---------- Drawings ----------

function DrawingSettings() {
  const { custom, defaultId } = usePapers();
  const [maker, setMaker] = useState<{ paper?: Paper } | null>(null);
  return (
    <section className="settings-section">
      <h2>Drawings</h2>
      <p>
        Paper for all drawings: every drawing that hasn't picked its own paper, and new ones. (In a drawing, the Paper button
        changes one page or the whole drawing.)
      </p>
      <PaperGrid
        papers={[...BUILT_IN_PAPERS, ...custom]}
        chosen={defaultId}
        onPick={(p) => setDefaultPaper(p.id)}
        onEdit={(p) => setMaker({ paper: p })}
        onNew={() => setMaker({})}
      />
      {maker && (
        <PaperMaker
          initial={maker.paper}
          onClose={() => setMaker(null)}
          onSave={(p) => {
            savePaper(p);
            if (!maker.paper) setDefaultPaper(p.id);
            setMaker(null);
          }}
          onDelete={
            maker.paper
              ? () => {
                  deletePaper(maker.paper!.id);
                  setMaker(null);
                }
              : undefined
          }
        />
      )}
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

// ---------- Colors (part of Appearance) ----------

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
    <>
      <ThemeColorEditor />
      <h3>Accent</h3>
      <p className="muted small">Buttons, links and highlights.</p>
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
    </>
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

// ---------- Google Sheets ----------

function SheetsSettings() {
  const [state, setState] = useState(() => googleState("sheets"));
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setError(null);
    try {
      await connectSheets();
      setState(googleState("sheets"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const disconnect = () => {
    disconnectGoogle("sheets");
    setState("disconnected");
  };
  return (
    <section className="settings-section">
      <h2>Google Sheets</h2>
      <p>
        Cells you show in pages (type <code className="inline">/sheets cell</code>) can come from any sheet your Google account can
        open, not only ones shared with "Anyone with the link". Mage can only read sheets, never change them, and reads just the cells
        you show.
      </p>
      {state === "disconnected" && (
        <button className="btn primary" onClick={connect}>
          Connect Google Sheets
        </button>
      )}
      {state === "expired" && (
        <>
          <p className="muted small">Google asks you to reconnect every hour or so while the page is open. It's one click.</p>
          <div className="button-row">
            <button className="btn primary" onClick={connect}>
              Reconnect
            </button>
            <button className="btn ghost" onClick={disconnect}>
              Disconnect
            </button>
          </div>
        </>
      )}
      {state === "connected" && (
        <>
          <p className="muted small">Connected.</p>
          <button className="btn" onClick={disconnect}>
            Disconnect
          </button>
        </>
      )}
      {error && <p className="notice error">{error}</p>}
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
