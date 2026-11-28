import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/db";
import * as repo from "../db/repo";
import { ValidationError } from "../lib/validate";
import type { ProjectDraft } from "../types";

const draft = (over: Partial<ProjectDraft> = {}): ProjectDraft => ({
  code: "ACX-2026-001", title: "Chiller monitoring", description: "", client: "", type: "IoT", status: "lead",
  techTags: ["BACnet"], site: "", links: [], startDate: "", dueDate: "", ...over,
});

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.logs.clear(), db.meta.clear()]);
});

const ms = (projectId: number) => db.milestones.where("projectId").equals(projectId).sortBy("order");

describe("projects", () => {
  it("creates with normalised fields and zero progress", async () => {
    const id = await repo.createProject(draft({ title: "  Chiller  ", techTags: ["MQTT", "mqtt"] }));
    const p = (await db.projects.get(id))!;
    expect(p.title).toBe("Chiller");
    expect(p.techTags).toEqual(["MQTT"]);
    expect(p.progress).toBe(0);
    expect(p.createdAt).toBeGreaterThan(0);
  });

  it("rejects a duplicate code on create and on update, case-insensitively", async () => {
    const a = await repo.createProject(draft());
    await expect(repo.createProject(draft({ code: "acx-2026-001" }))).rejects.toBeInstanceOf(ValidationError);
    const b = await repo.createProject(draft({ code: "ACX-2026-002" }));
    await expect(repo.updateProject(b, draft({ code: "ACX-2026-001" }))).rejects.toThrow(/already used/);
    await expect(repo.updateProject(a, draft({ title: "Renamed" }))).resolves.toBeUndefined();
  });

  it("returns field errors without writing", async () => {
    const err = await repo.createProject(draft({ title: "" })).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.errors.title).toBeDefined();
    expect(await db.projects.count()).toBe(0);
  });

  it("clears the sample flag when a sample is edited", async () => {
    const id = await db.projects.add({ ...draft(), progress: 0, sample: true, createdAt: 1, updatedAt: 1 });
    await repo.updateProject(id, draft({ title: "Mine now" }));
    expect((await db.projects.get(id))!.sample).toBe(false);
  });

  it("deletes a project with its milestones and logs", async () => {
    const id = await repo.createProject(draft());
    await repo.addMilestone(id, "Survey", "");
    await repo.addLog(id, "Note", "2026-11-25");
    await repo.deleteProject(id);
    expect(await db.projects.count()).toBe(0);
    expect(await db.milestones.count()).toBe(0);
    expect(await db.logs.count()).toBe(0);
  });
});

describe("progress (D1)", () => {
  it("follows milestones and falls back to manual when none remain", async () => {
    const id = await repo.createProject(draft());
    await repo.setManualProgress(id, 40);
    expect((await db.projects.get(id))!.progress).toBe(40);

    const a = await repo.addMilestone(id, "A", "");
    await repo.addMilestone(id, "B", "");
    expect((await db.projects.get(id))!.progress).toBe(0);
    await repo.updateMilestone(a, { done: true });
    expect((await db.projects.get(id))!.progress).toBe(50);

    for (const m of await ms(id)) await repo.deleteMilestone(m.id!);
    expect((await db.projects.get(id))!.progress).toBe(40);
  });

  it("clamps manual progress", async () => {
    const id = await repo.createProject(draft());
    await repo.setManualProgress(id, 250);
    expect((await db.projects.get(id))!.progress).toBe(100);
  });
});

describe("milestones", () => {
  it("appends in order and reorders", async () => {
    const id = await repo.createProject(draft());
    const a = await repo.addMilestone(id, "A", "");
    const b = await repo.addMilestone(id, "B", "");
    const c = await repo.addMilestone(id, "C", "");
    expect((await ms(id)).map((m) => m.title)).toEqual(["A", "B", "C"]);
    await repo.reorderMilestones(id, [c, a, b]);
    expect((await ms(id)).map((m) => m.title)).toEqual(["C", "A", "B"]);
    await expect(repo.reorderMilestones(id, [a, b])).rejects.toThrow(/changed/);
  });

  it("delete + restore keeps position and progress", async () => {
    const id = await repo.createProject(draft());
    const a = await repo.addMilestone(id, "A", "");
    await repo.addMilestone(id, "B", "");
    await repo.updateMilestone(a, { done: true });
    const removed = (await repo.deleteMilestone(a))!;
    expect((await db.projects.get(id))!.progress).toBe(0);
    await repo.restoreMilestone(removed);
    expect((await ms(id)).map((m) => m.title)).toEqual(["A", "B"]);
    expect((await db.projects.get(id))!.progress).toBe(50);
  });

  it("restore is a no-op when the project was deleted meanwhile", async () => {
    const id = await repo.createProject(draft());
    const removed = (await repo.deleteMilestone(await repo.addMilestone(id, "A", "")))!;
    await repo.deleteProject(id);
    await repo.restoreMilestone(removed);
    expect(await db.milestones.count()).toBe(0);
  });

  it("rejects an empty title on add and edit", async () => {
    const id = await repo.createProject(draft());
    await expect(repo.addMilestone(id, " ", "")).rejects.toBeInstanceOf(ValidationError);
    const a = await repo.addMilestone(id, "A", "");
    await expect(repo.updateMilestone(a, { title: "" })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("status (D4)", () => {
  it("completing can tick open milestones, and undo reverts both", async () => {
    const id = await repo.createProject(draft({ status: "active" }));
    const a = await repo.addMilestone(id, "A", "");
    await repo.addMilestone(id, "B", "");
    await repo.updateMilestone(a, { done: true });

    const ticked = await repo.setStatus(id, "completed", { completeOpenMilestones: true });
    expect(ticked.milestones).toHaveLength(1);
    let p = (await db.projects.get(id))!;
    expect([p.status, p.progress]).toEqual(["completed", 100]);

    await repo.revertStatus(id, "active", ticked);
    p = (await db.projects.get(id))!;
    expect([p.status, p.progress]).toEqual(["active", 50]);
  });

  it("completing without ticking leaves milestones open", async () => {
    const id = await repo.createProject(draft());
    await repo.addMilestone(id, "A", "");
    await repo.setStatus(id, "completed");
    expect((await db.projects.get(id))!.progress).toBe(0);
  });
});

describe("work log", () => {
  it("adds, deletes and restores", async () => {
    const id = await repo.createProject(draft());
    const l = await repo.addLog(id, "  Gateway rebooted  ", "2026-11-25");
    expect((await db.logs.get(l))!.note).toBe("Gateway rebooted");
    const removed = (await repo.deleteLog(l))!;
    expect(await db.logs.count()).toBe(0);
    await repo.restoreLog(removed);
    expect(await db.logs.count()).toBe(1);
  });

  it("rejects an empty note", async () => {
    const id = await repo.createProject(draft());
    await expect(repo.addLog(id, "  ", "2026-11-25")).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("allTechTags", () => {
  it("returns unique tags across projects", async () => {
    await repo.createProject(draft({ techTags: ["MQTT", "OPC UA"] }));
    await repo.createProject(draft({ code: "ACX-2026-002", techTags: ["MQTT", "Kafka"] }));
    expect(await repo.allTechTags()).toEqual(["Kafka", "MQTT", "OPC UA"]);
  });
});
