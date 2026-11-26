import type { Milestone, Project } from "../types";
import { clampProgress } from "../lib/format";

/** Progress rule (D1): share of milestones done, or the manual value when there are none. */
export function deriveProgress(p: Pick<Project, "progress" | "manualProgress">, milestones: Pick<Milestone, "done">[]): number {
  if (milestones.length) return Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100);
  return clampProgress(p.manualProgress ?? p.progress);
}

/** Bring a project from an older version or backup in line with the progress rule. */
export function withDerivedProgress<T extends Project>(p: T, milestones: Pick<Milestone, "done">[]): T {
  const manualProgress = clampProgress(p.manualProgress ?? p.progress);
  return { ...p, manualProgress, progress: deriveProgress({ ...p, manualProgress }, milestones) };
}
