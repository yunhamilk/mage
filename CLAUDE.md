# Mage

(The project folder and internal names still say "notebook": notebook.json, localStorage keys, the
IndexedDB name, NOTEBOOK_* test env vars. Keep them; renaming would lose people's saved data.)

A personal Notion alternative: nested pages, BlockNote editor, databases (table/board/calendar),
calendar overlay, Notion import. Local-first: no server; each user's notes stay on their device.

## Plan (agreed 2026-11-29)
1. ✅ Local-first engine shared by website and desktop app (`src/engine/`)
2. ✅ Desktop app (Electron) + private calendar links (.ics)
3. ✅ Website: folder storage in Chrome/Edge, browser storage elsewhere. Repo is PRIVATE (owner's choice);
   hosted on Cloudflare Pages at https://magenotes.pages.dev (build `npm run build`, output `dist`;
   privacy policy at /privacy). Every push to main redeploys. GitHub Actions only runs checks.
   Commits should use the owner's GitHub username + no-reply email, never their real name.
4. ✅ Sync: `src/engine/sync.ts` (one `notebook-<device>.json` per device, merge the rest) through Google
   Drive (`syncTargets.ts`, drive.file), a synced folder, or the user's own WebDAV server (`webdav.ts`;
   guide in `public/self-host.html`: Docker hacdias/webdav + Tailscale). Untested against real Google
   and a real WebDAV server (tests use a stand-in server).
   Optional passphrase lock (`syncLock.ts`): files are AES-GCM scrambled before upload; `mage-lock.json`
   holds salt, hint and a check value, never the key. Each device keeps its key in `storage.local`
   (`sync.lock`). Rule: a device that has the key never falls back to uploading unscrambled files
   unless the lock removal is proven with the key, or the person confirms it.
5. ✅ `public/privacy.html` (contact: yunha.create@gmail.com) + verification checklist in README
6. Later: a phone app (owner wants one), which could also sync phone ↔ computer directly.

## Tech
- Vite + React 19 + TypeScript, zustand, BlockNote (Mantine), lucide-react, fflate (zip)
- `npm run dev` → http://localhost:5174. `npm test` runs Vitest.
- Scripts run with Node 26 type stripping: erasable TS only (no enums or parameter properties),
  imports use `.ts` extensions.

## How data works
- `src/engine/notebook.ts`: every page is a set of fields; each field keeps the timestamp
  (hybrid logical clock, `clock.ts`) of its last change. Merge = newest per field. "Delete forever"
  leaves a tombstone. Page bodies edited on two devices → the losing device keeps a
  "(conflicted copy)" page. Don't break `merge()` symmetry; tests in `notebook.test.ts`.
- Storage (`storage.ts`) is notebook.json + uploads/<name>. Same layout for browser (IndexedDB),
  folder (File System Access), desktop (Electron preload bridge), and backup zips.
- Images in pages are stored as `notebook://uploads/<name>` and resolved by `resolveFileUrl`.
- A row is a page whose parent is a `database` page; row values are fields `p:<propertyId>`.

## Features worth knowing about
- Page links are BlockNote links with href `#/p/<id>`; `Notebook.linksFrom/backlinks` read them (graph, "Linked from").
  main.tsx swallows mouse events on these links before the editor sees them; letting ProseMirror handle
  the press while the page unmounts froze the tab.
- Combined views: a database whose schema has `sources`; `src/lib/combine.ts` merges columns by name+type and
  `useDatabase` writes edits back to the source rows. Its own schema only stores views/sources.
- Repeating tasks: row prop `<datePropId>:repeat`; `store.update` makes the next row when a row becomes done.
- Version history: `history/<pageId>.json` in storage (device-only, not synced).
- Custom colors: OptionColor can be "#rrggbb"; palette + accent are notebook settings (`palette.custom`, `theme.accent`).

- Calculated values: `src/lib/compute.ts` (Computer) works out formulas, relations and rollups across
  databases with a loop guard. Use it (not applyFormulas) anywhere that needs computed values.
- Relations: values are arrays of row ids; two-way pairs point at each other with `relation.reverseId`;
  `store.update` keeps both sides in step (`syncRelations`).
- Filters can contain `@page` (the page an inline database is shown in) and `$var:<id>` (shared values).

## Desktop app
- `electron/main.cjs` + `preload.cjs` expose `window.notebookDesktop` (file ops limited to the notebook
  folder, plus `fetchText` for .ics links). Test with NOTEBOOK_HIDDEN=1 NOTEBOOK_PROFILE=… NOTEBOOK_FOLDER=…
  and `--remote-debugging-port` so a real user's Documents/Notebook is never touched.
- Everything is bundled by Vite, so all npm packages are devDependencies (keeps node_modules out of the app).
- `http` in the bridge sends WebDAV requests from the main process (only GET/PUT/PROPFIND/MKCOL), so
  servers don't need CORS for the desktop app.

## Conventions
- The owner is new to coding: explain changes plainly and commit after each working feature.
- Never delete user notebook data (data/, ~/Documents/Notebook, IndexedDB) without asking.
