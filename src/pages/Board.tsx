import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { db } from "../db/db";
import { StatusPill } from "../components/StatusPill";
import { TagList } from "../components/TagList";
import { byDueDate, formatDate, isProjectOverdue } from "../lib/format";
import { STATUSES, STATUS_LABEL } from "../types";

export default function Board() {
  const projects = useLiveQuery(() => db.projects.toArray().then((ps) => ps.sort(byDueDate)));
  if (!projects) return null;

  return (
    <>
      <header className="page-head">
        <h1>Status board</h1>
        <span className="muted">Drag and drop arrives with the MVP features.</span>
      </header>
      <div className="board">
        {STATUSES.map((s) => {
          const items = projects.filter((p) => p.status === s);
          return (
            <section className="column" key={s} aria-label={STATUS_LABEL[s]}>
              <div className="column-head"><StatusPill status={s} /><span className="num">{items.length}</span></div>
              {items.map((p) => (
                <Link key={p.id} to={`/projects/${p.id}`} className="card">
                  <small className="mono muted">{p.code}</small>
                  <b>{p.title}</b>
                  <TagList tags={p.techTags} />
                  <small className={isProjectOverdue(p) ? "text-danger" : "muted"}>{p.type} · due {formatDate(p.dueDate)}</small>
                </Link>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
