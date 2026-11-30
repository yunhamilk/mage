import type { DatabaseSchema, NewPage, Property, View } from "./types.ts";
import { addDays, today } from "./dates.ts";

export const newId = () => crypto.randomUUID();

export function makeView(type: View["type"], name: string, extra: Partial<View> = {}): View {
  return { id: newId(), name, type, filters: [], sorts: [], hiddenProperties: [], ...extra };
}

export interface Template {
  id: string;
  name: string;
  icon: string;
  description: string;
  build: () => { page: NewPage; rows: NewPage[] };
}

function todoSchema(): DatabaseSchema {
  const status: Property = {
    id: newId(),
    name: "Status",
    type: "status",
    options: [
      { id: newId(), name: "Not started", color: "gray", group: "todo" },
      { id: newId(), name: "In progress", color: "blue", group: "in_progress" },
      { id: newId(), name: "Done", color: "green", group: "done" },
    ],
  };
  const due: Property = { id: newId(), name: "Due", type: "date" };
  const priority: Property = {
    id: newId(),
    name: "Priority",
    type: "select",
    options: [
      { id: newId(), name: "High", color: "red" },
      { id: newId(), name: "Medium", color: "yellow" },
      { id: newId(), name: "Low", color: "gray" },
    ],
  };
  const description: Property = { id: newId(), name: "Description", type: "text" };
  const doneId = status.options![2].id;
  return {
    properties: [status, due, priority, description],
    views: [
      makeView("table", "To do", {
        filters: [{ id: newId(), propertyId: status.id, op: "is_not", value: doneId }],
        sorts: [{ propertyId: due.id, direction: "asc" }],
      }),
      makeView("board", "Board", { groupBy: status.id }),
      makeView("calendar", "Calendar", { dateProperty: due.id, showGoogleEvents: true }),
      makeView("table", "All tasks"),
    ],
  };
}

const isoDay = (offset: number) => addDays(today(), offset);

export const TEMPLATES: Template[] = [
  {
    id: "todo",
    name: "To-do list",
    icon: "✅",
    description: "Tasks with a status, due date, priority and description.",
    build() {
      const schema = todoSchema();
      const [status, due, priority, description] = schema.properties;
      const page: NewPage = { id: newId(), kind: "database", title: "Tasks", icon: "✅", schema };
      const row = (title: string, s: number, dueIn: number | null, p: number, desc: string) => ({
        parentId: page.id,
        title,
        props: {
          [status.id]: status.options![s].id,
          [due.id]: dueIn === null ? null : isoDay(dueIn),
          [priority.id]: priority.options![p].id,
          [description.id]: desc,
        },
      });
      return {
        page,
        rows: [
          row("Try out the board view", 0, 0, 1, "Click the Board tab above and drag a card."),
          row("Connect Google Calendar", 0, 2, 2, "Settings (bottom left) → Google Calendar."),
          row("Open a task to write notes", 1, 1, 0, "Hover a row and click Open."),
        ],
      };
    },
  },
  {
    id: "notes",
    name: "Notes",
    icon: "🗒️",
    description: "A collection of notes with tags and a date.",
    build() {
      const tags: Property = { id: newId(), name: "Tags", type: "multi_select", options: [] };
      const date: Property = { id: newId(), name: "Date", type: "date" };
      return {
        page: {
          id: newId(),
          kind: "database",
          title: "Notes",
          icon: "🗒️",
          schema: {
            properties: [tags, date],
            views: [
              makeView("table", "All notes", { sorts: [{ propertyId: date.id, direction: "desc" }] }),
              makeView("calendar", "Calendar", { dateProperty: date.id }),
            ],
          },
        },
        rows: [],
      };
    },
  },
  {
    id: "simple",
    name: "Simple table",
    icon: "🧮",
    description: "Just columns, no pages, for trackers and quick lists.",
    build() {
      const date: Property = { id: newId(), name: "Date", type: "date" };
      const amount: Property = { id: newId(), name: "Amount", type: "number" };
      const note: Property = { id: newId(), name: "Note", type: "text" };
      return {
        page: {
          id: newId(),
          kind: "database",
          title: "",
          icon: null,
          schema: {
            simpleRows: true,
            properties: [date, amount, note],
            views: [makeView("table", "Table", { hiddenProperties: ["title"], rowNumbers: true })],
          },
        },
        rows: [],
      };
    },
  },
  {
    id: "combined",
    name: "Combined view",
    icon: "🔀",
    description: "See rows from several databases together, e.g. every task on one calendar.",
    build() {
      return {
        page: {
          id: newId(),
          kind: "database",
          title: "",
          icon: null,
          schema: {
            properties: [],
            sources: [],
            views: [makeView("table", "All"), makeView("calendar", "Calendar", { showGoogleEvents: true })],
          },
        },
        rows: [],
      };
    },
  },
  {
    id: "empty",
    name: "Empty database",
    icon: "🗃️",
    description: "Start from scratch and add your own properties.",
    build() {
      return {
        page: {
          id: newId(),
          kind: "database",
          title: "",
          icon: null,
          schema: { properties: [], views: [makeView("table", "Table")] },
        },
        rows: [],
      };
    },
  },
];
