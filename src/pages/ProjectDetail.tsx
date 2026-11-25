import { useLiveQuery } from "dexie-react-hooks";
import { Link, useParams } from "react-router-dom";
import { db } from "../db/db";
import { Icon } from "../components/Icon";
import { StatusPill } from "../components/StatusPill";
import { ProgressBar } from "../components/ProgressBar";
import { TagList } from "../components/TagList";
import { EmptyState } from "../components/EmptyState";
import { formatDate, isProjectOverdue } from "../lib/format";

/** Only allow http(s) links so a stored "javascript:" URL can't run. */
const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

export default function ProjectDetail() {
  const id = Number(useParams().id);
  const data = useLiveQuery(async () => {
    if (!Number.isInteger(id)) return { project: undefined, milestones: [], logs: [] };
    const [project, milestones, logs] = await Promise.all([
      db.projects.get(id),
      db.milestones.where("projectId").equals(id).sortBy("order"),
      db.logs.where("projectId").equals(id).reverse().sortBy("date"),
    ]);
    return { project, milestones, logs };
  }, [id]);
  if (!data) return null;

  const { project: p, milestones, logs } = data;
  if (!p) {
    return (
      <EmptyState title="Project not found">
        It may have been deleted. <Link to="/projects">Back to all projects</Link>
      </EmptyState>
    );
  }
  const current = milestones.find((m) => !m.done);

  return (
    <>
      <Link to="/projects" className="back"><Icon name="back" /> All projects</Link>
      <header className="page-head">
        <div>
          <div className="mono muted">{p.code}</div>
          <h1>{p.title}</h1>
        </div>
        <StatusPill status={p.status} />
      </header>
      {p.description && <p className="lead">{p.description}</p>}

      <div className="detail-grid">
        <section className="panel">
          <h2>Milestones</h2>
          {milestones.length === 0 ? <p className="muted">No milestones yet.</p> : (
            <ol className="milestones">
              {milestones.map((m) => (
                <li key={m.id} className={m.done ? "done" : m === current ? "current" : undefined}>
                  <span className="dot" aria-hidden="true" />
                  <span>{m.title}{m.done && <span className="visually-hidden"> (done)</span>}</span>
                  <small className="mono muted">{formatDate(m.dueDate)}</small>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="panel">
          <h2>Details</h2>
          <dl className="meta">
            <dt>Client</dt><dd>{p.client || "—"}</dd>
            <dt>Type</dt><dd>{p.type}</dd>
            <dt>Tech</dt><dd>{p.techTags.length ? <TagList tags={p.techTags} /> : "—"}</dd>
            <dt>Site</dt><dd>{p.site || "—"}</dd>
            <dt>Links</dt>
            <dd>
              {p.links.length === 0 ? "—" : p.links.map((l) => (
                <a key={l.url} href={safeUrl(l.url)} target="_blank" rel="noreferrer" className="link">{l.label}</a>
              ))}
            </dd>
            <dt>Start</dt><dd>{formatDate(p.startDate)}</dd>
            <dt>Due</dt><dd className={isProjectOverdue(p) ? "text-danger" : undefined}>{formatDate(p.dueDate)}</dd>
            <dt>Progress</dt><dd><ProgressBar value={p.progress} /></dd>
          </dl>
        </section>
      </div>

      <section className="panel">
        <h2>Work log</h2>
        {logs.length === 0 ? <p className="muted">No entries yet.</p> : (
          <ul className="log">
            {logs.map((l) => (
              <li key={l.id}><small className="mono muted">{formatDate(l.date)}</small><p>{l.note}</p></li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
