import { useEffect, useRef, useState } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { addMilestone, deleteMilestone, reorderMilestones, restoreMilestone, untickTasks, updateMilestone } from "../db/repo";
import { formatDate, isOverdue } from "../lib/format";
import { ValidationError } from "../lib/validate";
import type { Milestone, Task } from "../types";
import { TaskList } from "./TaskList";
import { useToast } from "./Toast";

export function MilestoneList({ projectId, milestones, tasks }: { projectId: number; milestones: Milestone[]; tasks: Task[] }) {
  const toast = useToast();
  const tasksByMs = new Map<number, Task[]>();
  for (const t of [...tasks].sort((a, b) => a.order - b.order)) {
    const list = tasksByMs.get(t.milestoneId) ?? [];
    list.push(t);
    tasksByMs.set(t.milestoneId, list);
  }
  // Open the current milestone's checklist by default; the rest start closed.
  const [open, setOpen] = useState<Set<number>>(() => {
    const cur = milestones.find((m) => !m.done);
    return new Set(cur && tasks.some((t) => t.milestoneId === cur.id) ? [cur.id!] : []);
  });
  const toggleOpen = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Optimistic order so a drop doesn't flicker back while the write completes.
  const [pending, setPending] = useState<number[] | null>(null);
  const byId = new Map(milestones.map((m) => [m.id!, m]));
  const dbIds = milestones.map((m) => m.id!);
  const pendingValid = !!pending && pending.length === dbIds.length && pending.every((id) => byId.has(id));
  const ids = pendingValid ? pending! : dbIds;
  // Drop the optimistic order once the live query shows it (or the list changed underneath).
  const dbKey = dbIds.join(",");
  useEffect(() => {
    if (pending && (!pendingValid || pending.join(",") === dbKey)) setPending(null);
  }, [dbKey, pending, pendingValid]);
  const items = ids.map((id) => byId.get(id)!);
  const current = items.find((m) => !m.done);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = async (next: number[]) => {
    setPending(next);
    try {
      await reorderMilestones(projectId, next);
    } catch (e) {
      setPending(null);
      toast.error(e);
    }
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    void save(arrayMove(ids, ids.indexOf(active.id as number), ids.indexOf(over.id as number)));
  };
  const move = (i: number, j: number) => void save(arrayMove(ids, i, j));

  const remove = async (m: Milestone) => {
    try {
      const removed = await deleteMilestone(m.id!);
      if (removed) {
        const n = removed.tasks.length;
        toast.show(`Deleted "${removed.milestone.title}"${n ? ` and ${n} task${n > 1 ? "s" : ""}` : ""}`, { undo: () => restoreMilestone(removed) });
      }
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      {items.length === 0 ? (
        <p className="muted">No milestones yet. Add the first one below.</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol className="ms-list" aria-label="Milestones">
              {items.map((m, i) => (
                <MilestoneRow key={m.id} m={m} isCurrent={m === current} first={i === 0} last={i === items.length - 1}
                  tasks={tasksByMs.get(m.id!) ?? []} expanded={open.has(m.id!)} onToggleTasks={() => toggleOpen(m.id!)}
                  onUp={() => move(i, i - 1)} onDown={() => move(i, i + 1)} onDelete={() => remove(m)} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      <AddMilestone projectId={projectId} />
    </>
  );
}

function MilestoneRow({ m, isCurrent, first, last, tasks, expanded, onToggleTasks, onUp, onDown, onDelete }: {
  m: Milestone; isCurrent: boolean; first: boolean; last: boolean; tasks: Task[]; expanded: boolean; onToggleTasks: () => void;
  onUp: () => void; onDown: () => void; onDelete: () => void;
}) {
  const toast = useToast();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: m.id! });
  const [editing, setEditing] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editBtn.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const [title, setTitle] = useState(m.title);
  const [due, setDue] = useState(m.dueDate);

  const save = async () => {
    try {
      await updateMilestone(m.id!, { title, dueDate: due });
      setEditing(false);
    } catch (e) {
      toast.error(e);
    }
  };
  // Show the tick immediately; the live query confirms it a moment later.
  const [optimisticDone, setOptimisticDone] = useState<boolean | null>(null);
  useEffect(() => {
    if (optimisticDone !== null && m.done === optimisticDone) setOptimisticDone(null);
  }, [m.done, optimisticDone]);
  const toggle = async (done: boolean) => {
    setOptimisticDone(done);
    try {
      const ticked = await updateMilestone(m.id!, { done });
      if (ticked.length) toast.show(`Ticked "${m.title}" and its ${ticked.length} open task${ticked.length > 1 ? "s" : ""}`, { undo: () => untickTasks(ticked) });
    } catch (e) {
      setOptimisticDone(null);
      toast.error(e);
    }
  };
  const done = optimisticDone ?? m.done;
  const doneCount = tasks.filter((t) => t.done).length;

  const cls = ["ms", done && "done", isCurrent && "current", isDragging && "dragging"].filter(Boolean).join(" ");
  return (
    <li ref={setNodeRef} className={cls} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" className="grip" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Reorder ${m.title}`}>⋮⋮</button>
      <input type="checkbox" id={`ms-${m.id}`} checked={done} onChange={(e) => toggle(e.target.checked)} />
      {editing ? (
        <form className="ms-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input className="input" aria-label="Milestone title" value={title} autoFocus onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(false); setTitle(m.title); setDue(m.dueDate); } }} />
          <input className="input" type="date" aria-label="Milestone due date" value={due} onChange={(e) => setDue(e.target.value)} />
          <button type="submit" className="btn sm">Save</button>
          <button type="button" className="btn ghost sm" onClick={() => { setEditing(false); setTitle(m.title); setDue(m.dueDate); }}>Cancel</button>
        </form>
      ) : (
        <>
          <label htmlFor={`ms-${m.id}`} className="ms-title">{m.title}</label>
          <span className="ms-meta">
            <button type="button" className={`task-toggle${tasks.length ? "" : " empty"}`} aria-expanded={expanded}
              aria-controls={`tasks-${m.id}`} onClick={onToggleTasks}
              aria-label={tasks.length ? `${doneCount} of ${tasks.length} tasks done. ${expanded ? "Hide" : "Show"} tasks for ${m.title}` : `Add tasks to ${m.title}`}>
              {tasks.length ? (
                <><span className="mini-bar" aria-hidden="true"><i style={{ width: `${(doneCount / tasks.length) * 100}%` }} /></span>{doneCount}/{tasks.length}</>
              ) : "+ tasks"}
              <span className="chev" aria-hidden="true">▸</span>
            </button>
            <span className={`mono ms-date${!done && isOverdue(m.dueDate) ? " text-danger" : " muted"}`}>{formatDate(m.dueDate)}</span>
          </span>
          <span className="ms-ctl">
            <button ref={editBtn} type="button" className="icon-btn" aria-label={`Edit ${m.title}`} onClick={() => setEditing(true)}>✎</button>
            <button type="button" className="icon-btn move-btn" aria-label={`Move ${m.title} up`} disabled={first} onClick={onUp}>↑</button>
            <button type="button" className="icon-btn move-btn" aria-label={`Move ${m.title} down`} disabled={last} onClick={onDown}>↓</button>
            <button type="button" className="icon-btn" aria-label={`Delete ${m.title}`} onClick={onDelete}>×</button>
          </span>
        </>
      )}
      {expanded && (
        <div className="ms-tasks" id={`tasks-${m.id}`}>
          <TaskList milestone={m} tasks={tasks} />
        </div>
      )}
    </li>
  );
}

function AddMilestone({ projectId }: { projectId: number }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addMilestone(projectId, title, due);
      setTitle(""); setDue(""); setError("");
      document.getElementById("ms-new-title")?.focus();
    } catch (ex) {
      if (ex instanceof ValidationError) setError(Object.values(ex.errors)[0]);
      else toast.error(ex);
    }
  };
  return (
    <form className="add-row" onSubmit={submit} noValidate>
      <input id="ms-new-title" className="input" placeholder="New milestone" aria-label="New milestone title" value={title}
        aria-invalid={!!error || undefined} aria-describedby={error ? "ms-new-err" : undefined} onChange={(e) => { setTitle(e.target.value); setError(""); }} />
      <input className="input" type="date" aria-label="New milestone due date" value={due} onChange={(e) => setDue(e.target.value)} />
      <button type="submit" className="btn">Add</button>
      {error && <span className="field-error add-row-err" id="ms-new-err">{error}</span>}
    </form>
  );
}
