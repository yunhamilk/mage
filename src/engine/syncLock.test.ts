import { describe, expect, it } from "vitest";
import { Notebook } from "./notebook.ts";
import { memoryStorage } from "./storage.ts";
import { memoryTarget, syncWith, type SyncTarget } from "./sync.ts";
import { seed } from "./seed.ts";
import {
  LOCK_FILE,
  LockRemoved,
  PassphraseNeeded,
  WrongPassphrase,
  changeHint,
  createLock,
  deriveKey,
  enterPassphrase,
  isLocked,
  lockBytes,
  lockedTarget,
  openLock,
  readLock,
  removeLock,
  unlockBytes,
  type DeviceLock,
} from "./syncLock.ts";

const text = (s: string) => new TextEncoder().encode(s);

/** One device's sync, the way syncRunner does it. */
async function sync(nb: Notebook, place: SyncTarget, device: DeviceLock | null, rewrite = false) {
  const { key, forget } = await openLock(place, device);
  const r = await syncWith(nb, lockedTarget(place, key), { rewrite });
  return { ...r, locked: !!key, forget };
}

async function bytesOf(data: string | Blob) {
  return typeof data === "string" ? text(data) : new Uint8Array(await data.arrayBuffer());
}

describe("scrambling files", () => {
  it("round-trips, and refuses a wrong key, a changed byte, or a different file name", async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey("correct horse", salt, 100_000);
    const other = await deriveKey("wrong horse", salt, 100_000);
    const sealed = await lockBytes(key, "notebook-a.json", text("hello"));
    expect(isLocked(sealed)).toBe(true);
    expect(new TextDecoder().decode((await unlockBytes(key, "notebook-a.json", sealed))!)).toBe("hello");
    expect(await unlockBytes(other, "notebook-a.json", sealed)).toBeNull();
    expect(await unlockBytes(key, "notebook-b.json", sealed)).toBeNull();
    const changed = sealed.slice();
    changed[changed.length - 1] ^= 1;
    expect(await unlockBytes(key, "notebook-a.json", changed)).toBeNull();
    expect(await unlockBytes(key, "notebook-a.json", text("hello"))).toBeNull();
  });
});

describe("syncing with a passphrase lock", () => {
  async function lockedPair() {
    const laptop = await Notebook.open(memoryStorage(), seed);
    const place = memoryTarget();
    await sync(laptop, place, null);
    await laptop.putFile(new Blob(["png bytes"]), "png");
    await sync(laptop, place, null);
    const laptopLock = await createLock(place, "correct horse battery", "the stable");
    await sync(laptop, place, laptopLock, true);
    return { laptop, place, laptopLock };
  }

  it("leaves nothing readable in the shared place", async () => {
    const { place } = await lockedPair();
    for (const [name, data] of place.files) {
      if (name === LOCK_FILE) continue;
      expect(isLocked(await bytesOf(data)), name).toBe(true);
    }
    const lock = (await readLock(place))!;
    expect(lock.hint).toBe("the stable");
    expect(JSON.stringify(lock)).not.toContain("correct horse");
  });

  it("a new device needs the passphrase, shows the hint, and then gets everything", async () => {
    const { laptop, place, laptopLock } = await lockedPair();
    const phone = await Notebook.open(memoryStorage());
    const err = await sync(phone, place, null).catch((e) => e);
    expect(err).toBeInstanceOf(PassphraseNeeded);
    expect((err as PassphraseNeeded).hint).toBe("the stable");
    expect(phone.listPages()).toHaveLength(0);

    await expect(enterPassphrase(place, "wrong")).rejects.toBeInstanceOf(WrongPassphrase);
    const phoneLock = await enterPassphrase(place, "correct horse battery");
    const r = await sync(phone, place, phoneLock, true);
    expect(r.locked).toBe(true);
    expect(r.imagesDown).toBe(1);
    expect(phone.listPages().map((p) => p.title).sort()).toEqual(laptop.listPages().map((p) => p.title).sort());

    // And changes flow both ways.
    const page = phone.createPage({ title: "Written on the phone" });
    await sync(phone, place, phoneLock);
    await sync(laptop, place, laptopLock);
    expect(laptop.getPage(page.id)?.title).toBe("Written on the phone");
  });

  it("ignores unlocked files while locked, and locked files while unlocked", async () => {
    const { laptop, place, laptopLock } = await lockedPair();
    place.files.set("notebook-intruder.json", JSON.stringify({ pages: {} }));
    const r = await sync(laptop, place, laptopLock);
    expect(r.devices).toBe(0);

    const stranger = await Notebook.open(memoryStorage());
    const view = lockedTarget(place, null);
    expect(await view.read(`notebook-${laptop.clock.device}.json`)).toBeNull();
    expect(stranger.listPages()).toHaveLength(0);
  });

  it("puts a missing lock file back instead of uploading unscrambled notes", async () => {
    const { laptop, place, laptopLock } = await lockedPair();
    place.files.delete(LOCK_FILE);
    const r = await sync(laptop, place, laptopLock);
    expect(r.locked).toBe(true);
    expect((await readLock(place))?.salt).toBe(laptopLock.salt);
  });

  it("removing the lock with the passphrase is accepted by other devices; otherwise they ask", async () => {
    const { place, laptopLock } = await lockedPair();
    const phone = await Notebook.open(memoryStorage());
    const phoneLock = await enterPassphrase(place, "correct horse battery");
    await sync(phone, place, phoneLock, true);

    await removeLock(place, laptopLock);
    const r = await sync(phone, place, phoneLock);
    expect(r.forget).toBe(true);
    expect(r.locked).toBe(false);

    // Someone without the passphrase "removes" it: devices don't just believe that.
    const again = await createLock(place, "another passphrase", "");
    await removeLock(place, null);
    await expect(sync(phone, place, again)).rejects.toBeInstanceOf(LockRemoved);
  });

  it("starting over with a new passphrase makes other devices ask again", async () => {
    const { place, laptopLock } = await lockedPair();
    await createLock(place, "a brand new passphrase", "new");
    const laptop = await Notebook.open(memoryStorage());
    const err = await sync(laptop, place, laptopLock).catch((e) => e);
    expect(err).toBeInstanceOf(PassphraseNeeded);
    expect((err as PassphraseNeeded).changed).toBe(true);
    expect((err as PassphraseNeeded).hint).toBe("new");
  });

  it("changing the hint keeps the same passphrase", async () => {
    const { place, laptopLock } = await lockedPair();
    const next = await changeHint(place, laptopLock, "  the barn ");
    expect(next.hint).toBe("the barn");
    expect((await readLock(place))?.hint).toBe("the barn");
    const phoneLock = await enterPassphrase(place, "correct horse battery");
    expect(phoneLock.hint).toBe("the barn");
  });
});
