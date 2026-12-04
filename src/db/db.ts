import Dexie, { type Table } from "dexie";
import type { Attachment, LogEntry, Milestone, Note, Project, Task } from "../types";
import { withDerivedProgress } from "./progress";

interface MetaRow {
  key: string;
  value: unknown;
}

class TrackerDB extends Dexie {
  projects!: Table<Project, number>;
  milestones!: Table<Milestone, number>;
  logs!: Table<LogEntry, number>;
  tasks!: Table<Task, number>;
  notes!: Table<Note, number>;
  attachments!: Table<Attachment, number>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("accumax-project-tracker");
    // Indexed fields only; other fields are stored but not indexed.
    // To change the schema, add this.version(2).stores({...}) below; never edit version 1.
    this.version(1).stores({
      projects: "++id, &code, status, type, dueDate, *techTags, updatedAt",
      milestones: "++id, projectId, dueDate, done",
      logs: "++id, projectId, date",
      meta: "key",
    });
    // v2: progress follows milestones; keep the old hand-set value as manualProgress.
    this.version(2).stores({}).upgrade(async (tx) => {
      const milestones = await tx.table<Milestone, number>("milestones").toArray();
      await tx.table<Project, number>("projects").toCollection().modify((p) => {
        Object.assign(p, withDerivedProgress(p, milestones.filter((m) => m.projectId === p.id)));
      });
    });
    // v3 (Phase 2a): tasks inside milestones.
    this.version(3).stores({ tasks: "++id, milestoneId, projectId" });
    // v4 (Phase 2b): Markdown tech notes.
    this.version(4).stores({ notes: "++id, projectId, updatedAt" });
    // v5 (Phase 2d): file attachments (blobs stored on the device).
    this.version(5).stores({ attachments: "++id, projectId, createdAt" });
  }
}

export const db = new TrackerDB();

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
