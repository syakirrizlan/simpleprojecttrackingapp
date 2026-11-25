import { STATUS_LABEL, type Status } from "../types";

export function StatusPill({ status }: { status: Status }) {
  return <span className={`pill s-${status}`}>{STATUS_LABEL[status]}</span>;
}
