export function KpiCard({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: "danger" }) {
  return (
    <div className="kpi">
      <small>{label}</small>
      <b className={tone === "danger" ? "text-danger" : undefined}>{value}</b>
      {hint && <em>{hint}</em>}
    </div>
  );
}
