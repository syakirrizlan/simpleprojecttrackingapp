/**
 * The only module that writes to the database. Every function validates its input,
 * runs in one transaction, stamps updatedAt and keeps Project.progress in sync.
 * Pages read through useLiveQuery, so they refresh on their own after a write.
 */
import { db } from "./db";
import type { LogEntry, Milestone, Project, ProjectDraft, Status } from "../types";
import { clampProgress } from "../lib/format";
import { deriveProgress } from "./progress";
import { normaliseDraft, validateLog, validateMilestone, validateProject, ValidationError } from "../lib/validate";

const now = () => Date.now();

async function requireProject(id: number): Promise<Project> {
  const p = await db.projects.get(id);
  if (!p) throw new Error("This project no longer exists.");
  return p;
}

async function codeTaken(code: string, exceptId?: number) {
  const hit = await db.projects.where("code").equalsIgnoreCase(code).first();
  return !!hit && hit.id !== exceptId;
}

/** Recompute progress from milestones (or manual value) and stamp updatedAt. Call inside a rw transaction. */
async function touch(projectId: number) {
  const p = await requireProject(projectId);
  const ms = await db.milestones.where("projectId").equals(projectId).toArray();
  const progress = deriveProgress(p, ms);
  await db.projects.update(projectId, { progress, updatedAt: now() });
}

// ---------- projects ----------

export async function createProject(draft: ProjectDraft): Promise<number> {
  const d = normaliseDraft(draft);
  return db.transaction("rw", db.projects, async () => {
    const errors = validateProject(d, () => false);
    if (!errors.code && (await codeTaken(d.code))) errors.code = `${d.code} is already used by another project.`;
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const t = now();
    return db.projects.add({ ...d, progress: 0, manualProgress: 0, createdAt: t, updatedAt: t });
  });
}

export async function updateProject(id: number, draft: ProjectDraft): Promise<void> {
  const d = normaliseDraft(draft);
  await db.transaction("rw", db.projects, async () => {
    await requireProject(id);
    const errors = validateProject(d, () => false);
    if (!errors.code && (await codeTaken(d.code, id))) errors.code = `${d.code} is already used by another project.`;
    if (Object.keys(errors).length) throw new ValidationError(errors);
    // An edited project is no longer an untouched sample.
    await db.projects.update(id, { ...d, sample: false, updatedAt: now() });
  });
}

/** Delete a project with its milestones and log entries. */
export async function deleteProject(id: number): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, db.logs, async () => {
    await db.milestones.where("projectId").equals(id).delete();
    await db.logs.where("projectId").equals(id).delete();
    await db.projects.delete(id);
  });
}

/** Change status; optionally tick every open milestone (used when completing). Returns ids that were ticked. */
export async function setStatus(id: number, status: Status, opts: { completeOpenMilestones?: boolean } = {}): Promise<number[]> {
  return db.transaction("rw", db.projects, db.milestones, async () => {
    await requireProject(id);
    let ticked: number[] = [];
    if (opts.completeOpenMilestones) {
      const open = await db.milestones.where("projectId").equals(id).filter((m) => !m.done).toArray();
      ticked = open.map((m) => m.id!);
      await db.milestones.bulkUpdate(ticked.map((key) => ({ key, changes: { done: true } })));
    }
    await db.projects.update(id, { status });
    await touch(id);
    return ticked;
  });
}

/** Undo for setStatus: restore the previous status and untick the given milestones. */
export async function revertStatus(id: number, status: Status, untick: number[]): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, async () => {
    await db.milestones.bulkUpdate(untick.map((key) => ({ key, changes: { done: false } })));
    await db.projects.update(id, { status });
    await touch(id);
  });
}

export async function setManualProgress(id: number, value: number): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, async () => {
    await db.projects.update(id, { manualProgress: clampProgress(value) });
    await touch(id);
  });
}

// ---------- milestones ----------

export async function addMilestone(projectId: number, title: string, dueDate: string): Promise<number> {
  const errors = validateMilestone(title, dueDate);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.transaction("rw", db.projects, db.milestones, async () => {
    await requireProject(projectId);
    const last = await db.milestones.where("projectId").equals(projectId).sortBy("order");
    const order = last.length ? last[last.length - 1].order + 1 : 0;
    const id = await db.milestones.add({ projectId, title: title.trim(), dueDate, done: false, order });
    await touch(projectId);
    return id;
  });
}

export async function updateMilestone(id: number, changes: Partial<Pick<Milestone, "title" | "dueDate" | "done">>): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, async () => {
    const m = await db.milestones.get(id);
    if (!m) throw new Error("This milestone no longer exists.");
    const next = { ...m, ...changes, title: (changes.title ?? m.title).trim() };
    const errors = validateMilestone(next.title, next.dueDate);
    if (Object.keys(errors).length) throw new ValidationError(errors);
    await db.milestones.put(next);
    await touch(m.projectId);
  });
}

/** Delete and return the milestone so the caller can offer undo via restoreMilestone. */
export async function deleteMilestone(id: number): Promise<Milestone | undefined> {
  return db.transaction("rw", db.projects, db.milestones, async () => {
    const m = await db.milestones.get(id);
    if (!m) return undefined;
    await db.milestones.delete(id);
    await touch(m.projectId);
    return m;
  });
}

export async function restoreMilestone(m: Milestone): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, async () => {
    if (!(await db.projects.get(m.projectId))) return;
    await db.milestones.put(m);
    await touch(m.projectId);
  });
}

/** Save a new order. `orderedIds` must list exactly the project's milestone ids. */
export async function reorderMilestones(projectId: number, orderedIds: number[]): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, async () => {
    const current = await db.milestones.where("projectId").equals(projectId).primaryKeys();
    const same = current.length === orderedIds.length && current.every((k) => orderedIds.includes(k as number));
    if (!same) throw new Error("The milestone list changed. Try again.");
    await db.milestones.bulkUpdate(orderedIds.map((key, order) => ({ key, changes: { order } })));
    await touch(projectId);
  });
}

// ---------- work log ----------

export async function addLog(projectId: number, note: string, date: string): Promise<number> {
  const errors = validateLog(note, date);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.transaction("rw", db.projects, db.milestones, db.logs, async () => {
    await requireProject(projectId);
    const id = await db.logs.add({ projectId, note: note.trim(), date, createdAt: now() });
    await touch(projectId);
    return id;
  });
}

export async function deleteLog(id: number): Promise<LogEntry | undefined> {
  return db.transaction("rw", db.projects, db.milestones, db.logs, async () => {
    const l = await db.logs.get(id);
    if (!l) return undefined;
    await db.logs.delete(id);
    await touch(l.projectId);
    return l;
  });
}

export async function restoreLog(l: LogEntry): Promise<void> {
  await db.transaction("rw", db.projects, db.milestones, db.logs, async () => {
    if (!(await db.projects.get(l.projectId))) return;
    await db.logs.put(l);
    await touch(l.projectId);
  });
}

// ---------- reads used by forms ----------

export async function allTechTags(): Promise<string[]> {
  const keys = (await db.projects.orderBy("techTags").uniqueKeys()) as string[];
  return keys.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}
