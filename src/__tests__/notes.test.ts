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
const file = (o: unknown) => new File([JSON.stringify(o)], "b.json", { type: "application/json" });

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.logs.clear(), db.meta.clear()]);
});

describe("notes", () => {
  it("creates, edits and stamps updatedAt only when something changed", async () => {
    const pid = await repo.createProject(draft());
    const id = await repo.createNote(pid, "IP plan", "# IPs");
    const before = (await db.notes.get(id))!;
    await repo.updateNote(id, { body: "# IPs" });
    expect((await db.notes.get(id))!.updatedAt).toBe(before.updatedAt);
    await new Promise((r) => setTimeout(r, 2));
    await repo.updateNote(id, { title: "  IP plan v2 ", body: "| a | b |" });
    const after = (await db.notes.get(id))!;
    expect([after.title, after.body]).toEqual(["IP plan v2", "| a | b |"]);
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
  });

  it("validates the title and size", async () => {
    const pid = await repo.createProject(draft());
    await expect(repo.createNote(pid, "  ")).rejects.toBeInstanceOf(ValidationError);
    const id = await repo.createNote(pid);
    await expect(repo.updateNote(id, { body: "x".repeat(200_001) })).rejects.toBeInstanceOf(ValidationError);
    expect((await db.notes.get(id))!.title).toBe("Untitled note");
  });

  it("deletes with undo, and undo is a no-op once the project is gone", async () => {
    const pid = await repo.createProject(draft());
    const id = await repo.createNote(pid, "Wiring", "L1 → K3");
    const removed = (await repo.deleteNote(id))!;
    expect(await db.notes.count()).toBe(0);
    await repo.restoreNote(removed);
    expect((await db.notes.get(id))!.body).toBe("L1 → K3");
    await repo.deleteNote(id);
    await repo.deleteProject(pid);
    await repo.restoreNote(removed);
    expect(await db.notes.count()).toBe(0);
  });

  it("deleting a project removes its notes", async () => {
    const pid = await repo.createProject(draft());
    await repo.createNote(pid, "A");
    await repo.deleteProject(pid);
    expect(await db.notes.count()).toBe(0);
  });

  it("round-trips notes through a backup; old backups without notes still import", async () => {
    const pid = await repo.createProject(draft());
    await repo.createNote(pid, "Tag list", "`PKG_L2_SPEED`");
    const backup = await buildBackup();
    expect(backup.notes).toHaveLength(1);
    await importBackup(file(backup));
    expect((await db.notes.toArray())[0].title).toBe("Tag list");
    const { notes: _drop, ...old } = backup;
    void _drop;
    await importBackup(file(old));
    expect(await db.notes.count()).toBe(0);
  });

  it("rejects a note that belongs to a project missing from the backup", async () => {
    const pid = await repo.createProject(draft());
    await repo.createNote(pid, "A");
    const backup = await buildBackup();
    const bad = { ...backup, notes: [{ ...backup.notes![0], projectId: 999 }] };
    await expect(importBackup(file(bad))).rejects.toThrow(/project that is not in the backup/);
    expect(await db.notes.count()).toBe(1);
  });
});
