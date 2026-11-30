import { describe, expect, it } from "vitest";
import { Notebook } from "./notebook.ts";
import { memoryStorage } from "./storage.ts";
import { memoryTarget, syncWith } from "./sync.ts";
import { seed } from "./seed.ts";

const para = (text: string) => [{ type: "paragraph", content: [{ type: "text", text, styles: {} }] }];

async function twoDevices() {
  const laptop = await Notebook.open(memoryStorage(), seed);
  const drive = memoryTarget();
  await syncWith(laptop, drive);
  // The phone starts empty and gets everything from Drive.
  const phone = await Notebook.open(memoryStorage());
  await syncWith(phone, drive);
  return { laptop, phone, drive };
}

describe("sync through a shared place", () => {
  it("a new device gets everything", async () => {
    const { laptop, phone } = await twoDevices();
    expect(phone.listPages().map((p) => p.title).sort()).toEqual(laptop.listPages().map((p) => p.title).sort());
  });

  it("edits on each device reach the other, and each device only writes its own file", async () => {
    const { laptop, phone, drive } = await twoDevices();
    const a = laptop.createPage({ title: "From the laptop" });
    const b = phone.createPage({ title: "From the phone" });
    await syncWith(laptop, drive);
    await syncWith(phone, drive);
    await syncWith(laptop, drive);
    for (const nb of [laptop, phone]) {
      expect(nb.getPage(a.id)?.title).toBe("From the laptop");
      expect(nb.getPage(b.id)?.title).toBe("From the phone");
    }
    expect([...drive.files.keys()].filter((n) => n.startsWith("notebook-")).length).toBe(2);
  });

  it("the same page edited on both keeps both versions", async () => {
    const { laptop, phone, drive } = await twoDevices();
    const id = laptop.listPages().find((p) => p.title === "Getting started")!.id;
    laptop.setContent(id, para("laptop version"));
    await new Promise((r) => setTimeout(r, 2));
    phone.setContent(id, para("phone version"));
    await syncWith(laptop, drive);
    await syncWith(phone, drive);
    await syncWith(laptop, drive);
    await syncWith(phone, drive);
    for (const nb of [laptop, phone]) {
      expect(nb.getContent(id)).toEqual(para("phone version"));
      const copy = nb.listPages().find((p) => p.title.includes("conflicted copy"))!;
      expect(nb.getContent(copy.id)).toEqual(para("laptop version"));
    }
  });

  it("copies images both ways", async () => {
    const { laptop, phone, drive } = await twoDevices();
    const url = await laptop.putFile(new Blob(["png bytes"]), "png");
    await syncWith(laptop, drive);
    const r = await syncWith(phone, drive);
    expect(r.imagesDown).toBe(1);
    const name = url.replace("notebook://", "");
    expect(await (await phone.storage.readFile(name))!.text()).toBe("png bytes");
  });

  it("doesn't upload again when nothing changed", async () => {
    const { laptop, drive } = await twoDevices();
    let writes = 0;
    const counting = { ...drive, write: async (n: string, d: string | Blob) => (writes++, drive.write(n, d)) };
    await syncWith(laptop, counting);
    await syncWith(laptop, counting);
    expect(writes).toBe(0);
  });
});
