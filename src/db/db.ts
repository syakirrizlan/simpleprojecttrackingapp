import Dexie, { type Table } from "dexie";
import type { LogEntry, Milestone, Project } from "../types";

interface MetaRow {
  key: string;
  value: unknown;
}

class TrackerDB extends Dexie {
  projects!: Table<Project, number>;
  milestones!: Table<Milestone, number>;
  logs!: Table<LogEntry, number>;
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

/** Delete a project with its milestones and log entries. */
export async function deleteProject(id: number) {
  await db.transaction("rw", db.projects, db.milestones, db.logs, async () => {
    await db.milestones.where("projectId").equals(id).delete();
    await db.logs.where("projectId").equals(id).delete();
    await db.projects.delete(id);
  });
}
