import { describe, expect, it } from "vitest";
import { toCsv, toHtml, fileName } from "./exporters.ts";
import type { DatabaseSchema, PageMeta } from "./types.ts";

const schema: DatabaseSchema = {
  properties: [
    { id: "t", name: "Tags", type: "multi_select", options: [{ id: "a", name: "school", color: "red" }, { id: "b", name: "fun", color: "blue" }] },
    { id: "d", name: "Due", type: "date" },
    { id: "n", name: "Notes", type: "text" },
  ],
  views: [],
};
const row = (title: string, props: PageMeta["props"]): PageMeta => ({
  id: title, parentId: "db", kind: "page", title, icon: null, schema: null, props, position: 0, createdAt: "", updatedAt: "", trashedAt: null,
});

describe("export", () => {
  it("makes a CSV with quotes where needed", () => {
    const csv = toCsv([row('Say "hi"', { t: ["a", "b"], d: "2026-12-01T09:30", n: "line 1\nline 2" })], schema);
    expect(csv.split("\r\n")[0]).toBe("﻿Name,Tags,Due,Notes");
    expect(csv).toContain('"Say ""hi""","school, fun",2026-12-01 09:30,"line 1\nline 2"');
  });
  it("leaves out hidden columns", () => {
    const csv = toCsv([row("A", {})], schema, { id: "v", name: "", type: "table", filters: [], sorts: [], hiddenProperties: ["n", "t"] });
    expect(csv.split("\r\n")[0]).toBe("﻿Name,Due");
  });
  it("makes a safe web page", () => {
    const html = toHtml("<Books>", [row("<script>", { t: ["a"] })], schema);
    expect(html).toContain("&lt;Books&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain(">school</span>");
  });
  it("makes safe file names", () => {
    expect(fileName('a/b:c*?"')).toBe("a b c");
    expect(fileName("   ")).toBe("Untitled");
  });
});
