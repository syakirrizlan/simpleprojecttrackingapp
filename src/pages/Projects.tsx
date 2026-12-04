import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { db } from "../db/db";
import { StatusPill } from "../components/StatusPill";
import { ProgressBar } from "../components/ProgressBar";
import { TagList } from "../components/TagList";
import { EmptyState } from "../components/EmptyState";
import { NewProjectButton } from "../components/NewProjectButton";
import { byDueDate, formatDate, isProjectOverdue } from "../lib/format";
import { STATUSES, STATUS_LABEL, type Project, type Status } from "../types";

function matches(p: Project, q: string, noteText = "") {
  if (!q) return true;
  const hay = [p.code, p.title, p.client, p.type, p.site, ...p.techTags, noteText].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

export default function Projects() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const rawStatus = params.get("status");
  const status: Status | "all" = STATUSES.includes(rawStatus as Status) ? (rawStatus as Status) : "all";
  const q = params.get("q") ?? "";
  const projects = useLiveQuery(() => db.projects.toArray().then((ps) => ps.sort(byDueDate)));
  // Search also looks inside tech notes (titles and text).
  const noteText = useLiveQuery(async () => {
    const map = new Map<number, string>();
    await db.notes.each((n) => map.set(n.projectId, (map.get(n.projectId) ?? "") + " " + n.title + " " + n.body));
    // File names too. Blobs in IndexedDB are read lazily, so this doesn't load file contents.
    await db.attachments.each((a) => map.set(a.projectId, (map.get(a.projectId) ?? "") + " " + a.name));
    return map;
  }) ?? new Map<number, string>();
  if (!projects) return null;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };
  const rows = projects.filter((p) => (status === "all" || p.status === status) && matches(p, q, noteText.get(p.id!)));

  return (
    <>
      <header className="page-head">
        <h1>Projects</h1>
        <div className="row-gap">
          <input
            id="project-search"
            type="search"
            className="input"
            placeholder="Search projects, notes and files"
            aria-label="Search projects"
            value={q}
            onChange={(e) => setParam("q", e.target.value)}
          />
          <NewProjectButton />
        </div>
      </header>

      <div className="chips" role="group" aria-label="Filter by status">
        {(["all", ...STATUSES] as const).map((s) => (
          <button key={s} type="button" className="chip" aria-pressed={status === s} onClick={() => setParam("status", s)}>
            {s === "all" ? "All" : STATUS_LABEL[s]} <span className="num">{s === "all" ? projects.length : projects.filter((p) => p.status === s).length}</span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState title={projects.length ? "No projects match" : "No projects yet"}>
          {projects.length ? "Clear the search or pick another status." : "Creating projects arrives in the next step. You can also import a backup from Settings."}
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Code</th><th>Project</th><th>Type</th><th>Tech</th><th>Status</th><th>Progress</th><th>Due</th></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                  <td className="mono muted nowrap">{p.code}</td>
                  <td><Link to={`/projects/${p.id}`} className="row-link" onClick={(e) => e.stopPropagation()}>{p.title}</Link><div className="sub">{p.client}</div></td>
                  <td>{p.type}</td>
                  <td><TagList tags={p.techTags} /></td>
                  <td><StatusPill status={p.status} /></td>
                  <td><ProgressBar value={p.progress} /></td>
                  <td className={`nowrap${isProjectOverdue(p) ? " text-danger" : ""}`}>{formatDate(p.dueDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
