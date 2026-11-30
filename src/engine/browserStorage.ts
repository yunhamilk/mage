// Notes kept inside the browser (IndexedDB). Works in every browser, but the browser can erase it
// (clearing site data, or Safari after weeks without a visit), so the app nudges people to back up.
import { localStorageKV, type Storage } from "./storage.ts";

const DB = "notebook";
const STORE = "files";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
      req.result.createObjectStore("handles");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(store: string, key: string): Promise<T | null> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSet(store: string, key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    if (value === null) tx.objectStore(store).delete(key);
    else tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbKeys(store: string): Promise<string[]> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAllKeys();
    req.onsuccess = () => resolve(req.result.map(String));
    req.onerror = () => reject(req.error);
  });
}

export function browserStorage(): Storage {
  return {
    kind: "browser",
    label: "This browser",
    readNotebook: () => idbGet<string>(STORE, "notebook.json"),
    writeNotebook: (json) => idbSet(STORE, "notebook.json", json),
    readFile: (name) => idbGet<Blob>(STORE, name),
    writeFile: (name, data) => idbSet(STORE, name, data),
    listFiles: async () => (await idbKeys(STORE)).filter((k) => k !== "notebook.json"),
    local: localStorageKV("notebook.browser"),
  };
}

/** Asks the browser not to erase our data when space runs low. Returns whether it agreed. */
export async function askToKeepData(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
