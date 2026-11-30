import { describe, expect, it } from "vitest";
import { Notebook } from "./notebook.ts";
import { memoryStorage } from "./storage.ts";
import { seed } from "./seed.ts";

const open = (json: string | null = null) => Notebook.open(memoryStorage(json), seed);
const para = (text: string) => [{ type: "paragraph", content: [{ type: "text", text, styles: {} }] }];

describe("one notebook", () => {
  it("starts with a welcome page and a Tasks database", async () => {
    const nb = await open();
    const titles = nb.listPages().map((p) => p.title);
    expect(titles).toContain("Getting started");
    expect(titles).toContain("Tasks");
  });

  it("creates, edits, saves the body of a page and finds it in search", async () => {
    const nb = await open();
    const page = nb.createPage({ title: "Biology" });
    nb.updatePage(page.id, { icon: "🧪" });
    nb.setContent(page.id, para("Mitochondria"));
    expect(nb.getPage(page.id)!.icon).toBe("🧪");
    expect(nb.getContent(page.id)).toEqual(para("Mitochondria"));
    expect(nb.search("mitochon")[0].id).toBe(page.id);
  });

  it("trashes a page with the pages inside it, restores, and deletes forever", async () => {
    const nb = await open();
    const parent = nb.createPage({ title: "Parent" });
    const child = nb.createPage({ title: "Child", parentId: parent.id });
    expect(nb.trashPage(parent.id).sort()).toEqual([parent.id, child.id].sort());
    expect(nb.getPage(child.id)!.trashedAt).not.toBeNull();
    nb.restorePage(parent.id);
    expect(nb.getPage(child.id)!.trashedAt).toBeNull();
    nb.deletePage(parent.id);
    expect(nb.getPage(child.id)).toBeNull();
  });

  it("saves to storage and opens again exactly the same", async () => {
    const storage = memoryStorage();
    const nb = await Notebook.open(storage, seed);
    const p = nb.createPage({ title: "Kept", props: { a: 1 } });
    nb.setContent(p.id, para("still here"));
    await nb.save();
    const again = await Notebook.open(storage);
    expect(again.getPage(p.id)).toMatchObject({ title: "Kept", props: { a: 1 } });
    expect(again.getContent(p.id)).toEqual(para("still here"));
    expect(again.listPages().length).toBe(nb.listPages().length);
  });
});

/** Two devices that start from the same notebook. */
async function twoDevices() {
  const a = await open();
  await a.save();
  const shared = JSON.stringify(a.toFile());
  const b = await open(shared);
  const page = a.createPage({ title: "Shared", props: { status: "todo", due: null } });
  a.setContent(page.id, para("v1"));
  b.merge(a.toFile());
  return { a, b, id: page.id };
}

describe("merging two devices", () => {
  it("edits to different fields both survive", async () => {
    const { a, b, id } = await twoDevices();
    a.updatePage(id, { title: "Renamed on A" });
    b.updatePage(id, { props: { status: "done", due: null } });
    a.merge(b.toFile());
    b.merge(a.toFile());
    for (const nb of [a, b]) expect(nb.getPage(id)).toMatchObject({ title: "Renamed on A", props: { status: "done" } });
  });

  it("the newest edit to the same field wins, the same on both sides", async () => {
    const { a, b, id } = await twoDevices();
    a.updatePage(id, { title: "First" });
    await new Promise((r) => setTimeout(r, 2));
    b.updatePage(id, { title: "Second" });
    a.merge(b.toFile());
    b.merge(a.toFile());
    expect(a.getPage(id)!.title).toBe("Second");
    expect(b.getPage(id)!.title).toBe("Second");
  });

  it("a body edited on one device simply updates the other", async () => {
    const { a, b, id } = await twoDevices();
    b.setContent(id, para("v2 from B"));
    const r = a.merge(b.toFile());
    expect(r.conflicts).toBe(0);
    expect(a.getContent(id)).toEqual(para("v2 from B"));
  });

  it("a body edited on both devices keeps both: the loser becomes a conflicted copy", async () => {
    const { a, b, id } = await twoDevices();
    a.setContent(id, para("A's version"));
    await new Promise((r) => setTimeout(r, 2));
    b.setContent(id, para("B's version"));
    const ra = a.merge(b.toFile()); // A's edit loses here
    const rb = b.merge(a.toFile()); // B already wins; A made the copy
    expect(ra.conflicts).toBe(1);
    expect(rb.conflicts).toBe(0);
    b.merge(a.toFile());
    for (const nb of [a, b]) {
      expect(nb.getContent(id)).toEqual(para("B's version"));
      const copy = nb.listPages().find((p) => p.title === "Shared (conflicted copy)")!;
      expect(nb.getContent(copy.id)).toEqual(para("A's version"));
    }
  });

  it("deleting forever can't be undone by an older copy", async () => {
    const { a, b, id } = await twoDevices();
    a.deletePage(id);
    b.updatePage(id, { title: "edited after" });
    b.merge(a.toFile());
    a.merge(b.toFile());
    expect(a.getPage(id)).toBeNull();
    expect(b.getPage(id)).toBeNull();
  });

  it("merging is the same in either order (and doing it twice changes nothing)", async () => {
    const { a, b, id } = await twoDevices();
    a.updatePage(id, { icon: "🍎" });
    b.createPage({ title: "Only on B" });
    const c = await open(JSON.stringify(a.toFile()));
    c.merge(b.toFile());
    a.merge(b.toFile());
    const again = a.merge(b.toFile());
    expect(again.changed).toBe(false);
    const view = (nb: Notebook) => nb.listPages().map((p) => [p.id, p.title, p.icon]).sort();
    expect(view(a)).toEqual(view(c));
  });

  it("restoring my own older backup doesn't make a conflicted copy", async () => {
    const { a, id } = await twoDevices();
    const backup = a.toFile();
    a.setContent(id, para("newer"));
    expect(a.merge(backup).conflicts).toBe(0);
    expect(a.getContent(id)).toEqual(para("newer"));
  });

  it("two apps sharing one folder pick up each other's changes when saving", async () => {
    const storage = memoryStorage();
    const desktop = await Notebook.open(storage, seed);
    await desktop.save();
    const browser = await Notebook.open({ ...storage, local: memoryStorage().local });
    const p = browser.createPage({ title: "Written in the browser" });
    await browser.save();
    desktop.createPage({ title: "Written in the app" });
    await desktop.save();
    const titles = desktop.listPages().map((x) => x.title);
    expect(titles).toContain("Written in the browser");
    expect(titles).toContain("Written in the app");
    expect(desktop.getPage(p.id)).not.toBeNull();
  });
});

describe("links, lock and history", () => {
  const linkTo = (id: string, label: string) => [
    { type: "paragraph", content: [{ type: "link", href: `#/p/${id}`, content: [{ type: "text", text: label, styles: {} }] }] },
  ];

  it("knows which pages link where, both ways", async () => {
    const nb = await open();
    const a = nb.createPage({ title: "A" });
    const b = nb.createPage({ title: "B" });
    nb.setContent(a.id, linkTo(b.id, "B"));
    expect(nb.linksFrom(a.id)).toEqual([b.id]);
    expect(nb.backlinks(b.id)).toEqual([a.id]);
    nb.setContent(a.id, para("no more link"));
    expect(nb.backlinks(b.id)).toEqual([]);
  });

  it("locks and unlocks a page", async () => {
    const nb = await open();
    const p = nb.createPage({ title: "Recipe" });
    nb.updatePage(p.id, { locked: true });
    expect(nb.getPage(p.id)!.locked).toBe(true);
    nb.updatePage(p.id, { locked: false });
    expect(nb.getPage(p.id)!.locked).toBe(false);
  });

  it("keeps the earlier version of a page and can put it back", async () => {
    const nb = await open();
    const p = nb.createPage({ title: "Essay" });
    nb.setContent(p.id, para("first draft"));
    nb.setContent(p.id, para("second draft")); // first edit session: keeps "first draft"
    await new Promise((r) => setTimeout(r, 10));
    const versions = await nb.history(p.id);
    expect(versions.map((v) => v.content)).toEqual([para("first draft")]);
    await nb.restoreVersion(p.id, versions[0].content);
    expect(nb.getContent(p.id)).toEqual(para("first draft"));
    expect((await nb.history(p.id)).map((v) => v.content)).toContainEqual(para("second draft"));
  });
});

describe("search", () => {
  it("finds words anywhere: titles, page text and column values, all words required", async () => {
    const nb = await open();
    const tasks = nb.listPages().find((p) => p.title === "Tasks")!;
    const status = tasks.schema!.properties.find((p) => p.name === "Status")!;
    const row = nb.createPage({ parentId: tasks.id, title: "Call the dentist", props: { [status.id]: status.options![1].id } });
    const page = nb.createPage({ title: "Recipes" });
    nb.setContent(page.id, para("Grandma's lemon cake needs three lemons and a lot of butter"));
    expect(nb.search("lemon butter").map((h) => h.id)).toEqual([page.id]);
    expect(nb.search("butter lemon")[0].snippet).toContain("lemon cake");
    expect(nb.search('"lemon cake"').map((h) => h.id)).toEqual([page.id]);
    expect(nb.search('"cake lemon"')).toEqual([]);
    expect(nb.search("dentist in progress").map((h) => h.id)).toEqual([row.id]); // status value
    expect(nb.search("lemon dentist")).toEqual([]);
  });
});
