// Two of the places devices can sync through (the third, your own WebDAV server, is in webdav.ts):
//   - Google Drive (website): a "Mage sync" folder in your Drive. The app can only see files it
//     made itself (drive.file permission), never the rest of your Drive.
//   - A folder that's already synced between your computers (desktop app or Chrome folder): iCloud
//     Drive, Dropbox, or Google Drive for desktop. Each device adds its own file next to notebook.json.
import type { SyncTarget } from "./sync.ts";
import type { Storage } from "./storage.ts";
import { googleAccessToken, markGoogleExpired } from "../lib/calendar/google.ts";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_NAME = "Mage sync";
const FOLDER_KEY = "notebook.drive.folder";

export class SignInNeeded extends Error {}

async function drive(path: string, init: RequestInit = {}, base = API): Promise<Response> {
  const token = googleAccessToken("drive");
  if (!token) throw new SignInNeeded("Google Drive needs reconnecting");
  const res = await fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    markGoogleExpired("drive");
    throw new SignInNeeded("Google Drive needs reconnecting");
  }
  if (!res.ok) throw new Error(`Google Drive answered ${res.status}`);
  return res;
}

async function findOrMakeFolder(): Promise<string> {
  try {
    const saved = localStorage.getItem(FOLDER_KEY);
    if (saved) return saved;
  } catch {
    /* ignore */
  }
  const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = (await (await drive(`/files?q=${q}&fields=files(id)&pageSize=1`)).json()) as { files: { id: string }[] };
  let id = found.files[0]?.id;
  if (!id) {
    const made = await drive(`/files?fields=id`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
    });
    id = ((await made.json()) as { id: string }).id;
  }
  try {
    localStorage.setItem(FOLDER_KEY, id);
  } catch {
    /* ignore */
  }
  return id;
}

export async function driveTarget(): Promise<SyncTarget> {
  const folder = await findOrMakeFolder();
  // Drive finds files by id, not name: the names come from listing the folder.
  const ids = new Map<string, string>();
  let listed = false;
  async function list() {
    ids.clear();
    let pageToken = "";
    do {
      const q = encodeURIComponent(`'${folder}' in parents and trashed=false`);
      const res = (await (
        await drive(`/files?q=${q}&fields=nextPageToken,files(id,name)&pageSize=1000${pageToken ? `&pageToken=${pageToken}` : ""}`)
      ).json()) as { files: { id: string; name: string }[]; nextPageToken?: string };
      for (const f of res.files) ids.set(f.name, f.id);
      pageToken = res.nextPageToken ?? "";
    } while (pageToken);
    listed = true;
    return [...ids.keys()];
  }
  return {
    images: true,
    list,
    async read(name) {
      // The lock file is read before sync lists the folder; without this it would look missing.
      if (!listed) await list();
      const id = ids.get(name);
      if (!id) return null;
      // Always the raw bytes: a locked .json file isn't text.
      return (await drive(`/files/${id}?alt=media`)).blob();
    },
    async write(name, data) {
      if (!listed) await list(); // otherwise a second file with the same name would be made
      const body = typeof data === "string" ? new Blob([data], { type: "application/json" }) : data;
      const id = ids.get(name);
      if (id) {
        await drive(`/files/${id}?uploadType=media`, { method: "PATCH", body }, UPLOAD);
        return;
      }
      // A new file: name and folder go in the first part, the contents in the second.
      const boundary = `nb${crypto.randomUUID().replace(/-/g, "")}`;
      const meta = JSON.stringify({ name, parents: [folder] });
      const multipart = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${body.type || "application/octet-stream"}\r\n\r\n`,
        body,
        `\r\n--${boundary}--`,
      ]);
      const res = await drive(
        `/files?uploadType=multipart&fields=id`,
        { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multipart },
        UPLOAD,
      );
      ids.set(name, ((await res.json()) as { id: string }).id);
    },
  };
}

export function forgetDriveFolder() {
  try {
    localStorage.removeItem(FOLDER_KEY);
  } catch {
    /* ignore */
  }
}

/** Syncing through the notebook's own folder (when that folder is synced by iCloud, Dropbox…). */
export function folderTarget(storage: Storage): SyncTarget | null {
  if (!storage.listRoot) return null;
  return {
    // Images are copied as "upload-<name>" too, so a website syncing through Google Drive gets them.
    images: true,
    list: () => storage.listRoot!(),
    read: async (name) => storage.readFile(name),
    write: async (name, data) => storage.writeFile(name, typeof data === "string" ? new Blob([data], { type: "application/json" }) : data),
  };
}
