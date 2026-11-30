// Syncing through your own server, using WebDAV: an old, simple standard for keeping files on a
// server. It works with a tiny server you run yourself (see public/self-host.html), a NAS
// (Synology, QNAP…), Nextcloud, or a hosted WebDAV service.
//
// The website talks to the server from the browser, so the server has to allow requests from the
// website (CORS). The desktop app sends its requests from the app itself (electron/main.cjs), so
// any WebDAV server works there.
import type { SyncTarget } from "./sync.ts";
import { desktopBridge } from "./desktopStorage.ts";
import { toBase64 } from "./syncLock.ts";

export interface WebdavSettings {
  /** The folder to sync in, e.g. https://box.tail1234.ts.net/mage/ */
  url: string;
  user: string;
  password: string;
}

export interface HttpResponse {
  status: number;
  body: Blob;
}

export type HttpRequest = (url: string, init: { method: string; headers: Record<string, string>; body?: Blob }) => Promise<HttpResponse>;

export class WebdavError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Requests from the page itself (website). */
export const fetchRequest: HttpRequest = async (url, init) => {
  let res: Response;
  try {
    res = await fetch(url, { method: init.method, headers: init.headers, body: init.body, cache: "no-store", credentials: "omit" });
  } catch {
    // Browsers don't say why; these are the usual reasons.
    throw new WebdavError(
      "Couldn't reach the server. Check the address, that the server is on (and Tailscale, if you use it), and that it allows this website (see the self-hosting guide).",
      0,
    );
  }
  return { status: res.status, body: await res.blob() };
};

/** Requests sent by the desktop app instead of the page, so the server doesn't need CORS. */
function bridgeRequest(http: NonNullable<ReturnType<typeof desktopBridge>>["http"]): HttpRequest {
  return async (url, init) => {
    const body = init.body ? new Uint8Array(await init.body.arrayBuffer()) : undefined;
    let res: { status: number; body: Uint8Array };
    try {
      res = await http!(url, { method: init.method, headers: init.headers, body });
    } catch (e) {
      throw new WebdavError(`Couldn't reach the server (${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': /, "") : e})`, 0);
    }
    return { status: res.status, body: new Blob([res.body as BlobPart]) };
  };
}

export function defaultRequest(): HttpRequest {
  const http = desktopBridge()?.http;
  return http ? bridgeRequest(http) : fetchRequest;
}

/** Tidies what someone typed into a folder address ending in "/". Throws if it can't be used. */
export function folderUrl(input: string): string {
  let text = input.trim();
  if (!/^[a-z]+:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    throw new Error("That doesn't look like a web address");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("The address should start with https://");
  if (u.username || u.password) throw new Error("Put the username and password in their own boxes, not in the address");
  u.hash = "";
  u.search = "";
  if (!u.pathname.endsWith("/")) u.pathname += "/";
  return u.toString();
}

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>`;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()],
  );

const decodePath = (p: string) => {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
};

/**
 * The file names in a PROPFIND (Depth: 1) answer for `folder`. Leaves out the folder itself and
 * sub-folders. Servers differ in namespace prefixes (D:, d:, none…) and in how they write
 * addresses (full URL or path), so this only relies on <href> and <collection>.
 */
export function parseListing(xml: string, folder: string): string[] {
  const base = new URL(folder);
  const folderPath = decodePath(base.pathname).replace(/\/+$/, "");
  const names: string[] = [];
  const responses = xml.match(/<(?:[\w.-]+:)?response[\s>][\s\S]*?<\/(?:[\w.-]+:)?response\s*>/gi) ?? [];
  for (const r of responses) {
    const href = /<(?:[\w.-]+:)?href[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?href\s*>/i.exec(r)?.[1];
    if (!href) continue;
    if (/<(?:[\w.-]+:)?collection[\s/>]/i.test(r)) continue;
    let path: string;
    try {
      path = decodePath(new URL(unescapeXml(href.trim()), base).pathname).replace(/\/+$/, "");
    } catch {
      continue;
    }
    const slash = path.lastIndexOf("/");
    if (slash < 0 || path.slice(0, slash) !== folderPath) continue;
    const name = path.slice(slash + 1);
    if (name) names.push(name);
  }
  return names;
}

function authHeader(s: WebdavSettings): Record<string, string> {
  if (!s.user && !s.password) return {};
  return { Authorization: `Basic ${toBase64(new TextEncoder().encode(`${s.user}:${s.password}`))}` };
}

function failure(status: number, what: string): WebdavError {
  if (status === 401) return new WebdavError("The server didn't accept the username or password", status);
  if (status === 403) return new WebdavError("The server says this account isn't allowed to do that (check its permissions)", status);
  if (status === 507) return new WebdavError("The server is out of space", status);
  return new WebdavError(`The server answered ${status} while ${what}`, status);
}

export function webdavTarget(settings: WebdavSettings, request: HttpRequest = defaultRequest()): SyncTarget {
  const folder = folderUrl(settings.url);
  const auth = authHeader(settings);
  const fileUrl = (name: string) => folder + encodeURIComponent(name);
  return {
    images: true,
    async list() {
      const res = await request(folder, {
        method: "PROPFIND",
        headers: { ...auth, Depth: "1", "Content-Type": "application/xml; charset=utf-8" },
        body: new Blob([PROPFIND_BODY]),
      });
      if (res.status === 404) {
        // First time: make the folder.
        const made = await request(folder, { method: "MKCOL", headers: auth });
        if (made.status === 409) throw new WebdavError("The folder above this one doesn't exist on the server", 409);
        if (made.status >= 300 && made.status !== 405) throw failure(made.status, "making the folder");
        return [];
      }
      if (res.status !== 207) throw failure(res.status, "listing files");
      return parseListing(await res.body.text(), folder);
    },
    async read(name) {
      const res = await request(fileUrl(name), { method: "GET", headers: auth });
      if (res.status === 404) return null;
      if (res.status >= 300) throw failure(res.status, `downloading ${name}`);
      return res.body;
    },
    async write(name, data) {
      const body = typeof data === "string" ? new Blob([data], { type: "application/json" }) : data;
      const res = await request(fileUrl(name), {
        method: "PUT",
        headers: { ...auth, "Content-Type": body.type || "application/octet-stream" },
        body,
      });
      if (res.status >= 300) throw failure(res.status, `uploading ${name}`);
    },
  };
}
