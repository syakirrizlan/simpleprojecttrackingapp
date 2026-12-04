/**
 * The only module that writes to the database. Every function validates its input,
 * runs in one transaction, stamps updatedAt and keeps Project.progress in sync.
 * Pages read through useLiveQuery, so they refresh on their own after a write.
 */
import { db } from "./db";
import type { Attachment, LogEntry, Milestone, Note, Project, ProjectDraft, Status, Task } from "../types";
import { canPreview, clampName, fileKind, formatBytes, makeThumb, MAX_FILE_BYTES, safeMime } from "../lib/files";
import { clampProgress } from "../lib/format";
import { deriveProgress } from "./progress";
import { normaliseDraft, validateLog, validateMilestone, validateNote, validateProject, validateTask, ValidationError } from "../lib/validate";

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

/**
 * D1 (Phase 2a): a milestone with tasks is done exactly when all its tasks are done.
 * Call inside a rw transaction that includes milestones + tasks. Returns the milestone's done state.
 */
async function syncMilestone(milestoneId: number): Promise<boolean | undefined> {
  const m = await db.milestones.get(milestoneId);
  if (!m) return undefined;
  const tasks = await db.tasks.where("milestoneId").equals(milestoneId).toArray();
  if (!tasks.length) return m.done;
  const done = tasks.every((t) => t.done);
  if (done !== m.done) await db.milestones.update(milestoneId, { done });
  return done;
}

/** What a bulk tick changed, so it can be undone exactly. */
export interface Ticked { milestones: number[]; tasks: number[] }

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

/** Delete a project with its milestones, tasks, notes, files and log entries. */
export async function deleteProject(id: number): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks, db.notes, db.attachments, db.logs], async () => {
    await db.attachments.where("projectId").equals(id).delete();
    await db.tasks.where("projectId").equals(id).delete();
    await db.notes.where("projectId").equals(id).delete();
    await db.milestones.where("projectId").equals(id).delete();
    await db.logs.where("projectId").equals(id).delete();
    await db.projects.delete(id);
  });
}

/** Change status; optionally tick every open milestone and its tasks (used when completing). */
export async function setStatus(id: number, status: Status, opts: { completeOpenMilestones?: boolean } = {}): Promise<Ticked> {
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    await requireProject(id);
    const ticked: Ticked = { milestones: [], tasks: [] };
    if (opts.completeOpenMilestones) {
      const open = await db.milestones.where("projectId").equals(id).filter((m) => !m.done).toArray();
      ticked.milestones = open.map((m) => m.id!);
      const openTasks = await db.tasks.where("projectId").equals(id).filter((t) => !t.done).toArray();
      ticked.tasks = openTasks.map((t) => t.id!);
      await db.milestones.bulkUpdate(ticked.milestones.map((key) => ({ key, changes: { done: true } })));
      await db.tasks.bulkUpdate(ticked.tasks.map((key) => ({ key, changes: { done: true } })));
    }
    await db.projects.update(id, { status });
    await touch(id);
    return ticked;
  });
}

/** Undo for setStatus: restore the previous status and untick exactly what was ticked. */
export async function revertStatus(id: number, status: Status, ticked: Ticked): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    await db.milestones.bulkUpdate(ticked.milestones.map((key) => ({ key, changes: { done: false } })));
    await db.tasks.bulkUpdate(ticked.tasks.map((key) => ({ key, changes: { done: false } })));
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

/**
 * Edit a milestone. Ticking one that has tasks ticks its open tasks (returned for undo);
 * unticking one with tasks is refused, because its tasks decide (D1).
 */
export async function updateMilestone(id: number, changes: Partial<Pick<Milestone, "title" | "dueDate" | "done">>): Promise<number[]> {
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const m = await db.milestones.get(id);
    if (!m) throw new Error("This milestone no longer exists.");
    const next = { ...m, ...changes, title: (changes.title ?? m.title).trim() };
    const errors = validateMilestone(next.title, next.dueDate);
    if (Object.keys(errors).length) throw new ValidationError(errors);
    let ticked: number[] = [];
    if (changes.done !== undefined && changes.done !== m.done) {
      const tasks = await db.tasks.where("milestoneId").equals(id).toArray();
      if (tasks.length && !changes.done) throw new ValidationError({ done: "Untick one of its tasks to reopen this milestone." });
      if (tasks.length && changes.done) {
        ticked = tasks.filter((t) => !t.done).map((t) => t.id!);
        await db.tasks.bulkUpdate(ticked.map((key) => ({ key, changes: { done: true } })));
      }
    }
    await db.milestones.put(next);
    await touch(m.projectId);
    return ticked;
  });
}

/** Undo for ticking a milestone with tasks: untick those tasks, which reopens it. */
export async function untickTasks(taskIds: number[]): Promise<void> {
  if (!taskIds.length) return;
  await db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const tasks = (await db.tasks.bulkGet(taskIds)).filter(Boolean) as Task[];
    await db.tasks.bulkUpdate(tasks.map((t) => ({ key: t.id!, changes: { done: false } })));
    for (const mid of new Set(tasks.map((t) => t.milestoneId))) await syncMilestone(mid);
    for (const pid of new Set(tasks.map((t) => t.projectId))) await touch(pid);
  });
}

export interface RemovedMilestone { milestone: Milestone; tasks: Task[] }

/** Delete a milestone and its tasks; returns both so the caller can offer undo via restoreMilestone. */
export async function deleteMilestone(id: number): Promise<RemovedMilestone | undefined> {
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const m = await db.milestones.get(id);
    if (!m) return undefined;
    const tasks = await db.tasks.where("milestoneId").equals(id).toArray();
    await db.tasks.bulkDelete(tasks.map((t) => t.id!));
    await db.milestones.delete(id);
    await touch(m.projectId);
    return { milestone: m, tasks };
  });
}

export async function restoreMilestone({ milestone, tasks }: RemovedMilestone): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    if (!(await db.projects.get(milestone.projectId))) return;
    await db.milestones.put(milestone);
    await db.tasks.bulkPut(tasks);
    await touch(milestone.projectId);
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

// ---------- tasks (Phase 2a) ----------

export interface TaskResult {
  /** The milestone's done state after the change. */
  milestoneDone: boolean;
  /** True when this change ticked or unticked the milestone. */
  milestoneChanged: boolean;
}

async function requireMilestone(id: number): Promise<Milestone> {
  const m = await db.milestones.get(id);
  if (!m) throw new Error("This milestone no longer exists.");
  return m;
}

export async function addTask(milestoneId: number, title: string): Promise<number> {
  const errors = validateTask(title);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const m = await requireMilestone(milestoneId);
    const siblings = await db.tasks.where("milestoneId").equals(milestoneId).sortBy("order");
    const order = siblings.length ? siblings[siblings.length - 1].order + 1 : 0;
    const id = await db.tasks.add({ projectId: m.projectId, milestoneId, title: title.trim(), done: false, order, createdAt: now() });
    // A milestone that was ticked by hand without tasks reopens once it gets an open task.
    await syncMilestone(milestoneId);
    await touch(m.projectId);
    return id;
  });
}

export async function updateTask(id: number, changes: Partial<Pick<Task, "title" | "done">>): Promise<TaskResult> {
  if (changes.title !== undefined) {
    const errors = validateTask(changes.title);
    if (Object.keys(errors).length) throw new ValidationError(errors);
  }
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const t = await db.tasks.get(id);
    if (!t) throw new Error("This task no longer exists.");
    const before = (await requireMilestone(t.milestoneId)).done;
    await db.tasks.update(id, { ...changes, ...(changes.title !== undefined ? { title: changes.title.trim() } : {}) });
    const after = (await syncMilestone(t.milestoneId)) ?? before;
    await touch(t.projectId);
    return { milestoneDone: after, milestoneChanged: after !== before };
  });
}

/** Delete a task; returns it for undo via restoreTask. */
export async function deleteTask(id: number): Promise<(Task & TaskResult) | undefined> {
  return db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    const t = await db.tasks.get(id);
    if (!t) return undefined;
    const before = (await requireMilestone(t.milestoneId)).done;
    await db.tasks.delete(id);
    const after = (await syncMilestone(t.milestoneId)) ?? before;
    await touch(t.projectId);
    return { ...t, milestoneDone: after, milestoneChanged: after !== before };
  });
}

export async function restoreTask(t: Task): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.tasks], async () => {
    if (!(await db.milestones.get(t.milestoneId))) return;
    const { id, projectId, milestoneId, title, done, order, createdAt } = t;
    await db.tasks.put({ id, projectId, milestoneId, title, done, order, createdAt });
    await syncMilestone(milestoneId);
    await touch(projectId);
  });
}

/** Save a new task order. `orderedIds` must list exactly the milestone's task ids. */
export async function reorderTasks(milestoneId: number, orderedIds: number[]): Promise<void> {
  await db.transaction("rw", db.tasks, async () => {
    const current = await db.tasks.where("milestoneId").equals(milestoneId).primaryKeys();
    const same = current.length === orderedIds.length && current.every((k) => orderedIds.includes(k as number));
    if (!same) throw new Error("The task list changed. Try again.");
    await db.tasks.bulkUpdate(orderedIds.map((key, order) => ({ key, changes: { order } })));
  });
}

// ---------- notes (Phase 2b) ----------

export async function createNote(projectId: number, title = "Untitled note", body = ""): Promise<number> {
  const errors = validateNote(title, body);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.transaction("rw", [db.projects, db.milestones, db.notes], async () => {
    await requireProject(projectId);
    const t = now();
    const id = await db.notes.add({ projectId, title: title.trim(), body, createdAt: t, updatedAt: t });
    await touch(projectId);
    return id;
  });
}

/** Save a note's title and/or body (used by autosave). Unchanged values are not rewritten. */
export async function updateNote(id: number, changes: Partial<Pick<Note, "title" | "body">>): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.notes], async () => {
    const n = await db.notes.get(id);
    if (!n) throw new Error("This note no longer exists.");
    const title = changes.title !== undefined ? changes.title.trim() : n.title;
    const body = changes.body ?? n.body;
    const errors = validateNote(title, body);
    if (Object.keys(errors).length) throw new ValidationError(errors);
    if (title === n.title && body === n.body) return;
    await db.notes.update(id, { title, body, updatedAt: now() });
    await touch(n.projectId);
  });
}

export async function deleteNote(id: number): Promise<Note | undefined> {
  return db.transaction("rw", [db.projects, db.milestones, db.notes], async () => {
    const n = await db.notes.get(id);
    if (!n) return undefined;
    await db.notes.delete(id);
    await touch(n.projectId);
    return n;
  });
}

export async function restoreNote(n: Note): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.notes], async () => {
    if (!(await db.projects.get(n.projectId))) return;
    await db.notes.put(n);
    await touch(n.projectId);
  });
}

// ---------- files (Phase 2d) ----------

export interface AddFilesResult {
  added: number;
  rejected: { name: string; reason: string }[];
}

/** Store files on a project. Files over the size limit are skipped and reported. */
export async function addAttachments(projectId: number, files: File[]): Promise<AddFilesResult> {
  const rejected: AddFilesResult["rejected"] = [];
  const ok: File[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) rejected.push({ name: f.name, reason: `over ${formatBytes(MAX_FILE_BYTES)}` });
    else if (f.size === 0) rejected.push({ name: f.name, reason: "empty file" });
    else ok.push(f);
  }
  if (!ok.length) return { added: 0, rejected };
  // Thumbnails are made outside the transaction (IndexedDB transactions can't wait on other async work).
  const rows: Omit<Attachment, "id">[] = [];
  for (const f of ok) {
    const name = clampName(f.name);
    const type = safeMime(name, f.type);
    const isImage = fileKind(name, type) === "image" && canPreview(name, type);
    rows.push({ projectId, name, type, size: f.size, blob: f, thumb: isImage ? await makeThumb(f) : undefined, createdAt: now() });
  }
  try {
    await db.transaction("rw", [db.projects, db.milestones, db.attachments], async () => {
      await requireProject(projectId);
      await db.attachments.bulkAdd(rows);
      await touch(projectId);
    });
  } catch (e) {
    if (e instanceof Error && /quota/i.test(e.name + e.message)) throw new Error("This device is out of storage space for the app. Delete some files or free up space, then try again.");
    throw e;
  }
  return { added: rows.length, rejected };
}

export async function deleteAttachment(id: number): Promise<Attachment | undefined> {
  return db.transaction("rw", [db.projects, db.milestones, db.attachments], async () => {
    const a = await db.attachments.get(id);
    if (!a) return undefined;
    await db.attachments.delete(id);
    await touch(a.projectId);
    return a;
  });
}

export async function restoreAttachment(a: Attachment): Promise<void> {
  await db.transaction("rw", [db.projects, db.milestones, db.attachments], async () => {
    if (!(await db.projects.get(a.projectId))) return;
    await db.attachments.put(a);
    await touch(a.projectId);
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
