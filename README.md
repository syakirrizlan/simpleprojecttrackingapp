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
npm test           # unit tests (Vitest + fake-indexeddb)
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
│  ├─ db.ts              Dexie schema (v1) + v2 upgrade (progress rule)
│  ├─ repo.ts            every write: validate → one transaction → updatedAt + progress
│  ├─ progress.ts        progress rule shared by repo, seed, import and upgrade
│  └─ seed.ts            sample projects, clearSamples()
├─ lib/
│  ├─ format.ts          dates (local time zone), overdue checks
│  ├─ validate.ts        form rules, ValidationError with field messages
│  ├─ markdown.ts        Markdown → sanitised HTML (marked + DOMPurify)
│  ├─ timeline.ts        timeline window and bar maths (pure, tested)
│  ├─ files.ts           file rules: size limit, kinds, what may be shown in place, thumbnails
│  ├─ projectCode.ts     next ACX-YYYY-NNN
│  └─ exportData.ts      JSON backup / import, CSV export
├─ components/           ProjectForm (drawer), MilestoneList, TaskList, NotesTab (lazy), FilesTab (lazy), LogComposer, Modal,
│                        ConfirmDialog, Toast (undo), TagInput, useStatusChange, …
├─ pages/                Dashboard, Projects, Board, Timeline, ProjectDetail, Settings, NotFound
├─ styles/               tokens.css (light/dark), app.css
└─ __tests__/            repo, validation, progress/import tests
```

## Routes

| Path | Page |
|---|---|
| `/` | Dashboard: counts, overdue, next milestones |
| `/projects` | List with search (`?q=`) and status filter (`?status=`) |
| `/projects/:id` | Project detail: milestones, details, work log |
| `/board` | Status board: Lead → Proposal → Active → On hold → Completed |
| `/timeline` | Timeline of all projects (`?months=3\|6\|12`, `?offset=` windows, `?show=all`) |
| `/settings` | Backup export/import, CSV export, sample data |

## Data model

- **Project**: code, title, description, client (text), type, status, techTags[], site, links[], startDate, dueDate, progress, manualProgress
- **Milestone**: projectId, title, dueDate, done, order
- **Task** (0.3.0): projectId, milestoneId, title, done, order
- **Note** (0.4.0): projectId, title, body (Markdown), createdAt, updatedAt
- **Attachment** (0.6.0): projectId, name, type, size, blob, thumb (image preview), createdAt
- **LogEntry**: projectId, date, note

**Tasks** sit inside milestones. A milestone with tasks is done exactly when all its tasks are done: ticking the last task ticks it, and an open task reopens it. Ticking such a milestone by hand ticks its open tasks (with Undo). Unticking it is refused, because its tasks decide.

**Progress** is the share of milestones done. A project with no milestones uses `manualProgress`, set with a slider. `repo.ts` keeps `progress` up to date on every write.

Dates are stored as `YYYY-MM-DD` strings in local time. To change the schema, add `this.version(2).stores({...})` in `src/db/db.ts`; never edit an existing version.

## Deployment

Hosted on **Vercel** as a static site; production deploys from `main`.

- `vercel.json` sets the build command to `npm test && npm run build`, so a failing test blocks the deploy. It also sends security headers (strict CSP with `frame-ancestors 'none'`, `nosniff`, `no-referrer`, a locked-down Permissions-Policy) and caching (hashed `/assets/*` cached for a year; `sw.js`, `index.html` and the manifest always revalidated).
- `.github/workflows/ci.yml` runs `npm ci`, `npm test` and `npm run build` on every push and pull request.
- Every other branch gets a Vercel preview link. **Data is stored per web address**, so preview links have their own empty copy: enter real data only on the production address. If the address ever changes, export a backup and import it at the new one.
- The installed app checks for a new version when opened and every hour. When one is ready it shows **Update ready · Reload** and never reloads on its own.
- Settings → About shows the version, the build commit, whether storage is protected from eviction, and the last backup.

### One-time setup

1. GitHub → repository Settings → Branches: make `main` the default branch.
2. vercel.com → Add New → Project → import this repository. Name it `accumax-tracker`; production branch `main`. Leave the other settings at their defaults, since `vercel.json` provides them.
3. Optional: protect `main` on GitHub and require the **CI** check.

## Backups

Data stays in one browser on one device. Use **Settings → Export backup (.zip)** regularly. The .zip holds `data.json` and a `files/` folder with every attachment, byte for byte. Importing a backup replaces all current data; it accepts the .zip and older .json backups (from before files existed). Import checks every file is present and intact before changing anything. Once you have real (non-sample) projects, the Dashboard shows a reminder after 14 days without a backup; it can be snoozed for a week.

## Editing

- **Projects:** New project / Edit open a side drawer. Codes auto-fill as the next `ACX-YYYY-NNN`. Delete asks for confirmation and lists what goes.
- **Tasks:** click a milestone's task count (or "+ tasks") to open its checklist. Add, tick, rename, reorder and delete tasks (with undo).
- **Milestones:** add, tick, rename (✎), delete with undo (its tasks come back too). Reorder by dragging the grip (mouse, touch or keyboard: Space, ↑ ↓, Space) or with the ↑ ↓ buttons.
- **Tech notes:** project page → Notes tab. Several titled notes per project, written in Markdown (tables, code blocks, `- [ ]` checklists). Write / Split / Preview views; search inside the project's notes, and the Projects search also matches note text. Notes autosave as you type; a draft kept in local storage survives a sudden reload or closed tab. Each note has its own link (`?tab=notes&note=ID`). Markdown is rendered with marked and sanitised with DOMPurify; scripts, event handlers, images, iframes and `javascript:` links are removed, and the CSP blocks inline script as a second layer.
- **Files:** project page → Files tab. Drop or choose drawings, datasheets, photos and PDFs (up to 25 MB each); they are stored on the device and work offline. Images get a thumbnail and open in a viewer; PDFs open in the browser's PDF viewer (or download where there is none, e.g. Chrome on Android). Every other type only downloads: the app never opens a file from its own address, so an attached .html or .svg can't run script with access to your data. Delete with undo. The Projects search also matches file names. A warning appears when the device's storage for the app is over 80% full.
- **Timeline:** every project as a bar from start to due date, shaded by progress, with ◆ milestones (filled = done, red = overdue) and a today line. 3, 6 or 12-month windows, ‹ › to move, Today to return; Open projects or All. Projects with only a start date run to today (fading, "no due date"); only a due date show a ⚑ flag; no dates are listed under the chart. Projects outside the window show a hint at the edge. View only: click or press Enter on a bar to open the project.
- **Work log:** write a note and press Ctrl/⌘ + Enter. Delete with undo.
- **Status:** change it on the project page or the board (drag, "Move to" menu, or keyboard: Space, ← →, Space). Completing a project asks whether to tick its open milestones. Every status change can be undone.

## Roadmap

- **Phase 2:** ~~2a tasks per milestone~~ (0.3.0), ~~2b Markdown tech notes~~ (0.4.0), ~~2c timeline view~~ (0.5.0), ~~2d attachments with .zip backups~~ (0.6.0)
- **Phase 3 (KIV):** cloud sync, reminders, weekly summary
