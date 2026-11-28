/** Workflow stages, in board order. */
export const STATUSES = ["lead", "proposal", "active", "onHold", "completed"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  lead: "Lead",
  proposal: "Proposal",
  active: "Active",
  onHold: "On hold",
  completed: "Completed",
};

export const PROJECT_TYPES = ["IoT", "SCADA", "Network", "Software", "Data", "Other"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

/** ISO calendar date, e.g. "2026-11-25". Empty string when not set. */
export type IsoDate = string;

export const PROJECT_TYPE_DEFAULT: ProjectType = "IoT";

export interface ProjectLink {
  label: string;
  url: string;
}

export interface Project {
  id?: number;
  /** Human-readable reference, e.g. "ACX-2026-001". */
  code: string;
  title: string;
  description: string;
  /** Free-text client label; no separate client record by design. */
  client: string;
  type: ProjectType;
  status: Status;
  techTags: string[];
  site: string;
  links: ProjectLink[];
  startDate: IsoDate;
  dueDate: IsoDate;
  /**
   * 0–100. Derived from milestones (done / total) when the project has any;
   * otherwise equal to manualProgress. Kept up to date by db/repo.ts.
   */
  progress: number;
  /** Progress set by hand, used only while the project has no milestones. */
  manualProgress?: number;
  /** True for rows created by the sample seed, so they can be cleared in one go. */
  sample?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Milestone {
  id?: number;
  projectId: number;
  title: string;
  dueDate: IsoDate;
  done: boolean;
  order: number;
}

/** A checklist item inside a milestone (Phase 2a). */
export interface Task {
  id?: number;
  projectId: number;
  milestoneId: number;
  title: string;
  done: boolean;
  order: number;
  createdAt: number;
}

/** A Markdown tech note on a project (Phase 2b). */
export interface Note {
  id?: number;
  projectId: number;
  title: string;
  /** Markdown source. */
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface LogEntry {
  id?: number;
  projectId: number;
  date: IsoDate;
  /** Markdown text (rendered as plain text in the skeleton). */
  note: string;
  createdAt: number;
}

/** Shape of a JSON backup file. */
export interface Backup {
  app: "accumax-project-tracker";
  version: 1;
  exportedAt: string;
  projects: Project[];
  milestones: Milestone[];
  logs: LogEntry[];
  /** Added in 0.3.0; older backups have none. */
  tasks?: Task[];
  /** Added in 0.4.0; older backups have none. */
  notes?: Note[];
}

/** Editable fields of a project, as filled in by the form. */
export type ProjectDraft = Pick<
  Project,
  "code" | "title" | "description" | "client" | "type" | "status" | "techTags" | "site" | "links" | "startDate" | "dueDate"
>;
