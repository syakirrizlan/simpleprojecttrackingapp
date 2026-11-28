import { describe, expect, it } from "vitest";
import { backupReminderDue, daysAgo, snoozeUntil } from "../lib/backupReminder";

const DAY = 864e5;
const now = Date.parse("2026-11-28T09:00:00Z");

describe("backupReminderDue (D5)", () => {
  it("stays quiet with only sample data", () => expect(backupReminderDue({ now })).toBeNull());

  it("counts from the oldest real project when there was never a backup", () => {
    expect(backupReminderDue({ now, oldestRealProjectAt: now - 13 * DAY })).toBeNull();
    expect(backupReminderDue({ now, oldestRealProjectAt: now - 14 * DAY })).toBe(14);
  });

  it("counts from the last backup", () => {
    const old = now - 60 * DAY;
    expect(backupReminderDue({ now, oldestRealProjectAt: old, lastBackupAt: new Date(now - 3 * DAY).toISOString() })).toBeNull();
    expect(backupReminderDue({ now, oldestRealProjectAt: old, lastBackupAt: new Date(now - 19 * DAY).toISOString() })).toBe(19);
  });

  it("respects a snooze, then comes back", () => {
    const base = { oldestRealProjectAt: now - 30 * DAY };
    const until = snoozeUntil(now);
    expect(backupReminderDue({ ...base, now, snoozedUntil: until })).toBeNull();
    expect(backupReminderDue({ ...base, now: now + 7 * DAY, snoozedUntil: until })).toBe(37);
  });

  it("treats an unreadable backup date as never", () =>
    expect(backupReminderDue({ now, oldestRealProjectAt: now - 20 * DAY, lastBackupAt: "garbage" })).toBe(20));
});

describe("daysAgo", () => {
  it("formats", () => {
    expect(daysAgo(undefined, now)).toBe("never");
    expect(daysAgo(new Date(now - 2 * 3600e3).toISOString(), now)).toBe("today");
    expect(daysAgo(new Date(now - DAY).toISOString(), now)).toBe("yesterday");
    expect(daysAgo(new Date(now - 19 * DAY).toISOString(), now)).toBe("19 days ago");
  });
});
