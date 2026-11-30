import { useRef, useState } from "react";
import { FolderOpen, Globe } from "lucide-react";
import { canUseFolders } from "../engine/folderStorage.ts";
import { notebook, reconnect, startInBrowser, startInFolder, type StartState } from "../engine/workspace.ts";
import { restoreBackup } from "../engine/backup.ts";

/** First visit: where should notes be saved? Or: the browser needs permission for the folder again. */
export function StartScreen({ state, onReady }: { state: StartState; onReady: () => void }) {
  const [error, setError] = useState<string | null>(null);
  // "Start from a backup": pick the file first, then where to keep it.
  const [backup, setBackup] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folders = canUseFolders();
  const opts = { empty: backup !== null };
  const thenRestore = (open: (o: typeof opts) => Promise<unknown>) => async () => {
    await open(opts);
    if (backup) await restoreBackup(notebook(), backup);
  };

  const go = (fn: () => Promise<unknown>) => async () => {
    setError(null);
    try {
      await fn();
      onReady();
    } catch (e) {
      // Closing the folder picker isn't an error worth showing.
      if ((e as DOMException).name !== "AbortError") setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (state.status === "reconnect") {
    return (
      <div className="start">
        <div className="start-card">
          <div className="brand-mark big">N</div>
          <h1>Open your notebook</h1>
          <p>
            Your notes are in the folder <strong>{state.folder}</strong>. For your privacy, the browser asks
            again before this site can use it.
          </p>
          <button
            className="btn primary wide"
            onClick={go(async () => {
              if (!(await reconnect())) throw new Error("The browser didn't get permission. Try again.");
            })}
          >
            <FolderOpen size={16} /> Allow access to "{state.folder}"
          </button>
          <button className="btn ghost wide" onClick={go(startInFolder)}>
            Choose a different folder
          </button>
          {error && <p className="notice error">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="start">
      <div className="start-card">
        <div className="brand-mark big">N</div>
        <h1>{backup ? "Restore your backup" : "Welcome to Notebook"}</h1>
        <p>
          {backup ? (
            <>
              Restoring <strong>{backup.name}</strong>. Where should these notes be saved?
            </>
          ) : (
            "Where should your notes be saved? Either way they stay on this computer and aren't uploaded anywhere."
          )}
        </p>
        <div className="choices">
          {folders && (
            <button className="choice" onClick={go(thenRestore(startInFolder))}>
              <FolderOpen size={20} />
              <span className="choice-text">
                <span className="choice-title">
                  A folder on this computer <span className="badge">Recommended</span>
                </span>
                <span className="choice-desc">
                  Pick or make a folder, like Documents/Notebook. Browser clean-ups can't touch it, and the desktop
                  app can open the same folder.
                </span>
              </span>
            </button>
          )}
          <button className="choice" onClick={go(thenRestore(startInBrowser))}>
            <Globe size={20} />
            <span className="choice-text">
              <span className="choice-title">In this browser</span>
              <span className="choice-desc">
                Nothing to set up, but <strong>the browser can erase it</strong>: clearing browsing data does, and
                Safari may after a few weeks without a visit. You'll be reminded to download backups.
              </span>
            </span>
          </button>
        </div>
        {!folders && (
          <p className="muted small">
            This browser can't save to a folder. Chrome and Edge can, or use the desktop app.
          </p>
        )}
        {backup ? (
          <button className="btn ghost sm start-alt" onClick={() => setBackup(null)}>
            Cancel restoring
          </button>
        ) : (
          <button className="btn ghost sm start-alt" onClick={() => fileInput.current?.click()}>
            Have a backup? Start from it instead
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept=".zip,.json"
          hidden
          onChange={(e) => {
            setBackup(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {error && <p className="notice error">{error}</p>}
      </div>
    </div>
  );
}
