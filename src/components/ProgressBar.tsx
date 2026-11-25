import { clampProgress } from "../lib/format";

export function ProgressBar({ value }: { value: number }) {
  const v = clampProgress(value);
  return (
    <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
      <div className="progress-track"><div className="progress-fill" style={{ width: `${v}%` }} /></div>
      <span className="num">{v}%</span>
    </div>
  );
}
