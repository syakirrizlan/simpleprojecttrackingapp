# Accumax Project Tracker

A personal, offline-first tracker for projects run for Accumax Resources: status, milestones, tech stack, site and a work log.

All data lives in the browser (IndexedDB). There is no server and no login. Cloud sync is kept in view for a later phase.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript | Typed data model; a renamed field breaks the build, not your data |
| UI | React 19 + React Router | Same patterns as Small Farmer Super App |
| Build | Vite | Instant dev server, static build output |
| Storage | Dexie (IndexedDB) | Indexed queries, live-updating UI, versioned schema, path to sync later |
| Offline | vite-plugin-pwa | Installable on phone, works without signal |
| Hosting | Vercel | Free static hosting, deploys on push |

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

On first launch the app adds six **sample projects** (codes `ACX-SAMPLE-…`). Remove them from **Settings → Remove sample projects**.

## Project layout

```
src/
├─ main.tsx              entry: router, service worker, first-run seed
├─ App.tsx               layout + routes
├─ types.ts              Project, Milestone, LogEntry, statuses, backup shape
├─ db/
│  ├─ db.ts              Dexie schema (version 1)
│  └─ seed.ts            sample projects, clearSamples()
├─ lib/
│  ├─ format.ts          dates (local time zone), overdue checks
│  └─ exportData.ts      JSON backup / import, CSV export
├─ components/           Sidebar, StatusPill, ProgressBar, KpiCard, TagList, …
├─ pages/                Dashboard, Projects, Board, ProjectDetail, Settings, NotFound
└─ styles/               tokens.css (light/dark), app.css
```

## Routes

| Path | Page |
|---|---|
| `/` | Dashboard: counts, overdue, next milestones |
| `/projects` | List with search (`?q=`) and status filter (`?status=`) |
| `/projects/:id` | Project detail: milestones, details, work log |
| `/board` | Status board: Lead → Proposal → Active → On hold → Completed |
| `/settings` | Backup export/import, CSV export, sample data |

## Data model

- **Project**: code, title, description, client (text), type, status, techTags[], site, links[], startDate, dueDate, progress
- **Milestone**: projectId, title, dueDate, done, order
- **LogEntry**: projectId, date, note

Dates are stored as `YYYY-MM-DD` strings in local time. To change the schema, add `this.version(2).stores({...})` in `src/db/db.ts`; never edit an existing version.

## Backups

Data stays in one browser on one device. Use **Settings → Export JSON backup** regularly. Importing a backup replaces all current data.

## Roadmap

- **MVP (next):** create/edit/delete projects, milestones and log entries; drag and drop on the board
- **Phase 2:** tasks per milestone, timeline view, markdown tech notes, attachments
- **Phase 3 (KIV):** cloud sync, reminders, weekly summary
