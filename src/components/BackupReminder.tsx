// Reminds people whose notes live only in the browser to download a backup (at most once a week).
import { useState } from "react";
import { notebook } from "../engine/workspace.ts";
import { daysSinceBackup, downloadBackup } from "../engine/backup.ts";

const SNOOZE_KEY = "notebook.backupReminder.snoozed";

export function BackupReminder() {
  const nb = notebook();
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(SNOOZE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const days = daysSinceBackup(nb);
  if (hidden || nb.storage.kind !== "browser" || (days !== null && days < 7)) return null;
  const hide = () => {
    setHidden(true);
    try {
      sessionStorage.setItem(SNOOZE_KEY, "1");
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="reminder">
      <span>
        <strong>Your notes are only saved in this browser</strong> and could be erased.{" "}
        {days === null ? "You haven't made a backup yet." : `Your last backup was ${days} days ago.`}
      </span>
      <button
        className="btn sm primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await downloadBackup(nb);
          setBusy(false);
          hide();
        }}
      >
        {busy ? "Preparing…" : "Download backup"}
      </button>
      <button className="btn sm ghost" onClick={hide}>
        Not now
      </button>
    </div>
  );
}
