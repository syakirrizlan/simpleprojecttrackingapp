import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/db";
import { deriveProgress, withDerivedProgress } from "../db/progress";
import { buildBackup, importBackup } from "../lib/exportData";
import type { Project } from "../types";

const base: Project = {
  id: 1, code: "ACX-2026-001", title: "T", description: "", client: "", type: "IoT", status: "active",
  techTags: [], site: "", links: [], startDate: "", dueDate: "", progress: 62, createdAt: 1, updatedAt: 1,
};

describe("progress rule", () => {
  it("derives from milestones", () => expect(deriveProgress(base, [{ done: true }, { done: false }, { done: false }])).toBe(33));
  it("uses the manual value without milestones", () => expect(deriveProgress({ progress: 10, manualProgress: 70 }, [])).toBe(70));
  it("keeps an old hand-set progress as manualProgress", () => {
    const p = withDerivedProgress(base, [{ done: true }, { done: false }]);
    expect([p.progress, p.manualProgress]).toEqual([50, 62]);
  });
});

describe("import fix-up", () => {
  beforeEach(async () => {
    await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.logs.clear(), db.meta.clear()]);
  });

  it("recomputes progress for projects from an older backup", async () => {
    const backup = {
      app: "accumax-project-tracker", version: 1, exportedAt: "", logs: [],
      projects: [base, { ...base, id: 2, code: "ACX-2026-002", progress: 40 }],
      milestones: [
        { id: 1, projectId: 1, title: "A", dueDate: "", done: true, order: 0 },
        { id: 2, projectId: 1, title: "B", dueDate: "", done: true, order: 1 },
        { id: 3, projectId: 1, title: "C", dueDate: "", done: false, order: 2 },
        { id: 4, projectId: 1, title: "D", dueDate: "", done: false, order: 3 },
      ],
    };
    const file = new File([JSON.stringify(backup)], "b.json", { type: "application/json" });
    expect(await importBackup(file)).toBe(2);
    const [p1, p2] = await db.projects.bulkGet([1, 2]);
    expect([p1!.progress, p1!.manualProgress]).toEqual([50, 62]);
    expect([p2!.progress, p2!.manualProgress]).toEqual([40, 40]);
    // Round trip keeps the fields.
    expect((await buildBackup()).projects[0].manualProgress).toBe(62);
  });
});
