# Mage

A personal, Notion-style place for notes and organization: nested pages, a block editor,
databases with table / board / calendar views, and your calendar alongside your tasks.

**Your notes stay on your computer.** There is no server: the app keeps everything in a folder
you choose (or in your browser), so it costs nothing to run no matter how many people use it.

## Run it

```bash
npm install     # first time only
npm run dev     # then open http://localhost:5174
```

The first time, it asks where to save your notes:

- **A folder on this computer** (Chrome and Edge): a real folder, e.g. `Documents/Mage`,
  holding `notebook.json` and an `uploads/` folder of images. The browser can't erase it, and the
  desktop app can open the same folder.
- **In this browser** (any browser): nothing to set up, but clearing browsing data erases it,
  and Safari may erase it after a few weeks without a visit. The app reminds you weekly to
  **Download backup**.

Settings has *Download backup*, *Restore from backup*, and *Move to a folder*.

## Desktop app

```bash
npm run desktop          # build and open the desktop app
npm run desktop:dev      # same, but reloads as you edit code
npm run package:mac      # make release/Mage-<version>-<arch>.dmg (Apple Silicon + Intel)
npm run package:win      # make a Windows installer (best built on Windows)
npm run install:mac      # rebuild and put Mage.app in Applications (quit the app first)
```

The desktop app keeps notes in `~/Documents/Mage` (or `~/Documents/Notebook` if you used it before it was renamed) (Settings → *Change folder…*). Pick a
folder inside iCloud Drive or Dropbox to have it copied to your other computers. In Chrome or Edge,
the website can open the same folder.

It isn't signed with an Apple developer certificate ($99/year), so the first time someone opens
it, macOS says it "can't be opened". They go to **System Settings → Privacy & Security** and
click **Open Anyway** (once). Windows shows "Windows protected your PC": **More info → Run anyway**.

Calendars in the desktop app: Settings → *Calendar links* → paste a private calendar link
(Google Calendar: Settings → your calendar → *Secret address in iCal format*).

### Coming from the first version (data/notebook.db)

```bash
npm run export-old-data          # writes ~/Documents/Notebook and a backup .zip next to it
```

Then either pick that folder ("A folder on this computer"), or click *Have a backup? Start from
it instead* on the welcome screen and choose the .zip.

## Features

- **Pages** inside pages, drag to reorder or nest in the sidebar, emoji icons
- **Editor**: type `/` for headings, checklists, toggles, quotes, code, tables, images
- **Databases**: properties (text, number, select, multi-select, status, date, checkbox, URL),
  table / board / calendar views, filters, sorts, hidden columns. Each row opens as a full page.
- **Templates**: To-do list (status, due date, priority, description), Notes, Empty database
- **Home**: today's calendar events, tasks due in the next 7 days (tick to finish), recent pages
- **Search**: `⌘K` searches titles and page text
- **Import from Notion**: sidebar **+** → *Import from Notion* with Notion's "Markdown & CSV" export
- **Page links**: type `@` to link to another page (or make a new one). Pages show what links to them.
- **Graph**: a map of all your pages and how they connect (sidebar → *Graph*), like Obsidian
- **Drawing**: `/draw` opens a GoodNotes-style drawing window with pages (A4-shaped; add, delete, each with its paper): pen and highlighter with a size slider and any color (hex picker, recent colors), eraser, a text tool (click where to type; on lined or grid paper the text sits on the lines), pictures (button, paste or drop; move and resize), undo/redo. *Paper*: blank, lined (normal, narrow, wide), grid, dots, Oxford (lines with a margin), or your own (pattern, spacing, colors, page color, room at the top, a margin line, or a picture on every page); set it for one page, the whole drawing, or all drawings (also in Settings → Drawings). With a stylus, only the stylus draws and fingers scroll. In the page a drawing shows as its first pages in a small box to click; right-click (two-finger click) → *Show full drawing* shows every page. Typed text is found by search
- **Move blocks anywhere**: drag any block by its ⠿ handle onto a database in the page (a Files & media cell, a row or card, a board column, or the database itself for a new row) or onto a page or database in the sidebar; hold it over a page in the sidebar for a moment and that page opens, so you can drop it between its lines or on a database in it; or ⠿ → *Move to…* to pick any page, row or database. ⌘Z undoes a move (it also comes out of where it went), ⌘⇧Z redoes it; after dropping on a database in a page you opened this way, use ⌘Z or *Undo* in the message. A database block takes its database along to the new page. Gallery cards show a moved drawing as their cover
- **Google Sheets**: `/google sheet` shows a sheet in Google's editor right in the page (editable while signed in to Google in that browser; resizable, menus on or off); `/sheets cell` shows one cell's value in your text and refreshes it every minute (sheets shared as "Anyone with the link", also in the desktop app; private sheets after Settings → Google Sheets → Connect, website only)
- **Combined views**: + → *Combined view* shows rows from several databases together, with
  matching columns merged (e.g. every task from every list on one calendar). Edits go back to
  each row's own database.
- **Repeating tasks**: in a date, choose *Repeat*. Marking the task done makes the next one.
- **Version history**: ••• → *Version history* (last 50 versions per page, kept on your computer)
- **Lock**: ••• → *Lock page* stops accidental edits (databases: columns and views)
- **Colors**: Settings → *Appearance* for your own page background, sidebar, text, sidebar text (picked automatically to suit the sidebar unless you choose one), page title and heading colors (a separate set for light and dark mode, with a live preview, ready-made sets and a hard-to-read warning), the accent color, and your own tag colors (with ready-made palettes)
- **Databases inside pages**: `/database`, `/to-do list database`, `/linked database`
- **Task blocks**: `/task` in any page makes a task that's also a row in a database you choose
- **Formulas**: e.g. `dateAdd(prop("Due"), -3, "days")`; results work in calendars, filters, sorts
- **Automations** (database toolbar): when a row is added / a column changes / a date or formula
  date arrives → set columns and/or notify you
- **Reminders** on any date, as system notifications; *Add to a calendar* (Google Calendar can email you)
- **Gallery view**, with card size, waterfall layout, groups, and hover-only details
- **Tables**: row numbers, wrap text with bullet points, drag column edges to resize
- **Drag rows** by their ⋮⋮ handle (and board cards within a column) to put them in your own order;
  views without a sort show that order. Dragging in a sorted view offers to remove the sort.
- **Select rows** with the checkbox at their left (shift-click for a range, or the header box for all):
  edit a column for all of them, duplicate, or delete (also the Delete key; Esc lets go)
- **All pages**: a Pages tab (every page, row and database) and a Files tab (every picture, document and recording in your pages and Files & media columns), each with a Filter, search and sort
- **Export**: a view as CSV / web page / PDF, a page as PDF / Markdown, or everything (Settings)
- **Relations & rollups**: link rows across databases (two-way), roll up linked values (sum,
  average, earliest date, % done…), including rollups of rollups; boards grouped by a relation;
  sub-items as an indented tree; automations that add or change rows in other databases
- **Views**: table, board, calendar (month / week), gallery, **timeline** (Gantt with zoom and
  "blocked by" arrows), **chart** (bar, line, donut, number); **color rules** on every view
- **Time tracking** column (start/stop clock), **simple tables** (rows without pages)
- **Synced filters**: "this page" (a database inside a page shows only rows linked to it) and
  shared values that update every view at once
- **Duplicate** without "copy of", **offline mode** (never connects to the internet)
- **Files & media** column: photos, scans, PDFs or any file (drop them on a cell); click one to view it
- **Column totals**: under each table column choose sum, average, median, min, max, range, variance,
  standard deviation, counts, percentages, earliest/latest date
- **Database templates**: *New ▾* → *New template*; new rows start with its properties and content
  (`{today}` in its name becomes the date); star one to use it for every new row
- **Buttons**: a *Button* column, or `/button` in any page. *When clicked* runs the steps you add, in
  order: set columns, start/stop the clock, add a page (from a template), edit pages that match
  conditions, open a page or link, add a to-do/line below the button, notify you, or ask "Are you sure?"
- **Formulas across relations**: `prop("Tasks").filter(current.prop("Done")).map(current.prop("Hours")).sum()`,
  plus `sum`, `average`, `median`, `variance`, `stdev`, `first`, `join`, `unique`…
- **Trash** with restore, light/dark mode, text size (Small to Extra large, per device), font (Default, System, Serif, Rounded, Mono, or any font on your computer; for pages or, with "Change all text to this font", everything), `⌘\` toggles the sidebar
- **Full width** by default (Settings or each page's ••• can switch it); the desktop app opens filling
  the screen and remembers its size

## Sync between devices (optional, free)

Each device keeps its own full copy and shares it as its own file (`notebook-<device>.json`) in a
place you choose; every device merges the others' files. No server is involved.

- **Website:** Settings → *Sync with Google Drive*. Makes a "Mage sync" folder in your Drive.
  The app can only see files it created (Google's `drive.file` permission).
- **Desktop app:** pick a notebook folder that's already synced (iCloud Drive, Dropbox, or
  Google Drive for desktop → *My Drive/Mage sync* to share with the website), then Settings →
  *This folder is synced*.
- **Your own server (WebDAV), website and desktop app:** Settings → *Sync with your own server*.
  Works with a tiny Docker server reached through Tailscale (guide: `public/self-host.html`, live at
  https://magenotes.pages.dev/self-host), a NAS, or Nextcloud. The website needs the server to allow
  `https://magenotes.pages.dev` (CORS); the desktop app sends requests itself, so any server works.
- **Passphrase lock (Google Drive or your own server):** every file is scrambled on the device
  (PBKDF2 → AES-256-GCM) before upload, so the sync place only stores gibberish. A hint is kept
  in `mage-lock.json` next to the notes. Forgot it? Any device can start over with a new one.

## Publishing the website (Cloudflare Pages, free, works with a private repo)

1. Push this folder to a **private** GitHub repository (`main` branch).
2. Sign up free at dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git**.
   Let Cloudflare see only this repository, then:
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `VITE_GOOGLE_CLIENT_ID` = your Google OAuth client ID (optional)
3. **Save and Deploy.** The site appears at `https://<project>.pages.dev` (this one is
   **https://magenotes.pages.dev**), and every push to `main`
   publishes again. Add that address under *Authorized JavaScript origins* in Google Cloud.

`.node-version` tells Cloudflare which Node to build with. `.github/workflows/check.yml` runs the
tests on GitHub for every push. The privacy policy is at `public/privacy.html` (published as `/privacy.html`).

### Google verification checklist (to let anyone sign in)

1. Google Auth Platform → **Branding**: app name, logo, support email, **homepage**
   (`https://magenotes.pages.dev`), **privacy policy** (`https://magenotes.pages.dev/privacy`; Cloudflare
   drops the `.html`), and **authorized domain** `magenotes.pages.dev` (verify it in Google Search Console
   with the HTML-file method: put the file in `public/` and push).
2. **Data access**: `calendar.readonly` (sensitive), `drive.file` (non-sensitive) and
   `spreadsheets.readonly` (sensitive). For each, say why: "shows the user's events next to their
   tasks", "saves the user's notebook to their own Drive so their devices can sync", and "shows values
   from cells the user picks in their own spreadsheets inside their notes, read-only".
3. **Demo video** (unlisted YouTube link): show the sign-in screen with the permissions, then
   events appearing on Home and a calendar view, then turning on Drive sync and the "Mage sync" folder in Drive.
4. **Audience** → *Publish app* → submit for verification. Until approved, up to 100 test users can use it.

## Google Calendar on the website

The website reads Google Calendar with "Sign in with Google", straight from the browser. You
(the person publishing the site) make one free Google OAuth client:

1. [Google Cloud Console](https://console.cloud.google.com/projectcreate): create a project.
2. Enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com),
   the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) (sync) and the
   [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) (cells from private sheets).
3. [Google Auth Platform](https://console.cloud.google.com/auth/branding): app name, support email,
   and add the `.../auth/calendar.readonly`, `.../auth/drive.file` and `.../auth/spreadsheets.readonly`
   scopes under *Data access*.
4. [Clients](https://console.cloud.google.com/auth/clients): create a **Web application** client.
   Under *Authorized JavaScript origins* add `http://localhost:5174` (and later your website's address).
5. Put the Client ID in a file called `.env.local` in this folder:
   ```
   VITE_GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
   ```
   and restart `npm run dev`. No client secret is needed.

While the app is in Google's "Testing" mode only the test users you list can sign in (up to 100).
To open it to everyone, submit it for verification (privacy policy, homepage, demo video).

The desktop app uses private calendar links (.ics) instead, which need no setup.

## Code map

```
src/
  engine/        where notes live: the notebook engine, storage (browser / folder / desktop),
                 backups. Merging copies of a notebook (for sync) is in notebook.ts.
  lib/           pure logic with tests (filters, sorting, dates, templates, Notion import)
  lib/calendar/  Google Calendar (website) and calendar links (desktop)
  store.ts       the screens' copy of the pages; edits go straight to the engine
  components/    shared UI (sidebar, editor, popovers, property editors)
  views/         screens (start, page, database views, home, trash, settings)
electron/        the desktop app: window, folder access, calendar downloads (main.cjs, preload.cjs)
scripts/         one-off tools (moving data from the first version)
```

`npm test` runs the tests.
