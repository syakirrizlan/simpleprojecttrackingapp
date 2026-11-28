import { describe, expect, it } from "vitest";
import { buildTimeline, pct, timelineWindow } from "../lib/timeline";
import type { Milestone, Project } from "../types";

const proj = (over: Partial<Project>): Project => ({
  id: 1, code: "ACX-2026-001", title: "P", description: "", client: "", type: "IoT", status: "active", techTags: [], site: "", links: [],
  startDate: "", dueDate: "", progress: 0, createdAt: 0, updatedAt: 0, ...over,
});
const ms = (over: Partial<Milestone>): Milestone => ({ id: 1, projectId: 1, title: "M", dueDate: "", done: false, order: 0, ...over });

describe("timelineWindow", () => {
  it("starts about a quarter window before today, month-aligned", () => {
    const w = timelineWindow("2026-11-28", 6);
    expect([w.start, w.end]).toEqual(["2026-09-01", "2027-03-01"]);
    expect(w.months.map((m) => m.label)).toEqual(["Sep", "Oct", "Nov", "Dec", "Jan", "Feb"]);
    expect(w.months[4].year).toBe(2027);
    expect(w.months.map((m) => m.days)).toEqual([30, 31, 30, 31, 31, 28]);
  });
  it("keeps at least one month of history and shifts by whole windows", () => {
    expect(timelineWindow("2026-11-28", 3).start).toBe("2026-10-01");
    expect(timelineWindow("2026-11-28", 12).start).toBe("2026-08-01");
    expect(timelineWindow("2026-11-28", 3, 1).start).toBe("2027-01-01");
    expect(timelineWindow("2026-01-15", 6, -1).start).toBe("2025-05-01");
  });
  it("positions dates linearly across uneven months", () => {
    const w = timelineWindow("2026-11-28", 3); // Oct 1 → Jan 1, 92 days
    expect(pct(w, "2026-10-01")).toBe(0);
    expect(pct(w, "2027-01-01")).toBe(100);
    expect(pct(w, "2026-11-16")).toBeCloseTo((46 / 92) * 100);
  });
});

describe("buildTimeline", () => {
  const win = timelineWindow("2026-11-28", 6);
  const today = "2026-11-28";

  it("draws start→due bars, clipped at the window edges", () => {
    const d = buildTimeline([proj({ startDate: "2026-07-01", dueDate: "2026-12-10" })], [], win, today, "all");
    const r = d.rows[0];
    expect([r.kind, r.left, r.clippedStart, r.clippedEnd, r.visible]).toEqual(["range", 0, true, false, true]);
    expect(r.left + r.width).toBeCloseTo(pct(win, "2026-12-11"));
  });

  it("handles start-only, due-only, undated and reversed dates", () => {
    const d = buildTimeline([
      proj({ id: 1, title: "start only", startDate: "2026-10-01" }),
      proj({ id: 2, title: "due only", dueDate: "2027-01-10" }),
      proj({ id: 3, title: "undated" }),
      proj({ id: 4, title: "reversed", startDate: "2026-12-01", dueDate: "2026-11-01" }),
    ], [], win, today, "all");
    const by = Object.fromEntries(d.rows.map((r) => [r.project.title, r]));
    expect(by["start only"].kind).toBe("noDue");
    expect(by["start only"].left + by["start only"].width).toBeCloseTo(pct(win, "2026-11-29"));
    expect(by["due only"].kind).toBe("dueOnly");
    expect(by["reversed"].width).toBeGreaterThan(0);
    expect(d.undated.map((p) => p.title)).toEqual(["undated"]);
  });

  it("hides completed projects unless showing all, and marks rows outside the window", () => {
    const ps = [proj({ id: 1, status: "completed", startDate: "2026-01-01", dueDate: "2026-02-01" }), proj({ id: 2, startDate: "2026-10-01", dueDate: "2026-12-01" })];
    expect(buildTimeline(ps, [], win, today, "open").rows).toHaveLength(1);
    const all = buildTimeline(ps, [], win, today, "all").rows;
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.project.id === 1)!.visible).toBe(false);
  });

  it("places milestones inside the window and flags overdue open ones", () => {
    const p = proj({ startDate: "2026-09-15", dueDate: "2027-01-31" });
    const d = buildTimeline([p], [
      ms({ id: 1, dueDate: "2026-10-01", done: true }),
      ms({ id: 2, dueDate: "2026-11-20" }),
      ms({ id: 3, dueDate: "2027-06-01" }),
      ms({ id: 4, dueDate: "" }),
    ], win, today, "open");
    expect(d.rows[0].milestones.map((x) => [x.m.id, x.overdue])).toEqual([[1, false], [2, true]]);
  });

  it("sorts by start (due date for due-only) and reports today's position", () => {
    const d = buildTimeline([
      proj({ id: 1, title: "B", startDate: "2026-11-01", dueDate: "2026-12-01" }),
      proj({ id: 2, title: "A", dueDate: "2026-10-15" }),
    ], [], win, today, "all");
    expect(d.rows.map((r) => r.project.title)).toEqual(["A", "B"]);
    expect(d.todayPct).toBeCloseTo(pct(win, today));
    expect(buildTimeline([], [], timelineWindow(today, 3, 2), today, "all").todayPct).toBeNull();
  });
});

describe("review fixes", () => {
  const today = "2026-11-28";
  const fmt = (d: string) => d;

  it("a milestone on the exclusive window end belongs only to the next window", async () => {
    const { buildTimeline: build, timelineWindow: tw } = await import("../lib/timeline");
    const w1 = tw(today, 6); // Sep → Mar (exclusive)
    const w2 = tw(today, 6, 1);
    const p = proj({ startDate: "2026-01-01", dueDate: "2027-12-31" });
    const m = [ms({ dueDate: w1.end })];
    expect(build([p], m, w1, today, "all").rows[0].milestones).toHaveLength(0);
    expect(build([p], m, w2, today, "all").rows[0].milestones).toHaveLength(1);
  });

  it("words off-window hints by project kind", async () => {
    const { buildTimeline: build, timelineWindow: tw, edgeHint } = await import("../lib/timeline");
    const later = tw(today, 6, 1), earlier = tw(today, 6, -2);
    const hint = (p: Parameters<typeof proj>[0], w: ReturnType<typeof tw>) => edgeHint(build([proj(p)], [], w, today, "all").rows[0], fmt, today);
    expect(hint({ startDate: "2026-09-01" }, later)).toBe("‹ ongoing since 2026-09-01");
    expect(hint({ dueDate: "2027-09-15" }, timelineWindow(today, 6))).toBe("due 2027-09-15 ›");
    expect(hint({ startDate: "2027-09-01", dueDate: "2027-10-01" }, timelineWindow(today, 6))).toBe("starts 2027-09-01 ›");
    expect(hint({ startDate: "2026-09-01", dueDate: "2026-11-01" }, later)).toBe("‹ was due 2026-11-01");
    expect(hint({ startDate: "2026-09-01", dueDate: "2026-11-01", status: "completed" }, later)).toBe("‹ ended 2026-11-01");
    expect(hint({ dueDate: "2027-02-01" }, later)).toBe("‹ due 2027-02-01");
    expect(hint({ startDate: "2026-09-01", dueDate: "2026-12-01" }, earlier)).toBe("starts 2026-09-01 ›");
  });

  it("clamps the window offset from the URL", async () => {
    const { clampOffset } = await import("../lib/timeline");
    expect([clampOffset(2_000_000), clampOffset(-4000), clampOffset(1.5), clampOffset(NaN), clampOffset(3)]).toEqual([100, -100, 0, 0, 3]);
    expect(timelineWindow(today, 12, 100).months[0].label).toMatch(/^[A-Z][a-z]{2}$/);
  });
});
