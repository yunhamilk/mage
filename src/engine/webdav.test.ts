import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Notebook } from "./notebook.ts";
import { memoryStorage } from "./storage.ts";
import { syncWith } from "./sync.ts";
import { seed } from "./seed.ts";
import { createLock, enterPassphrase, isLocked, lockedTarget, openLock } from "./syncLock.ts";
import { fetchRequest, folderUrl, parseListing, webdavTarget } from "./webdav.ts";

describe("reading a WebDAV folder listing", () => {
  it("understands Go's server (hacdias/webdav): D: prefix, paths", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><D:multistatus xmlns:D="DAV:">
      <D:response><D:href>/mage/</D:href><D:propstat><D:prop><D:resourcetype><D:collection xmlns:D="DAV:"/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
      <D:response><D:href>/mage/notebook-abc123.json</D:href><D:propstat><D:prop><D:resourcetype></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
      <D:response><D:href>/mage/upload-a%20b.png</D:href><D:propstat><D:prop><D:resourcetype/></D:prop></D:propstat></D:response>
      <D:response><D:href>/mage/old/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>
    </D:multistatus>`;
    expect(parseListing(xml, "https://box.example.ts.net/mage/")).toEqual(["notebook-abc123.json", "upload-a b.png"]);
  });

  it("understands Nextcloud (d: prefix, encoded folder names) and full-URL hrefs", () => {
    const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
      <d:response><d:href>/remote.php/dav/files/me/My%20Notes/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
      <d:response><d:href>/remote.php/dav/files/me/My%20Notes/mage-lock.json</d:href><d:propstat><d:prop><d:resourcetype/></d:prop></d:propstat></d:response>
      <d:response><d:href>https://cloud.example.com/remote.php/dav/files/me/My%20Notes/Tom%20&amp;%20Jerry.png</d:href><d:propstat><d:prop><d:resourcetype/></d:prop></d:propstat></d:response>
    </d:multistatus>`;
    expect(parseListing(xml, "https://cloud.example.com/remote.php/dav/files/me/My%20Notes/")).toEqual([
      "mage-lock.json",
      "Tom & Jerry.png",
    ]);
  });

  it("understands a default namespace with no prefix", () => {
    const xml = `<multistatus xmlns="DAV:"><response><href>/s/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>
      <response><href>/s/notebook-x.json</href><propstat><prop><resourcetype/></prop></propstat></response></multistatus>`;
    expect(parseListing(xml, "http://localhost:6065/s/")).toEqual(["notebook-x.json"]);
  });
});

describe("folder addresses", () => {
  it("adds https:// and a final slash, and refuses odd addresses", () => {
    expect(folderUrl("box.tail1234.ts.net/mage")).toBe("https://box.tail1234.ts.net/mage/");
    expect(folderUrl(" http://localhost:6065 ")).toBe("http://localhost:6065/");
    expect(() => folderUrl("ftp://x")).toThrow();
    expect(() => folderUrl("https://me:pw@x.com/")).toThrow(/own boxes/);
  });
});

/** A tiny WebDAV server, enough to behave like the real ones for sync. */
function fakeServer(user: string, password: string) {
  const files = new Map<string, Buffer>();
  const folders = new Set<string>(["/"]);
  const expected = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="webdav"' }).end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url!, "http://x").pathname);
    const parent = path.replace(/[^/]+$/, "");
    if (req.method === "PROPFIND") {
      if (!folders.has(path)) return void res.writeHead(404).end();
      const entry = (href: string, folder: boolean) =>
        `<D:response><D:href>${href}</D:href><D:propstat><D:prop><D:resourcetype>${folder ? "<D:collection/>" : ""}</D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
      const kids = [...files.keys()].filter((f) => f.startsWith(path) && !f.slice(path.length).includes("/"));
      const xml = `<?xml version="1.0" encoding="UTF-8"?><D:multistatus xmlns:D="DAV:">${entry(path, true)}${kids
        .map((f) => entry(f.split("/").map(encodeURIComponent).join("/"), false))
        .join("")}</D:multistatus>`;
      res.writeHead(207, { "Content-Type": "application/xml" }).end(xml);
    } else if (req.method === "MKCOL") {
      if (!folders.has(path.replace(/[^/]+\/$/, ""))) return void res.writeHead(409).end();
      folders.add(path);
      res.writeHead(201).end();
    } else if (req.method === "PUT") {
      if (!folders.has(parent)) return void res.writeHead(409).end();
      files.set(path, body);
      res.writeHead(201).end();
    } else if (req.method === "GET") {
      const f = files.get(path);
      if (!f) return void res.writeHead(404).end();
      res.writeHead(200).end(f);
    } else res.writeHead(405).end();
  });
  return { server, files };
}

describe("syncing through a WebDAV server", () => {
  let server: Server;
  let files: Map<string, Buffer>;
  let base = "";
  beforeAll(async () => {
    ({ server, files } = fakeServer("me", "pässword"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  });
  afterAll(() => server.close());

  it("makes the folder, then two devices share notes and images (locked)", async () => {
    const settings = { url: `${base}/mage`, user: "me", password: "pässword" };
    const place = webdavTarget(settings, fetchRequest);
    expect(await place.list()).toEqual([]); // made the folder

    const laptop = await Notebook.open(memoryStorage(), seed);
    await laptop.putFile(new Blob(["png bytes"]), "png");
    const lock = await createLock(place, "correct horse battery", "hint");
    const opened = await openLock(place, lock);
    await syncWith(laptop, lockedTarget(place, opened.key), { rewrite: true });
    for (const [name, data] of files) if (!name.endsWith("mage-lock.json")) expect(isLocked(data), name).toBe(true);

    const phone = await Notebook.open(memoryStorage());
    const phoneLock = await enterPassphrase(webdavTarget(settings, fetchRequest), "correct horse battery");
    const phonePlace = webdavTarget(settings, fetchRequest);
    const r = await syncWith(phone, lockedTarget(phonePlace, (await openLock(phonePlace, phoneLock)).key));
    expect(r.devices).toBe(1);
    expect(r.imagesDown).toBe(1);
    expect(phone.listPages().length).toBe(laptop.listPages().length);
  });

  it("explains a wrong password", async () => {
    const place = webdavTarget({ url: `${base}/mage/`, user: "me", password: "nope" }, fetchRequest);
    await expect(place.list()).rejects.toThrow(/username or password/);
  });

  it("explains a missing parent folder", async () => {
    const place = webdavTarget({ url: `${base}/no/such/`, user: "me", password: "pässword" }, fetchRequest);
    await expect(place.list()).rejects.toThrow(/doesn't exist/);
  });
});
