import { beforeEach, describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { db } from "../db/db";
import * as repo from "../db/repo";
import { buildBackup, buildBackupZip, importBackup, importBackupDetailed, ZIP_LIMITS } from "../lib/exportData";
import { canPreview, clampName, fileKind, MAX_FILE_BYTES, safeMime, zipSafeName } from "../lib/files";
import type { ProjectDraft } from "../types";

const draft = (over: Partial<ProjectDraft> = {}): ProjectDraft => ({
  code: "ACX-2026-001", title: "Chiller monitoring", description: "", client: "", type: "IoT", status: "active",
  techTags: [], site: "", links: [], startDate: "", dueDate: "", ...over,
});
const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);
const mkFile = (name: string, n: number, type = "application/octet-stream", seed = 1) => new File([bytes(n, seed)], name, { type });
const asFile = (u8: Uint8Array, name = "backup.zip") => new File([u8 as BlobPart], name, { type: "application/zip" });
const json = (o: unknown) => new File([JSON.stringify(o)], "b.json", { type: "application/json" });
const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.milestones.clear(), db.tasks.clear(), db.notes.clear(), db.attachments.clear(), db.logs.clear(), db.meta.clear()]);
});

describe("file rules", () => {
  it("classifies and decides what may be shown in place", () => {
    expect(fileKind("P&ID rev3.PDF", "")).toBe("pdf");
    expect(fileKind("panel.dwg", "")).toBe("cad");
    expect(fileKind("photo", "image/jpeg")).toBe("image");
    expect(canPreview("photo.jpg", "image/jpeg")).toBe(true);
    expect(canPreview("datasheet.pdf", "application/pdf")).toBe(true);
    expect(canPreview("diagram.svg", "image/svg+xml")).toBe(true); // shown only inside <img>, which never runs scripts
    expect(canPreview("page.html", "text/html")).toBe(false);
    expect(canPreview("IMG_0001.HEIC", "image/heic")).toBe(false);
    expect(canPreview("tags.xlsx", "")).toBe(false);
  });
  it("makes zip-safe names", () => {
    const traversal = zipSafeName("../../etc/passwd");
    expect(traversal).not.toMatch(/[\\/]/);
    expect(traversal.startsWith(".")).toBe(false);
    expect(zipSafeName('a:b*c?"d<e>f|g.txt')).toBe("a_b_c_d_e_f_g.txt");
    expect(zipSafeName("")).toBe("file");
  });
});

describe("attachments", () => {
  it("adds files, skipping empty and oversized ones", async () => {
    const pid = await repo.createProject(draft());
    const big = { name: "huge.bin", size: MAX_FILE_BYTES + 1, type: "" } as File;
    const r = await repo.addAttachments(pid, [mkFile("datasheet.pdf", 1000, "application/pdf"), mkFile("empty.txt", 0), big]);
    expect(r.added).toBe(1);
    expect(r.rejected.map((x) => x.name)).toEqual(["empty.txt", "huge.bin"]);
    const [a] = await db.attachments.toArray();
    expect([a.name, a.size, a.type]).toEqual(["datasheet.pdf", 1000, "application/pdf"]);
    expect(await blobBytes(a.blob)).toEqual(bytes(1000));
  });

  it("deletes with undo; deleting a project removes its files", async () => {
    const pid = await repo.createProject(draft());
    await repo.addAttachments(pid, [mkFile("a.pdf", 10), mkFile("b.png", 10, "image/png")]);
    const [first] = await db.attachments.toArray();
    const removed = (await repo.deleteAttachment(first.id!))!;
    expect(await db.attachments.count()).toBe(1);
    await repo.restoreAttachment(removed);
    expect(await db.attachments.count()).toBe(2);
    await repo.deleteProject(pid);
    expect(await db.attachments.count()).toBe(0);
  });

  it("refuses files for a missing project", async () => {
    await expect(repo.addAttachments(999, [mkFile("a.pdf", 10)])).rejects.toThrow(/no longer exists/);
  });
});

describe(".zip backups (version 2)", () => {
  async function seed() {
    const pid = await repo.createProject(draft());
    await repo.createNote(pid, "Wiring", "X4:12 → K3");
    await repo.addAttachments(pid, [mkFile("P&ID rev3.pdf", 5000, "application/pdf", 7), mkFile("../evil name.txt", 300, "text/plain", 9)]);
    return pid;
  }

  it("round-trips data and file bytes exactly", async () => {
    await seed();
    const { bytes: zip, backup } = await buildBackupZip();
    expect(backup.version).toBe(2);
    expect(backup.attachments!.map((a) => a.path)).toEqual(expect.arrayContaining([expect.stringMatching(/^files\/\d+-P&ID rev3\.pdf$/), expect.stringMatching(/^files\/\d+-_evil name\.txt$/)]));
    await db.attachments.clear();
    const r = await importBackupDetailed(asFile(zip));
    expect(r).toEqual({ projects: 1, files: 2 });
    const pdf = (await db.attachments.toArray()).find((a) => a.name === "P&ID rev3.pdf")!;
    expect(await blobBytes(pdf.blob)).toEqual(bytes(5000, 7));
    expect(pdf.type).toBe("application/pdf");
    expect((await db.notes.toArray())[0].body).toBe("X4:12 → K3");
  });

  it("still imports old .json backups (v1) and v2 JSON without files", async () => {
    await seed();
    const v2 = await buildBackup();
    const { attachments: _a, ...v1rest } = v2;
    void _a;
    expect(await importBackup(json({ ...v1rest, version: 1 }))).toBe(1);
    expect(await db.attachments.count()).toBe(0);
    await expect(importBackup(json(v2))).rejects.toThrow(/Import the .zip backup instead/);
  });

  it("rejects damaged archives without touching existing data", async () => {
    await seed();
    const { bytes: zip, backup } = await buildBackupZip();
    const before = await db.attachments.count();

    // Missing file
    const files = { "data.json": strToU8(JSON.stringify(backup)) };
    await expect(importBackup(asFile(zipSync(files)))).rejects.toThrow(/missing the file/);
    // Size mismatch
    const meta = backup.attachments![0];
    const wrong = { ...files, [meta.path]: new Uint8Array(3) };
    await expect(importBackup(asFile(zipSync(wrong)))).rejects.toThrow(/damaged/);
    // Path escaping files/
    const evil = { ...backup, attachments: [{ ...meta, path: "../x" }] };
    await expect(importBackup(asFile(zipSync({ "data.json": strToU8(JSON.stringify(evil)) })))).rejects.toThrow(/invalid path/);
    // No data.json / not a zip / truncated zip
    await expect(importBackup(asFile(zipSync({ "other.txt": strToU8("hi") })))).rejects.toThrow(/no data.json/);
    await expect(importBackup(asFile(zip.slice(0, 200)))).rejects.toThrow(/damaged/);
    await expect(importBackup(new File(["hello"], "x.txt"))).rejects.toThrow(/not a backup/);

    expect(await db.attachments.count()).toBe(before);
  });

  it("refuses oversized entries before unpacking them", async () => {
    await seed();
    const { backup } = await buildBackupZip();
    const meta = backup.attachments![0];
    // An entry that claims more than the per-file limit is filtered out, so it is reported as too large.
    const huge = new Uint8Array(MAX_FILE_BYTES + 10);
    const zip = zipSync({ "data.json": strToU8(JSON.stringify(backup)), [meta.path]: [huge, { level: 1 }] });
    // The table of contents disagrees with data.json, so nothing is inflated.
    await expect(importBackup(asFile(zip))).rejects.toThrow(/damaged|too large/);
  });
});

describe("review fixes", () => {
  it("keeps the extension when shortening long names, and normalises types", () => {
    const long = "x".repeat(250) + ".dwg";
    expect(clampName(long)).toHaveLength(200);
    expect(clampName(long).endsWith(".dwg")).toBe(true);
    expect(safeMime("site.png", "text/html")).toBe("image/png");
    expect(safeMime("diagram.svg", "")).toBe("image/svg+xml");
    expect(safeMime("report.pdf", "text/html")).toBe("application/pdf");
    expect(safeMime("tags.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toMatch(/^application\//);
    expect(safeMime("x.bin", "text/html; charset=<script>")).toBe("");
  });

  it("stores long-named files with their extension", async () => {
    const pid = await repo.createProject(draft());
    await repo.addAttachments(pid, [mkFile("y".repeat(230) + ".dwg", 10)]);
    const [a] = await db.attachments.toArray();
    expect(a.name.endsWith(".dwg")).toBe(true);
    expect(fileKind(a.name, a.type)).toBe("cad");
  });

  it("ignores a spoofed type in a backup: a .png is stored as image/png", async () => {
    const pid = await repo.createProject(draft());
    await repo.addAttachments(pid, [mkFile("site.png", 50, "image/png")]);
    const { backup } = await buildBackupZip();
    const meta = { ...backup.attachments![0], type: "text/html" };
    const evil = { ...backup, attachments: [meta] };
    const zip = zipSync({ "data.json": strToU8(JSON.stringify(evil)), [meta.path]: bytes(50) });
    await importBackup(asFile(zip));
    const [a] = await db.attachments.toArray();
    expect(a.type).toBe("image/png");
    expect(a.blob.type).toBe("image/png");
  });

  it("never inflates entries that data.json doesn't list (zip bomb)", async () => {
    await repo.createProject(draft());
    const backup = await buildBackup();
    // 64 unlisted 2 MB entries of zeros (128 MB if inflated) compress to well under 1 MB.
    // Fastest compression keeps the test quick on slow build machines; zeros still shrink ~1000×.
    const entries: Record<string, Uint8Array | [Uint8Array, { level: 1 }]> = { "data.json": strToU8(JSON.stringify(backup)) };
    const zeros = new Uint8Array(2 * 1024 * 1024);
    for (let i = 0; i < 64; i++) entries[`files/${i}-bomb.bin`] = [zeros, { level: 1 }];
    const zip = zipSync(entries);
    expect(zip.length).toBeLessThan(1024 * 1024);
    const before = process.memoryUsage().arrayBuffers;
    expect(await importBackup(asFile(zip))).toBe(1);
    // Inflating would add 128 MB; nothing near that may appear.
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(64 * 1024 * 1024);
    expect(await db.attachments.count()).toBe(0);
  });

  it("refuses archives with too many entries before reading them", async () => {
    // Lower the limit for the test instead of building a 20,000-entry archive.
    const saved = ZIP_LIMITS.entries;
    ZIP_LIMITS.entries = 20;
    try {
      const entries: Record<string, Uint8Array> = { "data.json": strToU8("{}") };
      for (let i = 0; i <= ZIP_LIMITS.entries; i++) entries[`files/${i}`] = new Uint8Array(0);
      await expect(importBackup(asFile(zipSync(entries)))).rejects.toThrow(/too many entries/);
    } finally {
      ZIP_LIMITS.entries = saved;
    }
  });
});
