import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { exportBackup } from "../lib/exportData";
import { backupReminderDue, snoozeUntil } from "../lib/backupReminder";
import { useToday } from "../lib/useToday";
import { useToast } from "./Toast";

/** D5: dashboard banner after 14 days without a backup (real projects only). */
export function BackupReminder() {
  const toast = useToast();
  const today = useToday(); // re-evaluates after midnight
  const [busy, setBusy] = useState(false);
  const days = useLiveQuery(async () => {
    const [last, snooze, real] = await Promise.all([
      db.meta.get("lastBackupAt"),
      db.meta.get("backupSnoozedUntil"),
      db.projects.filter((p) => p.sample !== true).toArray(),
    ]);
    return backupReminderDue({
      now: Date.now(),
      lastBackupAt: last?.value as string | undefined,
      snoozedUntil: snooze?.value as number | undefined,
      oldestRealProjectAt: real.length ? Math.min(...real.map((p) => p.createdAt)) : undefined,
    });
  }, [today]);
  if (days == null) return null;

  const backup = async () => {
    setBusy(true);
    try {
      await exportBackup();
      toast.show("Backup downloaded. Next reminder in 14 days.");
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const snooze = () => db.meta.put({ key: "backupSnoozedUntil", value: snoozeUntil(Date.now()) }).catch(toast.error);

  return (
    <div className="backup-banner" role="status">
      <span className="grow"><b>No backup for {days} days.</b> Your projects live only in this browser.</span>
      <button type="button" className="btn sm" disabled={busy} onClick={backup}>Export backup</button>
      <button type="button" className="text-btn" onClick={snooze}>Remind me in a week</button>
    </div>
  );
}
