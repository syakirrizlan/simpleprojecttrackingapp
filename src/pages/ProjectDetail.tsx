import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { db } from "../db/db";
import { deleteLog, deleteProject, restoreLog, setManualProgress } from "../db/repo";
import { Icon } from "../components/Icon";
import { ProgressBar } from "../components/ProgressBar";
import { TagList } from "../components/TagList";
import { EmptyState } from "../components/EmptyState";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MilestoneList } from "../components/MilestoneList";
import { LogComposer } from "../components/LogComposer";
import { useProjectForm } from "../components/ProjectForm";
import { useStatusChange } from "../components/useStatusChange";
import { useToast } from "../components/Toast";
import { formatDate, isProjectOverdue } from "../lib/format";
import { STATUSES, STATUS_LABEL, type LogEntry, type Status } from "../types";

// The Notes tab carries the Markdown libraries, so it loads only when opened.
const NotesTab = lazy(() => import("../components/NotesTab"));
const FilesTab = lazy(() => import("../components/FilesTab"));
type Tab = "overview" | "notes" | "files";
const TABS: Tab[] = ["overview", "notes", "files"];

/** Only allow http(s) links so a stored "javascript:" URL can't run. */
const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

export default function ProjectDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "overview";
  const noteParam = Number(params.get("note"));
  const noteId = Number.isInteger(noteParam) && noteParam > 0 ? noteParam : null;
  const setTab = (t: Tab) => t !== tab && setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (t !== "notes") next.delete("note");
    if (t === "overview") next.delete("tab"); else next.set("tab", t);
    return next;
  });
  const selectNote = useCallback((nid: number | null) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (nid) next.set("note", String(nid)); else next.delete("note");
    return next;
  }, { replace: true }), [setParams]);
  const noteCount = useLiveQuery(() => (Number.isInteger(id) ? db.notes.where("projectId").equals(id).count() : 0), [id]) ?? 0;
  const fileCount = useLiveQuery(() => (Number.isInteger(id) ? db.attachments.where("projectId").equals(id).count() : 0), [id]) ?? 0;
  const toast = useToast();
  const { openEdit } = useProjectForm();
  const status = useStatusChange();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [manual, setManual] = useState<number | null>(null);
  const [committed, setCommitted] = useState<number | null>(null);

  const data = useLiveQuery(async () => {
    if (!Number.isInteger(id)) return { project: undefined, milestones: [], logs: [], tasks: [] };
    const [project, milestones, logs, tasks] = await Promise.all([
      db.projects.get(id),
      db.milestones.where("projectId").equals(id).sortBy("order"),
      db.logs.where("projectId").equals(id).toArray(),
      db.tasks.where("projectId").equals(id).toArray(),
    ]);
    // Newest first; same-day entries by time added.
    logs.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    return { project, milestones, logs, tasks };
  }, [id]);
  // Keep showing the dragged value until the live query reports it, so the slider doesn't snap back.
  const liveProgress = data?.project?.progress;
  useEffect(() => {
    if (committed !== null && liveProgress === committed) { setManual(null); setCommitted(null); }
  }, [liveProgress, committed]);
  if (!data) return null;

  const { project: p, milestones, logs, tasks } = data;
  const commitManual = () => {
    if (manual === null || manual === committed) return;
    const v = manual;
    setCommitted(v);
    setManualProgress(p!.id!, v).catch((e) => { setManual(null); setCommitted(null); toast.error(e); });
  };
  if (!p) {
    return (
      <EmptyState title="Project not found">
        It may have been deleted. <Link to="/projects">Back to all projects</Link>
      </EmptyState>
    );
  }

  const doDelete = async () => {
    setConfirmDelete(false);
    try {
      await deleteProject(p.id!);
      navigate("/projects");
      toast.show(`Deleted ${p.code}`);
    } catch (e) {
      toast.error(e);
    }
  };
  const removeLog = async (l: LogEntry) => {
    try {
      const removed = await deleteLog(l.id!);
      if (removed) toast.show("Entry deleted", { undo: () => restoreLog(removed) });
    } catch (e) {
      toast.error(e);
    }
  };
  const done = milestones.filter((m) => m.done).length;

  return (
    <>
      <Link to="/projects" className="back"><Icon name="back" /> All projects</Link>
      <header className="page-head">
        <div className="min-0">
          <div className="mono muted">{p.code}</div>
          <h1>{p.title}</h1>
        </div>
        <div className="row-gap">
          <label className="visually-hidden" htmlFor="detail-status">Status</label>
          <select id="detail-status" className={`input status-select s-${p.status}`} value={p.status}
            onChange={(e) => void status.change(p, e.target.value as Status)}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <button type="button" className="btn ghost" onClick={() => openEdit(p)}>Edit</button>
          <button type="button" className="btn ghost text-danger" onClick={() => setConfirmDelete(true)}>Delete</button>
        </div>
      </header>
      {p.description && <p className="lead">{p.description}</p>}

      <div className="tabs" role="tablist" aria-label="Project sections" onKeyDown={(e) => {
        // ARIA tabs pattern: arrows / Home / End move between tabs.
        const order = TABS;
        const i = order.indexOf(tab);
        const next = e.key === "ArrowRight" ? order[(i + 1) % order.length] : e.key === "ArrowLeft" ? order[(i + order.length - 1) % order.length]
          : e.key === "Home" ? order[0] : e.key === "End" ? order[order.length - 1] : null;
        if (!next) return;
        e.preventDefault();
        setTab(next);
        document.getElementById(`tab-${next}`)?.focus();
      }}>
        <button type="button" role="tab" id="tab-overview" aria-selected={tab === "overview"} tabIndex={tab === "overview" ? 0 : -1}
          aria-controls={tab === "overview" ? "panel-overview" : undefined} className="tab" onClick={() => setTab("overview")}>Overview</button>
        <button type="button" role="tab" id="tab-notes" aria-selected={tab === "notes"} tabIndex={tab === "notes" ? 0 : -1}
          aria-controls={tab === "notes" ? "panel-notes" : undefined} className="tab" onClick={() => setTab("notes")}>
          Notes <span className="tab-count">{noteCount}</span>
        </button>
        <button type="button" role="tab" id="tab-files" aria-selected={tab === "files"} tabIndex={tab === "files" ? 0 : -1}
          aria-controls={tab === "files" ? "panel-files" : undefined} className="tab" onClick={() => setTab("files")}>
          Files <span className="tab-count">{fileCount}</span>
        </button>
      </div>

      {tab === "overview" ? (
        <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" className="tab-panel">
      <div className="detail-grid">
        <section className="panel">
          <h2 className="panel-title">Milestones {milestones.length > 0 && <span className="num">{done} of {milestones.length} done</span>}</h2>
          <MilestoneList projectId={p.id!} milestones={milestones} tasks={tasks} />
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
              {p.links.length === 0 ? "—" : p.links.map((l, i) => (
                <a key={i} href={safeUrl(l.url)} target="_blank" rel="noreferrer" className="link">{l.label}</a>
              ))}
            </dd>
            <dt>Start</dt><dd>{formatDate(p.startDate)}</dd>
            <dt>Due</dt><dd className={isProjectOverdue(p) ? "text-danger" : undefined}>{formatDate(p.dueDate)}</dd>
            <dt>Progress</dt>
            <dd>
              <ProgressBar value={manual ?? p.progress} />
              {milestones.length > 0 ? (
                <span className="field-hint">Auto, from milestones</span>
              ) : (
                <>
                  <input type="range" min={0} max={100} step={5} aria-label="Progress" className="range"
                    value={manual ?? p.progress}
                    onChange={(e) => setManual(Number(e.target.value))}
                    onPointerUp={commitManual} onPointerCancel={commitManual} onKeyUp={commitManual} onBlur={commitManual} />
                  <span className="field-hint">Manual, because there are no milestones</span>
                </>
              )}
            </dd>
          </dl>
        </section>
      </div>

      <section className="panel">
        <h2>Work log</h2>
        <LogComposer projectId={p.id!} />
        {logs.length === 0 ? <p className="muted">No entries yet.</p> : (
          <ul className="log">
            {logs.map((l) => (
              <li key={l.id}>
                <small className="mono muted">{formatDate(l.date)}</small>
                <p>{l.note}</p>
                <button type="button" className="icon-btn log-del" aria-label={`Delete entry from ${formatDate(l.date)}`} onClick={() => removeLog(l)}>×</button>
              </li>
            ))}
          </ul>
        )}
      </section>

        </div>
      ) : tab === "notes" ? (
        <div role="tabpanel" id="panel-notes" aria-labelledby="tab-notes" className="tab-panel">
          <Suspense fallback={<p className="muted">Loading notes…</p>}>
            <NotesTab projectId={p.id!} noteId={noteId} onSelect={selectNote} />
          </Suspense>
        </div>
      ) : (
        <div role="tabpanel" id="panel-files" aria-labelledby="tab-files" className="tab-panel">
          <Suspense fallback={<p className="muted">Loading files…</p>}>
            <FilesTab projectId={p.id!} />
          </Suspense>
        </div>
      )}

      {status.dialog}
      {confirmDelete && (
        <ConfirmDialog title={`Delete ${p.title}?`} confirmLabel="Delete project" danger onConfirm={doDelete} onCancel={() => setConfirmDelete(false)}>
          <ul className="dialog-list">
            <li>The project {p.code}</li>
            <li>{milestones.length} milestone{milestones.length === 1 ? "" : "s"}{tasks.length ? ` with ${tasks.length} task${tasks.length === 1 ? "" : "s"}` : ""}</li>
            <li>{noteCount} note{noteCount === 1 ? "" : "s"}</li>
            <li>{fileCount} file{fileCount === 1 ? "" : "s"}</li>
            <li>{logs.length} log entr{logs.length === 1 ? "y" : "ies"}</li>
          </ul>
          <p className="muted">This can't be undone. Export a backup in Settings first if you might need it.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
