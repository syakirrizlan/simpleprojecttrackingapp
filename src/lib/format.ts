import type { IsoDate, Project } from "../types";

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's date in the user's local time zone, as YYYY-MM-DD. */
export function todayIso(): IsoDate {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Add whole days to an ISO date (local calendar, DST-safe). */
export function addDays(iso: IsoDate, days: number): IsoDate {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

const dateFmt = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short" });

function parse(iso: IsoDate): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "25 Nov 2026", or an em dash when unset. */
export function formatDate(iso: IsoDate): string {
  const d = parse(iso);
  return d ? dateFmt.format(d) : "—";
}

/** "25 Nov". */
export function formatShortDate(iso: IsoDate): string {
  const d = parse(iso);
  return d ? shortFmt.format(d) : "—";
}

export function isOverdue(dueDate: IsoDate, today: IsoDate = todayIso()): boolean {
  return dueDate !== "" && dueDate < today;
}

export function isProjectOverdue(p: Project, today: IsoDate = todayIso()): boolean {
  return p.status !== "completed" && isOverdue(p.dueDate, today);
}

/** Sort by due date, earliest first; projects without a due date go last. */
export function byDueDate(a: Project, b: Project): number {
  if (!a.dueDate) return b.dueDate ? 1 : 0;
  if (!b.dueDate) return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

/** Clamp progress into 0–100. */
export function clampProgress(n: number): number {
  return Math.min(100, Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));
}
