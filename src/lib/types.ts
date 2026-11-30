// Shared shapes used across the app.

export type PropertyType =
  | "text"
  | "number"
  | "select"
  | "multi_select"
  | "status"
  | "date"
  | "checkbox"
  | "url"
  | "formula";

/** One of the built-in color names, or your own color as "#rrggbb". */
export type OptionColor =
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red"
  | (string & {});

/** Status options belong to one of three groups, like Notion's To-do / In progress / Complete. */
export type StatusGroup = "todo" | "in_progress" | "done";

export interface SelectOption {
  id: string;
  name: string;
  color: OptionColor;
  group?: StatusGroup; // only for "status" properties
}

export interface Property {
  id: string;
  name: string;
  type: PropertyType;
  options?: SelectOption[]; // select / multi_select / status
  formula?: string; // formula columns: the expression, e.g. dateAdd(prop("Due"), -3, "days")
  /** Formula columns: what kind of value the formula gives (worked out when it runs). */
  resultType?: "text" | "number" | "date" | "checkbox";
}

export type FilterOp =
  | "is"
  | "is_not"
  | "contains"
  | "is_empty"
  | "is_not_empty"
  | "checked"
  | "unchecked"
  | "before"
  | "after";

export interface Filter {
  id: string;
  propertyId: string; // "title" means the page name
  op: FilterOp;
  value?: string;
}

export interface Sort {
  propertyId: string; // "title" means the page name
  direction: "asc" | "desc";
}

export type ViewType = "table" | "board" | "calendar" | "gallery";

export interface View {
  id: string;
  name: string;
  type: ViewType;
  filters: Filter[];
  sorts: Sort[];
  hiddenProperties: string[];
  groupBy?: string; // board: a select/status property id
  dateProperty?: string; // calendar: a date property id
  showGoogleEvents?: boolean; // calendar: overlay Google Calendar events
  // gallery
  cardPreview?: "content" | "none"; // show the page's first image (or text) on the card
  cardSize?: "small" | "medium" | "large";
  hideNew?: boolean; // hide the "+ New" buttons
  hideIcons?: boolean;
  galleryLayout?: "grid" | "waterfall"; // waterfall = cards keep their own height, like Pinterest
  // table
  rowNumbers?: boolean; // a 1, 2, 3… column
  wrap?: boolean; // cells show all their text, several lines and bullet points
  widths?: Record<string, number>; // column widths in pixels (by property id, or "title")
  detailsOnHover?: boolean; // show properties only when the pointer is over the card
}

/** "When … then …" rules that run by themselves. */
export interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  createdAt: string; // date triggers never fire for times before this
  trigger:
    | { type: "created" }
    | { type: "changed"; propId: string; to?: string } // to: an option id, "checked" or "unchecked"
    | { type: "date"; propId: string; offsetMinutes: number }; // negative = before the date
  actions: AutomationAction[];
}

export type AutomationAction =
  | { type: "set"; propId: string; value: PropertyValue }
  | { type: "setFormula"; propId: string; formula: string }
  | { type: "notify"; message: string };

export interface DatabaseSchema {
  properties: Property[];
  views: View[];
  /** A combined view: shows the rows of these databases together (it has no rows of its own). */
  sources?: string[];
  /** In a combined view, where "New" puts new rows. */
  defaultSource?: string;
  automations?: Automation[];
}

/** A date property value: "2026-12-01" or "2026-12-01T14:30". */
export type DateValue = string;

export type PropertyValue = string | number | boolean | string[] | null;

export type PageKind = "page" | "database";

/** Everything about a page except its body, which is loaded separately. */
export interface PageMeta {
  id: string;
  parentId: string | null;
  kind: PageKind;
  title: string;
  icon: string | null;
  schema: DatabaseSchema | null; // only for databases
  props: Record<string, PropertyValue>; // only for rows inside a database
  position: number;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
  /** Locked pages can't be edited until unlocked (databases: columns and views stay as they are). */
  locked?: boolean;
  /** Use the whole window width. Unset = follow Settings → Full width by default. */
  fullWidth?: boolean | null;
}

export type PagePatch = Partial<
  Pick<PageMeta, "parentId" | "title" | "icon" | "schema" | "props" | "position" | "locked" | "fullWidth">
>;

export interface NewPage {
  id?: string;
  parentId?: string | null;
  kind?: PageKind;
  title?: string;
  icon?: string | null;
  schema?: DatabaseSchema | null;
  props?: Record<string, PropertyValue>;
  content?: unknown[];
  position?: number;
}
