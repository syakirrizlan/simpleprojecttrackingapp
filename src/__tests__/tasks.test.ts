import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/db";
import * as repo from "../db/repo";
import { buildBackup, importBackup } from "../lib/exportData";
import { ValidationError } from "../lib/validate";
import type { ProjectDraft } from "../types";

const draft = (over: Partial<ProjectDraft> = {}): ProjectDraft => ({
  code: "ACX-2026-001", title: "Chiller monitoring", description: "", client: "", type: "IoT", status: "active",
  techTags: [], site: "", links: [], startDate: "", dueDate: "", ...over,
});
const ms = (id: number) => db.milestones.get(id).then((m) => m!);
const proj = (id: number) => db.projects.get(id).then((p) => p!);
const tasksOf = (mid: number) => db.tasks.where("milestoneId").equals(mid).sortBy("order");

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.logs.clear(), db.meta.clear()]);
});

async function setup() {
  const pid = await repo.createProject(draft());
  const a = await repo.addMilestone(pid, "Survey", "");
  const b = await repo.addMilestone(pid, "Install", "");
  const t1 = await repo.addTask(b, "Mount probes");
  const t2 = await repo.addTask(b, "Wire gateway");
  return { pid, a, b, t1, t2 };
}

describe("tasks drive their milestone (D1)", () => {
  it("ticking the last open task ticks the milestone and moves project progress", async () => {
    const { pid, b, t1, t2 } = await setup();
    expect(await repo.updateTask(t1, { done: true })).toEqual({ milestoneDone: false, milestoneChanged: false });
    expect((await proj(pid)).progress).toBe(0);
    expect(await repo.updateTask(t2, { done: true })).toEqual({ milestoneDone: true, milestoneChanged: true });
    expect((await ms(b)).done).toBe(true);
    expect((await proj(pid)).progress).toBe(50);
  });

  it("unticking a task reopens the milestone", async () => {
    const { b, t1, t2 } = await setup();
    await repo.updateTask(t1, { done: true });
    await repo.updateTask(t2, { done: true });
    expect(await repo.updateTask(t2, { done: false })).toEqual({ milestoneDone: false, milestoneChanged: true });
    expect((await ms(b)).done).toBe(false);
  });

  it("adding a task to a done milestone reopens it", async () => {
    const { a } = await setup();
    await repo.updateMilestone(a, { done: true });
    expect((await ms(a)).done).toBe(true);
    await repo.addTask(a, "Late addition");
    expect((await ms(a)).done).toBe(false);
  });

  it("deleting the only open task ticks the milestone; restoring reopens it", async () => {
    const { b, t1, t2 } = await setup();
    await repo.updateTask(t1, { done: true });
    const removed = (await repo.deleteTask(t2))!;
    expect(removed.milestoneChanged).toBe(true);
    expect((await ms(b)).done).toBe(true);
    await repo.restoreTask(removed);
    expect((await ms(b)).done).toBe(false);
    expect((await tasksOf(b)).map((t) => t.title)).toEqual(["Mount probes", "Wire gateway"]);
    expect(Object.keys((await db.tasks.get(t2))!)).not.toContain("milestoneChanged");
  });

  it("ticking a milestone ticks its open tasks, and undo unticks them", async () => {
    const { pid, b, t1, t2 } = await setup();
    await repo.updateTask(t1, { done: true });
    const ticked = await repo.updateMilestone(b, { done: true });
    expect(ticked).toEqual([t2]);
    expect((await tasksOf(b)).every((t) => t.done)).toBe(true);
    expect((await proj(pid)).progress).toBe(50);
    await repo.untickTasks(ticked);
    expect((await ms(b)).done).toBe(false);
    expect((await db.tasks.get(t1))!.done).toBe(true);
    expect((await proj(pid)).progress).toBe(0);
  });

  it("refuses to untick a milestone that has tasks", async () => {
    const { b } = await setup();
    await repo.updateMilestone(b, { done: true });
    await expect(repo.updateMilestone(b, { done: false })).rejects.toBeInstanceOf(ValidationError);
    expect((await ms(b)).done).toBe(true);
  });

  it("milestones without tasks still tick by hand", async () => {
    const { a } = await setup();
    expect(await repo.updateMilestone(a, { done: true })).toEqual([]);
    await repo.updateMilestone(a, { done: false });
    expect((await ms(a)).done).toBe(false);
  });
});

describe("task housekeeping", () => {
  it("validates titles", async () => {
    const { b, t1 } = await setup();
    await expect(repo.addTask(b, "  ")).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.updateTask(t1, { title: "" })).rejects.toBeInstanceOf(ValidationError);
    await repo.updateTask(t1, { title: "  Mount 4 probes " });
    expect((await db.tasks.get(t1))!.title).toBe("Mount 4 probes");
  });

  it("reorders and rejects a stale order", async () => {
    const { b, t1, t2 } = await setup();
    await repo.reorderTasks(b, [t2, t1]);
    expect((await tasksOf(b)).map((t) => t.id)).toEqual([t2, t1]);
    await expect(repo.reorderTasks(b, [t1])).rejects.toThrow(/changed/);
  });

  it("deleting a milestone removes its tasks; undo brings both back", async () => {
    const { pid, b } = await setup();
    const removed = (await repo.deleteMilestone(b))!;
    expect(removed.tasks).toHaveLength(2);
    expect(await db.tasks.count()).toBe(0);
    await repo.restoreMilestone(removed);
    expect(await db.tasks.count()).toBe(2);
    expect((await proj(pid)).progress).toBe(0);
  });

  it("deleting a project removes its tasks", async () => {
    const { pid } = await setup();
    await repo.deleteProject(pid);
    expect(await db.tasks.count()).toBe(0);
  });

  it("completing a project can tick milestones and tasks; undo reverts both exactly", async () => {
    const { pid, a, b, t1, t2 } = await setup();
    await repo.updateTask(t1, { done: true });
    const ticked = await repo.setStatus(pid, "completed", { completeOpenMilestones: true });
    expect(ticked.milestones.sort()).toEqual([a, b].sort());
    expect(ticked.tasks).toEqual([t2]);
    expect((await proj(pid)).progress).toBe(100);
    await repo.revertStatus(pid, "active", ticked);
    expect((await db.tasks.get(t1))!.done).toBe(true);
    expect((await db.tasks.get(t2))!.done).toBe(false);
    expect([(await ms(a)).done, (await ms(b)).done]).toEqual([false, false]);
    expect((await proj(pid)).status).toBe("active");
  });
});

describe("backups with tasks", () => {
  const file = (o: unknown) => new File([JSON.stringify(o)], "b.json", { type: "application/json" });

  it("round-trips tasks", async () => {
    const { b } = await setup();
    const backup = await buildBackup();
    expect(backup.tasks).toHaveLength(2);
    await importBackup(file(backup));
    expect((await tasksOf(b)).map((t) => t.title)).toEqual(["Mount probes", "Wire gateway"]);
  });

  it("imports old backups without tasks", async () => {
    await setup();
    const { tasks: _omit, ...old } = await buildBackup();
    void _omit;
    expect(await importBackup(file(old))).toBe(1);
    expect(await db.tasks.count()).toBe(0);
  });

  it("rejects a task whose milestone is missing or belongs to another project", async () => {
    await setup();
    const backup = await buildBackup();
    const bad = { ...backup, tasks: [{ ...backup.tasks![0], milestoneId: 999 }] };
    await expect(importBackup(file(bad))).rejects.toThrow(/milestone that is not in the backup/);
    expect(await db.tasks.count()).toBe(2);
  });

  it("fixes a milestone whose done flag disagrees with its tasks", async () => {
    const { b } = await setup();
    const backup = await buildBackup();
    backup.milestones = backup.milestones.map((m) => (m.id === b ? { ...m, done: true } : m));
    await importBackup(file(backup));
    expect((await ms(b)).done).toBe(false);
  });
});
