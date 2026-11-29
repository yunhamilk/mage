# Notebook

A personal, Notion-style place for notes and organization: nested pages, a block editor,
databases with table / board / calendar views, and Google Calendar events alongside your tasks.

## Run it

```bash
npm install     # first time only
npm run dev     # then open http://localhost:5174
```

`npm run dev` starts two things: the **web app** (Vite, port 5174) and the **API server**
(port 3001), which saves everything to `data/notebook.db`. Keep the terminal open while you use it.

To stop: press `Ctrl+C` in that terminal.

## Where your stuff lives

- `data/notebook.db`: all pages, databases and settings (one SQLite file)
- `data/uploads/`: images you paste into pages

**Back up** by copying the `data` folder somewhere safe (iCloud Drive, a USB stick…).
It is not in git on purpose, so your notes never get pushed anywhere by accident.

## Features

- **Pages** inside pages, drag to reorder or nest in the sidebar, emoji icons
- **Editor**: type `/` for headings, checklists, toggles, quotes, code, tables, images
- **Databases**: properties (text, number, select, multi-select, status, date, checkbox, URL),
  table / board / calendar views, filters, sorts, hidden columns. Each row opens as a full page.
- **Templates**: To-do list (status, due date, priority, description), Notes, Empty database
- **Home**: today's Google Calendar events, tasks due in the next 7 days (tick to finish), recent pages
- **Search**: `⌘K` searches titles and page text
- **Import from Notion**: sidebar **+** → *Import from Notion*. Takes Notion's "Markdown & CSV"
  export zip (or one database CSV). Keeps pages, nesting, databases, row notes and images;
  date ranges become a "… end" date and show across every day in calendar views.
- **Trash** with restore, light/dark mode, `⌘\` toggles the sidebar

## Google Calendar

Open **Settings** in the app and follow the steps there. You make your own free Google OAuth
client, so nothing goes through anyone else's server. It's read-only: the app shows your events
but never changes them.

## Code map

```
server/          the API server (Node + Express + built-in SQLite)
  db.ts          every database read/write: the only file to change for a hosted DB
  app.ts         the /api routes
  google.ts      Google sign-in + calendar events
  seed.ts        the pages you see on first run
src/
  lib/           pure logic with tests (filters, sorting, dates, templates, column changes)
  store.ts       app state; edits appear instantly and save in the background
  components/    shared UI (sidebar, editor, popovers, property editors)
  views/         screens (page, database views, home, trash, settings)
```

`npm test` runs the tests. `npm start` builds the app and serves everything from port 3001.

## Growing it later

The app is already split into a browser app and an API server, so it can move online without
a rewrite:

1. **Use it on your phone / other computers**: deploy the server (Railway, Fly.io and Render
   have free tiers) and add a login. Every database read/write is in `server/db.ts`, so moving
   to Postgres means changing that one file.
2. **Multiple people**: add a `user_id` (or `workspace_id`) column to `pages` and filter by it in
   `db.ts`. Database changes go through the `MIGRATIONS` list, so existing data upgrades automatically.
3. **Two-way calendar**: change the Google scope in `server/google.ts` to
   `calendar.events` to create events from tasks.
