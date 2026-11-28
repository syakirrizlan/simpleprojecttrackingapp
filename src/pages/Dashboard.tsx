import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { db } from "../db/db";
import { KpiCard } from "../components/KpiCard";
import { BackupReminder } from "../components/BackupReminder";
import { NewProjectButton } from "../components/NewProjectButton";
import { formatShortDate, isOverdue, isProjectOverdue } from "../lib/format";
import { useToday } from "../lib/useToday";
import { STATUSES, STATUS_LABEL } from "../types";

export default function Dashboard() {
  const today = useToday();
  const data = useLiveQuery(async () => {
    const [projects, milestones] = await Promise.all([db.projects.toArray(), db.milestones.toArray()]);
    return { projects, milestones };
  });
  if (!data) return null;

  const month = today.slice(0, 7);
  const { projects, milestones } = data;
  const byId = new Map(projects.map((p) => [p.id!, p]));
  const open = projects.filter((p) => p.status !== "completed");
  const openMs = milestones.filter((m) => !m.done && byId.get(m.projectId)?.status !== "completed");
  const overdue = open.filter((p) => isProjectOverdue(p, today)).length + openMs.filter((m) => isOverdue(m.dueDate, today)).length;
  const next = openMs.filter((m) => m.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);
  const counts = STATUSES.map((s) => ({ s, n: projects.filter((p) => p.status === s).length }));
  const max = Math.max(1, ...counts.map((c) => c.n));

  return (
    <>
      <header className="page-head">
        <h1>Dashboard</h1>
        <NewProjectButton />
      </header>

      <BackupReminder />

      <div className="kpis">
        <KpiCard label="Open projects" value={open.length} hint={`of ${projects.length} total`} />
        <KpiCard label="Active now" value={projects.filter((p) => p.status === "active").length} hint="in progress" />
        <KpiCard label="Overdue" value={overdue} hint="projects + milestones" tone={overdue ? "danger" : undefined} />
        <KpiCard label="Due this month" value={open.filter((p) => p.dueDate.startsWith(month)).length} hint="projects" />
      </div>

      <div className="dash-grid">
        <section className="panel">
          <h2>Projects by status</h2>
          {counts.map(({ s, n }) => (
            <div className="bar-row" key={s}>
              <span>{STATUS_LABEL[s]}</span>
              <div className="bar"><i className={`fill-${s}`} style={{ width: `${(n / max) * 100}%` }} /></div>
              <span className="num">{n}</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <h2>Next milestones</h2>
          {next.length === 0 && <p className="muted">No open milestones.</p>}
          <ul className="due-list">
            {next.map((m) => {
              const p = byId.get(m.projectId);
              return (
                <li key={m.id}>
                  <span className={`date-chip${isOverdue(m.dueDate, today) ? " is-overdue" : ""}`}>{formatShortDate(m.dueDate)}</span>
                  <span>
                    {m.title}
                    {p && <Link to={`/projects/${p.id}`} className="sub">{p.title}</Link>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
