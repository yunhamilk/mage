// The pages you see the very first time the app runs.
import type { Notebook } from "./notebook.ts";
import { TEMPLATES } from "../lib/templates.ts";

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text, styles: {} }] });
const h = (text: string) => ({
  type: "heading",
  props: { level: 2 },
  content: [{ type: "text", text, styles: {} }],
});
const bullet = (text: string) => ({
  type: "bulletListItem",
  content: [{ type: "text", text, styles: {} }],
});

export function seed(db: Notebook) {
  db.createPage({
    title: "Getting started",
    icon: "👋",
    content: [
      p("Welcome to your notebook. Everything you write is saved automatically on your computer. See Settings for where."),
      h("Writing"),
      bullet("Type / for headings, to-do checkboxes, lists, quotes, tables, images and more."),
      bullet("Select text to bold, italicize, link or color it."),
      bullet("Drag the ⋮⋮ handle on the left of a block to move it."),
      h("Organizing"),
      bullet("Hover a page in the sidebar and click + to put a page inside it."),
      bullet("Databases (like Tasks) have table, board and calendar views. Each row is its own page."),
      bullet("Press ⌘K to search everything."),
      h("Google Calendar"),
      bullet("Open Settings at the bottom of the sidebar to connect it. Your events then show on Home and in calendar views."),
    ],
  });

  const { page, rows } = TEMPLATES.find((t) => t.id === "todo")!.build();
  db.createPage(page);
  for (const r of rows) db.createPage(r);
}
