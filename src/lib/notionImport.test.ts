import { describe, expect, it } from "vitest";
import {
  buildImport,
  inferType,
  pageBody,
  parseCsv,
  parseNotionDate,
  readExport,
  resolvePath,
  stripNotionId,
} from "./notionImport.ts";
import type { NewPage, SelectOption } from "./types.ts";

const enc = new TextEncoder();
const ID1 = "1a2b3c4d5e6f708192a3b4c5d6e7f809";
const ID2 = "aaaabbbbccccdddd1111222233334444";
const ID3 = "99998888777766665555444433332222";

// A small but realistic "Markdown & CSV" export of a calendar database inside a page.
function fakeExport() {
  const csv = [
    "﻿Name,Date,Status,Tags,Done,Link",
    `Dentist,"November 30, 2026 2:30 PM",Not started,"health, errands",No,`,
    `Trip to LA,"December 4, 2026 → December 7, 2026",In progress,travel,No,https://example.com`,
    `Essay due,2026-12-01,Done,school,Yes,`,
    `"Coffee, with Sam",,Not started,,No,`,
  ].join("\n");
  return new Map<string, Uint8Array>([
    [`Export/Life ${ID1}.md`, enc.encode(`# Life\n\nMy life planner. See [Calendar](Life%20${ID1}/Calendar%20${ID2}.csv).\n`)],
    [`Export/Life ${ID1}/Calendar ${ID2}.csv`, enc.encode(csv.replace("Essay due", "Essay due"))],
    [`Export/Life ${ID1}/Calendar ${ID2}_all.csv`, enc.encode(csv)],
    [
      `Export/Life ${ID1}/Calendar ${ID2}/Dentist ${ID3}.md`,
      enc.encode(
        `# Dentist\n\nDate: November 30, 2026 2:30 PM\nStatus: Not started\nTags: health, errands\n\nBring insurance card.\n\n![card](Dentist%20${ID3}/card.png)\n`,
      ),
    ],
    [`Export/Life ${ID1}/Calendar ${ID2}/Dentist ${ID3}/card.png`, new Uint8Array([137, 80, 78, 71])],
  ]);
}

describe("CSV and names", () => {
  it("reads quoted fields with commas and line breaks", () => {
    expect(parseCsv('a,"b, c","line\nbreak"\r\n1,"say ""hi""",3')).toEqual([
      ["a", "b, c", "line\nbreak"],
      ["1", 'say "hi"', "3"],
    ]);
  });

  it("strips Notion's long ids from file names", () => {
    expect(stripNotionId(`Calendar ${ID2}_all.csv`)).toBe("Calendar");
    expect(stripNotionId(`My notes ${ID1}.md`)).toBe("My notes");
  });

  it("resolves URL-encoded relative links", () => {
    expect(resolvePath("A/B/page.md", "Sub%20dir/img.png")).toBe("A/B/Sub dir/img.png");
    expect(resolvePath("A/B/page.md", "../x.md")).toBe("A/x.md");
  });
});

describe("parseNotionDate", () => {
  it.each([
    ["November 29, 2026", { start: "2026-11-29" }],
    ["Nov 29, 2026 2:30 PM", { start: "2026-11-29T14:30" }],
    ["November 29, 2026 12:05 AM (PST)", { start: "2026-11-29T00:05" }],
    ["2026-11-29", { start: "2026-11-29" }],
    ["2026-11-29T14:00:00.000+09:00", { start: "2026-11-29T14:00" }],
    ["2026/11/29", { start: "2026-11-29" }],
    ["11/29/2026", { start: "2026-11-29" }],
    ["29/11/2026", { start: "2026-11-29" }],
    ["29 November 2026", { start: "2026-11-29" }],
    ["December 4, 2026 → December 7, 2026", { start: "2026-12-04", end: "2026-12-07" }],
    ["2025-07-15→2025-07-20", { start: "2025-07-15", end: "2025-07-20" }],
    ["November 29, 2026 2:00 PM → 4:00 PM", { start: "2026-11-29T14:00", end: "2026-11-29T16:00" }],
  ])("%s", (input, expected) => {
    expect(parseNotionDate(input)).toEqual(expected);
  });

  it("rejects things that aren't dates", () => {
    expect(parseNotionDate("Dentist")).toBeNull();
    expect(parseNotionDate("13/13/2026")).toBeNull();
    expect(parseNotionDate("")).toBeNull();
  });
});

describe("inferType", () => {
  it("guesses column types from the values", () => {
    expect(inferType("Date", ["November 30, 2026", "", "2026-12-01"])).toBe("date");
    expect(inferType("Done", ["Yes", "No", "No"])).toBe("checkbox");
    expect(inferType("Cost", ["12", "3.50", "1,200"])).toBe("number");
    expect(inferType("Link", ["https://a.com", ""])).toBe("url");
    expect(inferType("Status", ["Done", "Not started", "Done"])).toBe("status");
    expect(inferType("Tags", ["health, errands", "travel"])).toBe("multi_select");
    expect(inferType("Priority", ["High", "Low", "High", "Low"])).toBe("select");
    expect(inferType("Notes", ["went well", "rescheduled twice", "ok"])).toBe("text");
  });
});

describe("pageBody", () => {
  it("drops the title and property lines Notion adds to row pages", () => {
    const md = "# Dentist\n\nDate: Nov 30\nStatus: Done\n\nNote: bring card\n";
    expect(pageBody(md, ["Date", "Status"])).toBe("Note: bring card");
  });
});

describe("whole export", () => {
  const files = fakeExport();
  const summary = readExport(files);
  const pages = buildImport(files, summary, {
    toBlocks: (md) => [{ type: "paragraph", md }],
    uploads: new Map([[`Export/Life ${ID1}/Calendar ${ID2}/Dentist ${ID3}/card.png`, "/api/uploads/x.png"]]),
  });
  const byTitle = (t: string) => pages.find((p) => p.title === t)!;
  const db = byTitle("Calendar");
  const prop = (name: string) => db.schema!.properties.find((p) => p.name === name)!;
  const md = (p: NewPage) => (p.content?.[0] as { md: string } | undefined)?.md ?? "";

  it("finds the page and the database, preferring the _all.csv", () => {
    expect(summary.pages.map((p) => p.title)).toEqual(["Life"]);
    expect(summary.databases.map((d) => d.path)).toEqual([`Export/Life ${ID1}/Calendar ${ID2}_all.csv`]);
    expect(summary.images).toHaveLength(1);
  });

  it("keeps the page → database → rows nesting", () => {
    expect(byTitle("Life").parentId).toBeUndefined();
    expect(db.parentId).toBe(byTitle("Life").id);
    expect(pages.filter((p) => p.parentId === db.id).map((p) => p.title)).toEqual([
      "Dentist",
      "Trip to LA",
      "Essay due",
      "Coffee, with Sam",
    ]);
  });

  it("turns columns into the right properties, with a calendar view first", () => {
    expect(db.schema!.properties.map((p) => [p.name, p.type])).toEqual([
      ["Date", "date"],
      ["Date end", "date"],
      ["Status", "status"],
      ["Tags", "multi_select"],
      ["Done", "checkbox"],
      ["Link", "url"],
    ]);
    expect(db.schema!.views[0]).toMatchObject({ type: "calendar", dateProperty: prop("Date").id });
    const groups = Object.fromEntries(prop("Status").options!.map((o: SelectOption) => [o.name, o.group]));
    expect(groups).toEqual({ "Not started": "todo", "In progress": "in_progress", Done: "done" });
  });

  it("fills in each row's values, including date ranges", () => {
    const trip = byTitle("Trip to LA");
    expect(trip.props![prop("Date").id]).toBe("2026-12-04");
    expect(trip.props![prop("Date end").id]).toBe("2026-12-07");
    expect(byTitle("Dentist").props![prop("Date").id]).toBe("2026-11-30T14:30");
    expect(byTitle("Essay due").props![prop("Done").id]).toBe(true);
    expect((byTitle("Dentist").props![prop("Tags").id] as string[]).length).toBe(2);
  });

  it("brings over row notes with images, and links between pages", () => {
    expect(md(byTitle("Dentist"))).toContain("Bring insurance card.");
    expect(md(byTitle("Dentist"))).toContain("![card](/api/uploads/x.png)");
    expect(md(byTitle("Dentist"))).not.toContain("Status:");
    expect(md(byTitle("Life"))).toContain(`[Calendar](#/p/${db.id})`);
  });

  it("puts several top-level items under one wrapper page", () => {
    const two = new Map(files);
    two.set(`Other ${ID3}.md`, enc.encode("# Other\n\nhi"));
    const out = buildImport(two, readExport(two), { toBlocks: () => [], uploads: new Map(), wrapperTitle: "Imported" });
    const wrapper = out.find((p) => p.title === "Imported")!;
    expect(out.filter((p) => p.parentId === wrapper.id).map((p) => p.title).sort()).toEqual(["Life", "Other"]);
  });

  it("imports a lone CSV too", () => {
    const one = new Map([["Calendar.csv", enc.encode("Name,When\nA,2026-01-02\nB,2026-01-03")]]);
    const out = buildImport(one, readExport(one), { toBlocks: () => [], uploads: new Map() });
    expect(out.map((p) => p.title)).toEqual(["Calendar", "A", "B"]);
  });
});
