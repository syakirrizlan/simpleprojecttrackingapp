/**
 * Timeline maths (Phase 2c). Pure functions on ISO dates so they are easy to test.
 * Days are counted in UTC calendar days, so daylight-saving changes never shift a bar.
 */
import type { IsoDate, Milestone, Project, Status } from "../types";

export const WINDOWS = [3, 6, 12] as const;
export type WindowMonths = (typeof WINDOWS)[number];

const DAY = 86_400_000;
const dayNum = (iso: IsoDate) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
const pad = (n: number) => String(n).padStart(2, "0");
const isoFromYm = (y: number, m0: number) => {
  const d = new Date(Date.UTC(y, m0, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
};
export const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface TimelineWindow {
  start: IsoDate; // first day of the first month
  end: IsoDate; // first day after the last month (exclusive)
  months: { start: IsoDate; label: string; year: number; days: number }[];
}

const MONTH_LABEL = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A window of `months` whole months. With offset 0 it opens about a quarter of the window
 * before today (at least one month) so recent history stays visible; offset shifts it by whole windows.
 */
export function timelineWindow(today: IsoDate, months: WindowMonths, offset = 0): TimelineWindow {
  const [y, m] = today.split("-").map(Number);
  const back = Math.max(1, Math.round(months / 4));
  const first = m - 1 - back + offset * months;
  const list = Array.from({ length: months }, (_, i) => {
    const start = isoFromYm(y, first + i);
    const next = isoFromYm(y, first + i + 1);
    const [yy, mm] = start.split("-").map(Number);
    return { start, label: MONTH_LABEL[mm - 1], year: yy, days: dayNum(next) - dayNum(start) };
  });
  return { start: list[0].start, end: isoFromYm(y, first + months), months: list };
}

/** Position of a date inside the window, 0–100 (may fall outside when the date is outside). */
export function pct(win: TimelineWindow, iso: IsoDate): number {
  const a = dayNum(win.start), b = dayNum(win.end);
  return ((dayNum(iso) - a) / (b - a)) * 100;
}

export type BarKind = "range" | "noDue" | "dueOnly";

export interface TimelineRow {
  project: Project;
  kind: BarKind;
  /** Visible part of the bar, in % of the window (clamped to 0–100). */
  left: number;
  width: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  /** False when the whole bar lies outside the window. */
  visible: boolean;
  /** Where the bar lies relative to the window when not visible. */
  side: "before" | "after" | null;
  /** Actual dates the bar covers (after the rules below). */
  from: IsoDate;
  to: IsoDate;
  milestones: { m: Milestone; at: number; overdue: boolean }[];
}

export interface TimelineData {
  rows: TimelineRow[];
  /** Projects with neither a start nor a due date: listed below the chart. */
  undated: Project[];
  todayPct: number | null;
}

export type Show = "open" | "all";

/**
 * Build rows for the chart. Rules:
 * - start + due: bar from start to due (a due before the start is treated as a one-day bar at start)
 * - start only: bar from start to today, or to the start if it is in the future ("no due date")
 * - due only: a marker at the due date
 * - neither: listed under the chart instead
 */
export function buildTimeline(projects: Project[], milestones: Milestone[], win: TimelineWindow, today: IsoDate, show: Show): TimelineData {
  const msBy = new Map<number, Milestone[]>();
  for (const m of milestones) {
    if (!isIso(m.dueDate)) continue;
    const list = msBy.get(m.projectId) ?? [];
    list.push(m);
    msBy.set(m.projectId, list);
  }
  const rows: TimelineRow[] = [];
  const undated: Project[] = [];
  const pool = projects.filter((p) => show === "all" || p.status !== "completed");

  for (const p of pool) {
    const hasStart = isIso(p.startDate), hasDue = isIso(p.dueDate);
    if (!hasStart && !hasDue) { undated.push(p); continue; }
    let kind: BarKind, from: IsoDate, to: IsoDate;
    if (hasStart && hasDue) { kind = "range"; from = p.startDate; to = p.dueDate < p.startDate ? p.startDate : p.dueDate; }
    else if (hasStart) { kind = "noDue"; from = p.startDate; to = today > p.startDate ? today : p.startDate; }
    else { kind = "dueOnly"; from = p.dueDate; to = p.dueDate; }
    // Bars run to the end of their last day.
    const a = pct(win, from);
    const b = pct(win, to) + (100 / (dayNum(win.end) - dayNum(win.start)));
    const left = Math.max(0, Math.min(100, a));
    const right = Math.max(0, Math.min(100, b));
    rows.push({
      project: p,
      kind,
      left,
      width: Math.max(0, right - left),
      clippedStart: a < 0,
      clippedEnd: b > 100,
      visible: b > 0 && a < 100,
      side: b <= 0 ? "before" : a >= 100 ? "after" : null,
      from,
      to,
      milestones: (msBy.get(p.id!) ?? [])
        .map((m) => ({ m, at: pct(win, m.dueDate), overdue: !m.done && m.dueDate < today && p.status !== "completed" }))
        // The window end is exclusive: a milestone on it belongs to the next window.
        .filter((x) => x.at >= 0 && x.at < 100)
        .sort((x, y) => x.at - y.at),
    });
  }
  // Earliest first; projects with only a due date sort by that date.
  const key = (r: TimelineRow) => (r.kind === "dueOnly" ? r.project.dueDate : r.project.startDate);
  rows.sort((x, y) => key(x).localeCompare(key(y)) || x.project.title.localeCompare(y.project.title));
  const t = pct(win, today);
  return { rows, undated, todayPct: t >= 0 && t < 100 ? t : null };
}

export const STATUS_ORDER: Status[] = ["lead", "proposal", "active", "onHold", "completed"];

/** Largest window offset accepted from the URL (±100 windows is decades either way). */
export const MAX_OFFSET = 100;
export const clampOffset = (n: number) => (Number.isInteger(n) ? Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, n)) : 0);

/** Short hint shown at the window edge for a project whose bar lies entirely outside it. */
export function edgeHint(r: Pick<TimelineRow, "kind" | "side" | "from" | "to" | "project">, fmt: (iso: IsoDate) => string, today: IsoDate): string | null {
  if (r.side === "after") return r.kind === "dueOnly" ? `due ${fmt(r.to)} ›` : `starts ${fmt(r.from)} ›`;
  if (r.side === "before") {
    if (r.kind === "noDue") return `‹ ongoing since ${fmt(r.from)}`;
    if (r.project.status === "completed") return `‹ ended ${fmt(r.to)}`;
    return r.to < today ? `‹ was due ${fmt(r.to)}` : `‹ due ${fmt(r.to)}`;
  }
  return null;
}
