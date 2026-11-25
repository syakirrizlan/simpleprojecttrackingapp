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
  /** 0–100 */
  progress: number;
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
}
