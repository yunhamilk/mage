# Notebook

A personal Notion alternative: nested pages, BlockNote editor, databases (table/board/calendar),
Google Calendar overlay. Single user for now, built to scale later.

## Tech
- Vite + React 19 + TypeScript, zustand for state, BlockNote (Mantine) editor, lucide-react icons
- Server: Node 26 runs `.ts` directly (type stripping, so only erasable TS syntax: no enums or
  parameter properties; imports use `.ts` extensions). Express 5 + built-in `node:sqlite`.
- `npm run dev` → web on http://localhost:5174, API on :3001 (Vite proxies /api, changeOrigin off
  so Google's redirect URI stays on 5174). `npm test` runs Vitest.

## Layout
- `server/db.ts` is the only place that touches SQLite. Schema changes = append to `MIGRATIONS`.
- `src/lib/` is pure, tested logic (no React). Keep filter/sort/date/schema math there with tests.
- Pages and database rows are the same table: a row is a page whose parent is a `database` page.
  Row values live in `props` keyed by property id; the database's `schema` holds properties + views.
- Google secrets stay server-side (settings table); never return them from an API route.

## Conventions
- The owner is new to coding: explain changes plainly and commit after each working feature.
- User data lives in `data/` (gitignored). Never delete it without asking.
