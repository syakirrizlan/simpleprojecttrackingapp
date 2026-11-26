import { useState } from "react";
import { db } from "../db/db";
import { revertStatus, setStatus } from "../db/repo";
import { STATUS_LABEL, type Milestone, type Project, type Status } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { useToast } from "./Toast";

/**
 * Change a project's status with undo. Moving to Completed while milestones are open
 * first asks whether to tick them. Render `dialog` somewhere in the page.
 */
export function useStatusChange() {
  const toast = useToast();
  const [ask, setAsk] = useState<{ project: Project; open: Milestone[] } | null>(null);

  const apply = async (p: Project, status: Status, completeOpen: boolean) => {
    const prev = p.status;
    try {
      const ticked = await setStatus(p.id!, status, { completeOpenMilestones: completeOpen });
      toast.show(`Moved ${p.code} to ${STATUS_LABEL[status]}`, { undo: () => revertStatus(p.id!, prev, ticked) });
    } catch (e) {
      toast.error(e);
    }
  };

  const change = async (p: Project, status: Status) => {
    if (status === p.status) return;
    if (status === "completed") {
      const open = await db.milestones.where("projectId").equals(p.id!).filter((m) => !m.done).sortBy("order");
      if (open.length) return setAsk({ project: p, open });
    }
    await apply(p, status, false);
  };

  const dialog = ask && (
    <ConfirmDialog
      title={`Mark ${ask.open.length} open milestone${ask.open.length > 1 ? "s" : ""} as done?`}
      confirmLabel="Mark as done"
      cancelLabel="Keep them open"
      onConfirm={() => { const a = ask; setAsk(null); void apply(a.project, "completed", true); }}
      onCancel={() => { const a = ask; setAsk(null); void apply(a.project, "completed", false); }}
      onDismiss={() => setAsk(null)}
    >
      <ul className="dialog-list">{ask.open.map((m) => <li key={m.id}>{m.title}</li>)}</ul>
      <p className="muted">{ask.project.title} moves to Completed either way. Press Escape to cancel.</p>
    </ConfirmDialog>
  );

  return { change, dialog };
}
