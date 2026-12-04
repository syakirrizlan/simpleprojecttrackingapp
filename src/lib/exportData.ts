import { db } from "../db/db";
import { withDerivedProgress } from "../db/progress";
import { PROJECT_TYPES, STATUSES, type Attachment, type AttachmentMeta, type Backup, type LogEntry, type Milestone, type Note, type Project, type Task } from "../types";
import { todayIso } from "./format";
import { canPreview, clampName, fileKind, makeThumb, MAX_FILE_BYTES, safeMime, zipSafeName } from "./files";

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const download = (filename: string, content: string, type: string) => downloadBlob(filename, new Blob([content], { type }));

/** Consistent snapshot of everything; attachment bytes are returned beside the JSON, keyed by their path in the .zip. */
async function snapshot(): Promise<{ backup: Backup; blobs: Map<string, Blob> }> {
  const blobs = new Map<string, Blob>();
  const backup = await db.transaction("r", [db.projects, db.milestones, db.tasks, db.notes, db.attachments, db.logs], async () => {
    const attachments: AttachmentMeta[] = (await db.attachments.toArray()).map(({ blob, thumb: _thumb, ...meta }) => {
      void _thumb; // previews are re-made on import
      const path = `files/${meta.id}-${zipSafeName(meta.name)}`;
      blobs.set(path, blob);
      return { ...meta, path };
    });
    return {
      app: "accumax-project-tracker" as const,
      version: 2 as const,
      exportedAt: new Date().toISOString(),
      projects: await db.projects.toArray(),
      milestones: await db.milestones.toArray(),
      logs: await db.logs.toArray(),
      tasks: await db.tasks.toArray(),
      notes: await db.notes.toArray(),
      attachments,
    };
  });
  return { backup, blobs };
}

/** The backup's data.json content (no file bytes). */
export async function buildBackup(): Promise<Backup> {
  return (await snapshot()).backup;
}

/** Full backup as a .zip: data.json plus files/. fflate is loaded only when needed. */
export async function buildBackupZip(): Promise<{ bytes: Uint8Array; backup: Backup }> {
  const { backup, blobs } = await snapshot();
  const { zipSync, strToU8 } = await import("fflate");
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {
    "data.json": [strToU8(JSON.stringify(backup, null, 2)), { level: 6 }],
  };
  // Photos, PDFs and office files are already compressed: store them as they are.
  for (const [path, blob] of blobs) entries[path] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  return { bytes: zipSync(entries), backup };
}

export async function exportBackup() {
  const { bytes, backup } = await buildBackupZip();
  downloadBlob(`accumax-backup-${todayIso()}.zip`, new Blob([bytes as BlobPart], { type: "application/zip" }));
  await db.meta.put({ key: "lastBackupAt", value: backup.exportedAt });
}

/** Quote a CSV cell; also neutralises spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportCsv() {
  const projects = await db.projects.toArray();
  const header = ["Code", "Title", "Client", "Type", "Status", "Tech", "Site", "Start", "Due", "Progress"];
  const rows = projects.map((p) =>
    [p.code, p.title, p.client, p.type, p.status, p.techTags.join("; "), p.site, p.startDate, p.dueDate, p.progress].map(csvCell).join(","),
  );
  // BOM so Excel opens UTF-8 correctly.
  download(`accumax-projects-${todayIso()}.csv`, "﻿" + [header.join(","), ...rows].join("\r\n"), "text/csv");
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isDate = (v: unknown) => v === "" || (isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v));
const isStrArr = (v: unknown) => Array.isArray(v) && v.every(isStr);

function checkProject(p: unknown, i: number): Project {
  const bad = (field: string) => new Error(`Project #${i + 1} in the backup has a missing or invalid "${field}".`);
  if (!isObj(p)) throw new Error(`Project #${i + 1} in the backup is not a valid record.`);
  if (!isNum(p.id)) throw bad("id");
  for (const f of ["code", "title", "description", "client", "site"] as const) if (!isStr(p[f])) throw bad(f);
  if (!PROJECT_TYPES.includes(p.type as never)) throw bad("type");
  if (!STATUSES.includes(p.status as never)) throw bad("status");
  if (!isStrArr(p.techTags)) throw bad("techTags");
  if (!Array.isArray(p.links) || !p.links.every((l) => isObj(l) && isStr(l.label) && isStr(l.url))) throw bad("links");
  if (!isDate(p.startDate)) throw bad("startDate");
  if (!isDate(p.dueDate)) throw bad("dueDate");
  if (!isNum(p.progress)) throw bad("progress");
  if (p.manualProgress !== undefined && !isNum(p.manualProgress)) throw bad("manualProgress");
  if (!isNum(p.createdAt) || !isNum(p.updatedAt)) throw bad("createdAt/updatedAt");
  return p as unknown as Project;
}

/** Validate a parsed backup file; throws a readable error when it isn't one. */
export function parseBackup(raw: unknown): Backup {
  if (!isObj(raw) || raw.app !== "accumax-project-tracker") throw new Error("This file is not an Accumax Project Tracker backup.");
  if (raw.version !== 1 && raw.version !== 2) throw new Error(`Backup version ${String(raw.version)} is not supported by this app version. Update the app and try again.`);
  if (!Array.isArray(raw.projects) || !Array.isArray(raw.milestones) || !Array.isArray(raw.logs)) {
    throw new Error("The backup is missing projects, milestones or logs.");
  }
  const projects = raw.projects.map(checkProject);
  const ids = new Set(projects.map((p) => p.id!));
  const codes = new Set(projects.map((p) => p.code));
  if (ids.size !== projects.length) throw new Error("The backup contains two projects with the same id.");
  if (codes.size !== projects.length) throw new Error("The backup contains two projects with the same code.");

  const child = (kind: string, r: unknown, i: number) => {
    if (!isObj(r) || !isNum(r.id) || !isNum(r.projectId)) throw new Error(`${kind} #${i + 1} in the backup is not a valid record.`);
    if (!ids.has(r.projectId)) throw new Error(`${kind} #${i + 1} belongs to a project that is not in the backup.`);
    return r;
  };
  const milestones = raw.milestones.map((r, i) => {
    const m = child("Milestone", r, i);
    if (!isStr(m.title) || !isDate(m.dueDate) || typeof m.done !== "boolean" || !isNum(m.order)) throw new Error(`Milestone #${i + 1} in the backup has missing or invalid fields.`);
    return m as unknown as Milestone;
  });
  const logs = raw.logs.map((r, i) => {
    const l = child("Log entry", r, i);
    if (!isDate(l.date) || l.date === "" || !isStr(l.note) || !isNum(l.createdAt)) throw new Error(`Log entry #${i + 1} in the backup has missing or invalid fields.`);
    return l as unknown as LogEntry;
  });
  if (new Set(milestones.map((m) => m.id)).size !== milestones.length) throw new Error("The backup contains duplicate milestone ids.");
  // Tasks arrived in 0.3.0; older backups simply have none.
  if (raw.tasks !== undefined && !Array.isArray(raw.tasks)) throw new Error("The backup's task list is not valid.");
  const msProject = new Map(milestones.map((m) => [m.id!, m.projectId]));
  const tasks = ((raw.tasks as unknown[] | undefined) ?? []).map((r, i) => {
    if (!isObj(r) || !isNum(r.id) || !isNum(r.milestoneId) || !isNum(r.projectId)) throw new Error(`Task #${i + 1} in the backup is not a valid record.`);
    if (msProject.get(r.milestoneId) !== r.projectId) throw new Error(`Task #${i + 1} belongs to a milestone that is not in the backup.`);
    if (!isStr(r.title) || typeof r.done !== "boolean" || !isNum(r.order) || !isNum(r.createdAt)) throw new Error(`Task #${i + 1} in the backup has missing or invalid fields.`);
    return r as unknown as Task;
  });
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw new Error("The backup contains duplicate task ids.");
  // Notes arrived in 0.4.0; older backups simply have none.
  if (raw.notes !== undefined && !Array.isArray(raw.notes)) throw new Error("The backup's note list is not valid.");
  const notes = ((raw.notes as unknown[] | undefined) ?? []).map((r, i) => {
    const n = child("Note", r, i);
    if (!isStr(n.title) || !isStr(n.body) || !isNum(n.createdAt) || !isNum(n.updatedAt)) throw new Error(`Note #${i + 1} in the backup has missing or invalid fields.`);
    return n as unknown as Note;
  });
  if (new Set(notes.map((n) => n.id)).size !== notes.length) throw new Error("The backup contains duplicate note ids.");
  if (new Set(logs.map((l) => l.id)).size !== logs.length) throw new Error("The backup contains duplicate log entry ids.");
  // Files arrived in 0.6.0 (backup version 2).
  if (raw.attachments !== undefined && !Array.isArray(raw.attachments)) throw new Error("The backup's file list is not valid.");
  if (Array.isArray(raw.attachments) && raw.attachments.length > ZIP_LIMITS.entries) throw new Error("The backup lists too many files.");
  const attachments = ((raw.attachments as unknown[] | undefined) ?? []).map((r, i) => {
    const a = child("File", r, i);
    if (!isStr(a.name) || !a.name || a.name.length > 255 || !isStr(a.type) || !isNum(a.size) || a.size < 0 || a.size > MAX_FILE_BYTES || !isNum(a.createdAt)) {
      throw new Error(`File #${i + 1} in the backup has missing or invalid fields.`);
    }
    if (!isStr(a.path) || !/^files\/[^/]+$/.test(a.path)) throw new Error(`File #${i + 1} in the backup has an invalid path.`);
    return a as unknown as AttachmentMeta;
  });
  if (new Set(attachments.map((a) => a.id)).size !== attachments.length) throw new Error("The backup contains duplicate file ids.");
  if (new Set(attachments.map((a) => a.path)).size !== attachments.length) throw new Error("The backup lists the same file twice.");
  return { app: "accumax-project-tracker", version: raw.version, exportedAt: isStr(raw.exportedAt) ? raw.exportedAt : "", projects, milestones, logs, tasks, notes, attachments };
}

const DATA_JSON_MAX = 50 * 1024 * 1024;
/** Limits for an imported .zip, checked from its table of contents before anything is unpacked. */
export const ZIP_LIMITS = { entries: 20_000, totalBytes: 4 * 1024 ** 3 };

type ZipSource = { buf: Uint8Array; dir: Map<string, number> };

async function readBackupFile(file: File): Promise<{ raw: unknown; zip: ZipSource | null }> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (!isZip) {
    try {
      return { raw: JSON.parse(await file.text()), zip: null };
    } catch {
      throw new Error("This file is not a backup from this app. Choose the .zip (or older .json) you exported.");
    }
  }
  const { unzipSync, strFromU8 } = await import("fflate");
  const buf = new Uint8Array(await file.arrayBuffer());
  // Pass 1: read the table of contents only. Nothing is inflated.
  const dir = new Map<string, number>();
  let tooMany = false;
  try {
    unzipSync(buf, {
      filter: (f) => {
        if (dir.size >= ZIP_LIMITS.entries) tooMany = true;
        else dir.set(f.name, f.originalSize);
        return false;
      },
    });
  } catch {
    throw new Error("This .zip file is damaged or isn't a backup from this app.");
  }
  if (tooMany) throw new Error("This .zip has too many entries to be a backup from this app.");
  const jsonSize = dir.get("data.json");
  if (jsonSize === undefined) throw new Error("This .zip has no data.json, so it isn't a backup from this app.");
  if (jsonSize > DATA_JSON_MAX) throw new Error("The backup's data.json is too large.");
  // Pass 2: inflate data.json alone.
  let json: Uint8Array | undefined;
  try {
    json = unzipSync(buf, { filter: (f) => f.name === "data.json" })["data.json"];
  } catch {
    throw new Error("This .zip file is damaged or isn't a backup from this app.");
  }
  try {
    return { raw: JSON.parse(strFromU8(json)), zip: { buf, dir } };
  } catch {
    throw new Error("The backup's data.json is damaged.");
  }
}

/** Pass 3: inflate exactly the files data.json lists, after checking sizes and totals from the table of contents. */
async function readListedFiles(zip: ZipSource, metas: AttachmentMeta[]): Promise<Record<string, Uint8Array>> {
  let total = 0;
  for (const m of metas) {
    const size = zip.dir.get(m.path);
    if (size === undefined) throw new Error(`The backup is missing the file "${m.name}".`);
    if (size !== m.size) throw new Error(`The file "${m.name}" in the backup is damaged.`);
    total += size;
  }
  if (total > ZIP_LIMITS.totalBytes) throw new Error("The files in this backup are too large to import on this device.");
  if (!metas.length) return {};
  const wanted = new Set(metas.map((m) => m.path));
  const { unzipSync } = await import("fflate");
  try {
    return unzipSync(zip.buf, { filter: (f) => wanted.has(f.name) && f.originalSize <= MAX_FILE_BYTES });
  } catch {
    throw new Error("This .zip file is damaged or isn't a backup from this app.");
  }
}

/** Replace all data with the backup's contents (atomic: all or nothing). Accepts a .zip (v2) or .json (v1/v2 without files). */
export async function importBackupDetailed(file: File): Promise<{ projects: number; files: number }> {
  const { raw, zip } = await readBackupFile(file);
  const backup = parseBackup(raw);
  const metas = backup.attachments ?? [];
  if (metas.length && !zip) throw new Error("This backup lists attached files but contains none. Import the .zip backup instead.");
  const files = zip ? await readListedFiles(zip, metas) : {};

  // Check and rebuild every file before touching the database.
  const attachments: Attachment[] = [];
  for (const m of metas) {
    const bytes = files[m.path];
    if (!bytes) throw new Error(`The backup is missing the file "${m.name}".`);
    if (bytes.length !== m.size) throw new Error(`The file "${m.name}" in the backup is damaged.`);
    const name = clampName(m.name);
    const type = safeMime(name, m.type); // never trust a stored type for rendering
    const blob = new Blob([bytes as BlobPart], { type });
    const thumb = fileKind(name, type) === "image" && canPreview(name, type) ? await makeThumb(blob) : undefined;
    attachments.push({ id: m.id, projectId: m.projectId, name, type, size: m.size, createdAt: m.createdAt, blob, thumb });
  }

  const tasks = backup.tasks ?? [];
  // A milestone with tasks is done exactly when all its tasks are (D1), whatever the file says.
  const milestones = backup.milestones.map((m) => {
    const own = tasks.filter((t) => t.milestoneId === m.id);
    return own.length ? { ...m, done: own.every((t) => t.done) } : m;
  });
  await db.transaction("rw", [db.projects, db.milestones, db.tasks, db.notes, db.attachments, db.logs], async () => {
    await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.attachments.clear(), db.logs.clear()]);
    await db.projects.bulkAdd(backup.projects.map((p) => withDerivedProgress(p, milestones.filter((m) => m.projectId === p.id))));
    await db.milestones.bulkAdd(milestones);
    await db.tasks.bulkAdd(tasks);
    await db.notes.bulkAdd(backup.notes ?? []);
    await db.attachments.bulkAdd(attachments);
    await db.logs.bulkAdd(backup.logs);
  });
  return { projects: backup.projects.length, files: attachments.length };
}

/** Same as importBackupDetailed, returning the number of projects. */
export async function importBackup(file: File): Promise<number> {
  return (await importBackupDetailed(file)).projects;
}
