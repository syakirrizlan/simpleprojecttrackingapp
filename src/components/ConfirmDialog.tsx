import type { ReactNode } from "react";
import { Modal } from "./Modal";

export function ConfirmDialog({ title, children, confirmLabel, cancelLabel = "Cancel", danger, onConfirm, onCancel, onDismiss }: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Escape / backdrop. Defaults to onCancel. */
  onDismiss?: () => void;
}) {
  return (
    <Modal variant="dialog" label={title} onClose={onDismiss ?? onCancel} initialFocus="[data-cancel]">
      <h2>{title}</h2>
      {children}
      <div className="dialog-actions">
        <button type="button" className="btn ghost" data-cancel onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={`btn${danger ? " danger" : ""}`} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
