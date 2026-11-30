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
  | "formula"
  | "relation"
  | "rollup"
  | "timer"
  | "files"
  | "button";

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
  /** Relation columns: which database the linked rows live in, and its matching column if two-way. */
  relation?: { databaseId: string; reverseId?: string };
  /** Rollup columns: look through a relation at a column of the linked rows and sum it up. */
  rollup?: { relationId: string; propertyId: string; fn: RollupFn };
  /** Button columns: what the button says, and what it does to its row when clicked. */
  button?: { label: string; actions: AutomationAction[] };
}

export type RollupFn =
  | "show"
  | "count"
  | "count_values"
  | "count_unique"
  | "count_empty"
  | "sum"
  | "average"
  | "median"
  | "min"
  | "max"
  | "range"
  | "variance"
  | "stdev"
  | "earliest"
  | "latest"
  | "date_range"
  | "checked"
  | "unchecked"
  | "percent_checked"
  | "percent_empty"
  | "percent_not_empty";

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

export type ViewType = "table" | "board" | "calendar" | "gallery" | "timeline" | "chart";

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
  detailsOnHover?: boolean; // show properties only when the pointer is over the card
  galleryLayout?: "grid" | "waterfall"; // waterfall = cards keep their own height, like Pinterest
  // table
  rowNumbers?: boolean; // a 1, 2, 3… column
  wrap?: boolean; // cells show all their text, several lines and bullet points
  widths?: Record<string, number>; // column widths in pixels (by property id, or "title")
  subItems?: string; // a relation to this same database ("Parent item"): show rows as an indented tree
  calculations?: Record<string, RollupFn>; // a summary under each column (by property id, or "title")
  // timeline
  endProperty?: string; // the bar runs from dateProperty to this date
  zoom?: "day" | "week" | "month" | "quarter";
  dependencies?: string; // a relation to this database ("Blocked by"): drawn as arrows
  // calendar
  calendarMode?: "month" | "week";
  weekStart?: 0 | 1; // 0 = Sunday, 1 = Monday
  hideWeekends?: boolean;
  // chart
  chart?: ChartSettings;
  // all views: color rows/cards that match conditions (first matching rule wins)
  colorRules?: ColorRule[];
}

export interface ColorRule {
  id: string;
  color: OptionColor;
  filters: Filter[];
}

export interface ChartSettings {
  kind: "bar" | "line" | "donut" | "number";
  groupBy: string; // a column id, or "createdAt"
  bucket?: "day" | "week" | "month" | "year"; // when grouping by a date
  measure: "count" | "sum" | "average";
  measureProperty?: string; // a number column (for sum / average)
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
  | { type: "notify"; message: string }
  /**
   * Make a row in a database (named like "Review {Name}"), optionally from one of its templates,
   * linked back through a relation here, and opened.
   */
  | { type: "createRow"; databaseId: string; title: string; linkVia?: string; templateId?: string; open?: boolean }
  /** Start, stop, or start/stop a time tracking column's clock. */
  | { type: "timer"; propId: string; mode: "toggle" | "start" | "stop" }
  /** Change a column in every row of a database that matches the conditions (no conditions = every row). */
  | { type: "editRows"; databaseId: string; filters: Filter[]; propId: string; formula: string }
  /** Buttons: open a page ("@this" = the button's own page or row) or a link. */
  | { type: "open"; pageId?: string; url?: string }
  /** Buttons in pages: add a line right under the button ({today} and {Name} are filled in). */
  | { type: "insert"; kind: "paragraph" | "checkListItem" | "bulletListItem" | "heading"; text: string }
  /** Buttons: ask "Are you sure?" and stop if the answer is no. */
  | { type: "confirm"; message: string }
  /** Change a column in every row linked through a relation (e.g. mark a project's tasks Done). */
  | { type: "updateRelated"; relationId: string; propId: string; formula: string };

export interface DatabaseSchema {
  properties: Property[];
  views: View[];
  /** A combined view: shows the rows of these databases together (it has no rows of its own). */
  sources?: string[];
  /** In a combined view, where "New" puts new rows. */
  defaultSource?: string;
  automations?: Automation[];
  /** Rows are just their values (no page to open), for simple trackers and apps. */
  simpleRows?: boolean;
  /** The template "New" uses (a template row's id); none = a blank row. */
  defaultTemplate?: string;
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
