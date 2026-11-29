import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";
import { seed } from "./seed.ts";

let server: Server;
let base = "";
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
};

beforeAll(async () => {
  const db = openDb(":memory:");
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("API", () => {
  it("starts with a welcome page and a Tasks database", async () => {
    const { json } = await call("GET", "/api/pages");
    const titles = json.map((p: { title: string }) => p.title);
    expect(titles).toContain("Getting started");
    expect(titles).toContain("Tasks");
  });

  it("creates, edits and saves the body of a page", async () => {
    const { json: page } = await call("POST", "/api/pages", { title: "Biology" });
    await call("PATCH", `/api/pages/${page.id}`, { icon: "🧪" });
    const body = [{ type: "paragraph", content: [{ type: "text", text: "Mitochondria", styles: {} }] }];
    await call("PUT", `/api/pages/${page.id}/content`, body);
    expect((await call("GET", `/api/pages/${page.id}`)).json.icon).toBe("🧪");
    expect((await call("GET", `/api/pages/${page.id}/content`)).json).toEqual(body);
    const hits = (await call("GET", "/api/search?q=mitochon")).json;
    expect(hits[0].id).toBe(page.id);
  });

  it("trashes a page together with the pages inside it, and can restore them", async () => {
    const { json: parent } = await call("POST", "/api/pages", { title: "Parent" });
    const { json: child } = await call("POST", "/api/pages", { title: "Child", parentId: parent.id });
    const { json: t } = await call("POST", `/api/pages/${parent.id}/trash`);
    expect(t.ids.sort()).toEqual([parent.id, child.id].sort());
    expect((await call("GET", `/api/pages/${child.id}`)).json.trashedAt).not.toBeNull();
    await call("POST", `/api/pages/${parent.id}/restore`);
    expect((await call("GET", `/api/pages/${child.id}`)).json.trashedAt).toBeNull();
    await call("DELETE", `/api/pages/${parent.id}`);
    expect((await call("GET", `/api/pages/${child.id}`)).status).toBe(404);
  });

  it("never sends Google secrets to the browser", async () => {
    await call("PUT", "/api/google/config", { clientId: "id-123", clientSecret: "shh" });
    const { json } = await call("GET", "/api/google/status");
    expect(json).toMatchObject({ configured: true, connected: false, clientId: "id-123" });
    expect(JSON.stringify(json)).not.toContain("shh");
  });
});
