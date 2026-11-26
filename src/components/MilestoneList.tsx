import { useEffect, useRef, useState } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { addMilestone, deleteMilestone, reorderMilestones, restoreMilestone, updateMilestone } from "../db/repo";
import { formatDate, isOverdue } from "../lib/format";
import { ValidationError } from "../lib/validate";
import type { Milestone } from "../types";
import { useToast } from "./Toast";

export function MilestoneList({ projectId, milestones }: { projectId: number; milestones: Milestone[] }) {
  const toast = useToast();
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
      if (removed) toast.show(`Deleted "${removed.title}"`, { undo: () => restoreMilestone(removed) });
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

function MilestoneRow({ m, isCurrent, first, last, onUp, onDown, onDelete }: {
  m: Milestone; isCurrent: boolean; first: boolean; last: boolean; onUp: () => void; onDown: () => void; onDelete: () => void;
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
  const toggle = async (done: boolean) => {
    setOptimisticDone(done);
    try { await updateMilestone(m.id!, { done }); } catch (e) { toast.error(e); } finally { setOptimisticDone(null); }
  };
  const done = optimisticDone ?? m.done;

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
          <span className={`mono ms-date${!done && isOverdue(m.dueDate) ? " text-danger" : " muted"}`}>{formatDate(m.dueDate)}</span>
          <span className="ms-ctl">
            <button ref={editBtn} type="button" className="icon-btn" aria-label={`Edit ${m.title}`} onClick={() => setEditing(true)}>✎</button>
            <button type="button" className="icon-btn" aria-label={`Move ${m.title} up`} disabled={first} onClick={onUp}>↑</button>
            <button type="button" className="icon-btn" aria-label={`Move ${m.title} down`} disabled={last} onClick={onDown}>↓</button>
            <button type="button" className="icon-btn" aria-label={`Delete ${m.title}`} onClick={onDelete}>×</button>
          </span>
        </>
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
