import { db } from "../db/db";
import { withDerivedProgress } from "../db/progress";
import { PROJECT_TYPES, STATUSES, type Backup, type LogEntry, type Milestone, type Note, type Project, type Task } from "../types";
import { todayIso } from "./format";

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function buildBackup(): Promise<Backup> {
  // One read transaction so the three tables form a consistent snapshot.
  return db.transaction("r", [db.projects, db.milestones, db.tasks, db.notes, db.logs], async () => ({
    app: "accumax-project-tracker" as const,
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    projects: await db.projects.toArray(),
    milestones: await db.milestones.toArray(),
    logs: await db.logs.toArray(),
    tasks: await db.tasks.toArray(),
    notes: await db.notes.toArray(),
  }));
}

export async function exportJson() {
  const backup = await buildBackup();
  download(`accumax-backup-${todayIso()}.json`, JSON.stringify(backup, null, 2), "application/json");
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
  if (raw.version !== 1) throw new Error(`Backup version ${String(raw.version)} is not supported by this app version.`);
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
  return { app: "accumax-project-tracker", version: 1, exportedAt: isStr(raw.exportedAt) ? raw.exportedAt : "", projects, milestones, logs, tasks, notes };
}

/** Replace all data with the backup's contents (atomic: all or nothing). */
export async function importBackup(file: File): Promise<number> {
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error("This file is not valid JSON. Choose a backup exported from this app.");
  }
  const backup = parseBackup(raw);
  const tasks = backup.tasks ?? [];
  // A milestone with tasks is done exactly when all its tasks are (D1), whatever the file says.
  const milestones = backup.milestones.map((m) => {
    const own = tasks.filter((t) => t.milestoneId === m.id);
    return own.length ? { ...m, done: own.every((t) => t.done) } : m;
  });
  await db.transaction("rw", [db.projects, db.milestones, db.tasks, db.notes, db.logs], async () => {
    await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.logs.clear()]);
    await db.projects.bulkAdd(backup.projects.map((p) => withDerivedProgress(p, milestones.filter((m) => m.projectId === p.id))));
    await db.milestones.bulkAdd(milestones);
    await db.tasks.bulkAdd(tasks);
    await db.notes.bulkAdd(backup.notes ?? []);
    await db.logs.bulkAdd(backup.logs);
  });
  return backup.projects.length;
}
