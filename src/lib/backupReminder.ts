export const BACKUP_INTERVAL_DAYS = 14;
export const SNOOZE_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

export interface ReminderInput {
  now: number;
  /** ISO timestamp of the last JSON export, if any. */
  lastBackupAt?: string;
  /** Epoch ms until which the reminder is snoozed. */
  snoozedUntil?: number;
  /** createdAt (epoch ms) of the oldest project that is not sample data; undefined if none. */
  oldestRealProjectAt?: number;
}

/**
 * D5: show the reminder once real data exists and it has gone unbacked-up for
 * BACKUP_INTERVAL_DAYS, measured from the last backup or, if never, from the oldest real project.
 * Returns the number of days without a backup when due, otherwise null.
 */
export function backupReminderDue({ now, lastBackupAt, snoozedUntil, oldestRealProjectAt }: ReminderInput): number | null {
  if (oldestRealProjectAt === undefined) return null;
  if (snoozedUntil !== undefined && now < snoozedUntil) return null;
  const last = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  const since = Number.isFinite(last) ? last : oldestRealProjectAt;
  const days = Math.floor((now - since) / DAY);
  return days >= BACKUP_INTERVAL_DAYS ? days : null;
}

export const snoozeUntil = (now: number) => now + SNOOZE_DAYS * DAY;

/** "today", "yesterday", "5 days ago". */
export function daysAgo(iso: string | undefined, now: number): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "never";
  const d = Math.floor((now - t) / DAY);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
}
