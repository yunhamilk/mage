// Locking synced notes with a passphrase. When the lock is on, every file a device puts in the
// shared place (Google Drive, your own server…) is scrambled on the device first, so whoever runs
// that place only ever stores gibberish. Each device keeps its own notes unscrambled as before.
//
// How it works:
//   - The passphrase is stretched into a key with PBKDF2 (600,000 rounds, so guessing is slow).
//   - Each file is scrambled with AES-GCM. GCM also detects any change to the file, so a file that
//     was tampered with (or swapped for another file) is refused rather than merged.
//   - "mage-lock.json" in the shared place says whether the place is locked. It holds the salt (so
//     every device turns the same passphrase into the same key), a small scrambled "check" (so a
//     wrong passphrase is caught straight away), and the hint. It never holds the passphrase or key.
//   - Each device remembers the key it made, so the passphrase is asked for once per device.
import type { SyncTarget } from "./sync.ts";

export const LOCK_FILE = "mage-lock.json";
const MAGIC = new TextEncoder().encode("MAGE-LOCKED-1\n");
const ITERATIONS = 600_000;
const CHECK = "mage";

export interface LockFile {
  mage: "lock";
  v: 1;
  /** The lock was removed. */
  off?: boolean;
  salt?: string;
  iterations?: number;
  hint?: string;
  /** Scrambled with the key: proves a passphrase is right. */
  check?: string;
  /** For `off`: scrambled with the old key, so devices know a passphrase holder removed it. */
  proof?: string;
}

/** What a device remembers about the lock (kept on the device, never synced). */
export interface DeviceLock {
  key: string;
  salt: string;
  iterations: number;
  hint: string;
}

/** The place is locked and this device doesn't have the (current) passphrase. */
export class PassphraseNeeded extends Error {
  hint: string;
  /** This device had a passphrase, but the lock was changed on another device. */
  changed: boolean;
  constructor(hint: string, changed: boolean) {
    super(changed ? "The passphrase was changed on another device" : "Your synced notes are locked with a passphrase");
    this.hint = hint;
    this.changed = changed;
  }
}

/** The lock was removed, but not in a way this device can confirm came from you. */
export class LockRemoved extends Error {
  constructor() {
    super("The lock on your synced notes was removed");
  }
}

export class WrongPassphrase extends Error {
  constructor() {
    super("That passphrase doesn't match");
  }
}

// ---------- small helpers ----------

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function bytesOf(data: string | Blob): Promise<Uint8Array<ArrayBuffer>> {
  return typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(await data.arrayBuffer());
}

export function isLocked(bytes: Uint8Array): boolean {
  if (bytes.length < MAGIC.length) return false;
  for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC[i]) return false;
  return true;
}

// ---------- keys and scrambling ----------

export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations = ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

async function exportKey(key: CryptoKey): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
}

export function importKey(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", fromBase64(b64), "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Scrambles `bytes`. The file name is mixed in, so a file can't be passed off as a different one. */
export async function lockBytes(key: CryptoKey, name: string, bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(name) }, key, bytes),
  );
  const out = new Uint8Array(MAGIC.length + iv.length + sealed.length);
  out.set(MAGIC, 0);
  out.set(iv, MAGIC.length);
  out.set(sealed, MAGIC.length + iv.length);
  return out;
}

/** Unscrambles, or null if the file isn't locked with this key or was changed. */
export async function unlockBytes(key: CryptoKey, name: string, bytes: Uint8Array): Promise<Uint8Array | null> {
  if (!isLocked(bytes)) return null;
  const iv = bytes.slice(MAGIC.length, MAGIC.length + 12);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(name) },
        key,
        bytes.slice(MAGIC.length + 12),
      ),
    );
  } catch {
    return null;
  }
}

async function seal(key: CryptoKey, label: string): Promise<string> {
  return toBase64(await lockBytes(key, `${LOCK_FILE}#${label}`, new TextEncoder().encode(CHECK)));
}

async function opens(key: CryptoKey, label: string, sealed: string | undefined): Promise<boolean> {
  if (!sealed) return false;
  try {
    const bytes = await unlockBytes(key, `${LOCK_FILE}#${label}`, fromBase64(sealed));
    return bytes !== null && new TextDecoder().decode(bytes) === CHECK;
  } catch {
    return false;
  }
}

// ---------- the shared place, seen through the lock ----------

/**
 * The shared place as sync sees it. With a key, files are scrambled on the way out and
 * unscrambled on the way in, and anything not locked with this key is ignored. Without a key,
 * locked files are ignored (rather than treated as damaged notes or images).
 */
export function lockedTarget(inner: SyncTarget, key: CryptoKey | null): SyncTarget {
  return {
    images: inner.images,
    list: () => inner.list(),
    async read(name) {
      const data = await inner.read(name);
      if (data === null) return null;
      const bytes = await bytesOf(data);
      if (!key) return isLocked(bytes) ? null : data;
      const open = await unlockBytes(key, name, bytes);
      return open ? new Blob([open as BlobPart]) : null;
    },
    async write(name, data) {
      if (!key) return inner.write(name, data);
      const sealed = await lockBytes(key, name, await bytesOf(data));
      await inner.write(name, new Blob([sealed], { type: "application/octet-stream" }));
    },
  };
}

export async function readLock(target: SyncTarget): Promise<LockFile | null> {
  const data = await target.read(LOCK_FILE);
  if (data === null) return null;
  try {
    const lock = JSON.parse(typeof data === "string" ? data : await data.text()) as LockFile;
    return lock && lock.mage === "lock" ? lock : null;
  } catch {
    return null;
  }
}

async function writeLock(target: SyncTarget, lock: LockFile): Promise<void> {
  await target.write(LOCK_FILE, JSON.stringify(lock, null, 2));
}

async function lockFor(key: CryptoKey, device: DeviceLock): Promise<LockFile> {
  return { mage: "lock", v: 1, salt: device.salt, iterations: device.iterations, hint: device.hint, check: await seal(key, "on") };
}

/**
 * Works out how this device should sync: with which key, or none. Throws PassphraseNeeded or
 * LockRemoved when the person has to decide something first.
 */
export async function openLock(
  target: SyncTarget,
  device: DeviceLock | null,
): Promise<{ key: CryptoKey | null; forget: boolean; hint?: string }> {
  const lock = await readLock(target);
  if (!device) {
    if (!lock || lock.off) return { key: null, forget: false };
    throw new PassphraseNeeded(lock.hint ?? "", false);
  }
  const key = await importKey(device.key);
  if (!lock) {
    // The lock file went missing (or this is a fresh place): put it back rather than quietly
    // sending notes unscrambled.
    await writeLock(target, await lockFor(key, device));
    return { key, forget: false };
  }
  if (lock.off) {
    if (await opens(key, "off", lock.proof)) return { key: null, forget: true };
    throw new LockRemoved();
  }
  if (lock.salt === device.salt && (await opens(key, "on", lock.check))) return { key, forget: false, hint: lock.hint ?? "" };
  throw new PassphraseNeeded(lock.hint ?? "", true);
}

/** Locks the place with a new passphrase (replacing any lock that was there). */
export async function createLock(target: SyncTarget, passphrase: string, hint: string): Promise<DeviceLock> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  const device: DeviceLock = { key: await exportKey(key), salt: toBase64(salt), iterations: ITERATIONS, hint: hint.trim() };
  await writeLock(target, await lockFor(key, device));
  return device;
}

/** Checks a passphrase against the place's lock and returns what the device should remember. */
export async function enterPassphrase(target: SyncTarget, passphrase: string): Promise<DeviceLock> {
  const lock = await readLock(target);
  if (!lock || lock.off || !lock.salt) throw new Error("Your synced notes aren't locked anymore");
  const iterations = lock.iterations ?? ITERATIONS;
  if (!(iterations >= 100_000 && iterations <= 10_000_000)) throw new Error("The lock file looks damaged");
  const key = await deriveKey(passphrase, fromBase64(lock.salt), iterations);
  if (!(await opens(key, "on", lock.check))) throw new WrongPassphrase();
  return { key: await exportKey(key), salt: lock.salt, iterations, hint: lock.hint ?? "" };
}

/** Removes the lock. With the device's key, other devices accept it without asking. */
export async function removeLock(target: SyncTarget, device: DeviceLock | null): Promise<void> {
  const lock: LockFile = { mage: "lock", v: 1, off: true };
  if (device) lock.proof = await seal(await importKey(device.key), "off");
  await writeLock(target, lock);
}

export async function changeHint(target: SyncTarget, device: DeviceLock, hint: string): Promise<DeviceLock> {
  const next = { ...device, hint: hint.trim() };
  await writeLock(target, await lockFor(await importKey(device.key), next));
  return next;
}
