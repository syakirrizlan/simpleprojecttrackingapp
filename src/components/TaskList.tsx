import { useEffect, useRef, useState } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { addTask, deleteTask, reorderTasks, restoreTask, updateTask, type TaskResult } from "../db/repo";
import { ValidationError } from "../lib/validate";
import type { Milestone, Task } from "../types";
import { useToast } from "./Toast";

/** Checklist under one milestone (Phase 2a). Ticking the last open task ticks the milestone (D1). */
export function TaskList({ milestone, tasks }: { milestone: Milestone; tasks: Task[] }) {
  const toast = useToast();
  const [pending, setPending] = useState<number[] | null>(null);
  const byId = new Map(tasks.map((t) => [t.id!, t]));
  const dbIds = tasks.map((t) => t.id!);
  const pendingValid = !!pending && pending.length === dbIds.length && pending.every((id) => byId.has(id));
  const ids = pendingValid ? pending! : dbIds;
  const dbKey = dbIds.join(",");
  useEffect(() => {
    if (pending && (!pendingValid || pending.join(",") === dbKey)) setPending(null);
  }, [dbKey, pending, pendingValid]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const save = async (next: number[]) => {
    setPending(next);
    try { await reorderTasks(milestone.id!, next); } catch (e) { setPending(null); toast.error(e); }
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    void save(arrayMove(ids, ids.indexOf(active.id as number), ids.indexOf(over.id as number)));
  };

  /** Tell the user when a task change ticked or reopened the milestone. */
  const announce = (r: TaskResult, undo?: () => Promise<unknown>) => {
    if (!r.milestoneChanged) return;
    toast.show(r.milestoneDone ? `All tasks done: "${milestone.title}" ticked` : `"${milestone.title}" reopened`, undo ? { undo: async () => { await undo(); } } : undefined);
  };
  const remove = async (t: Task) => {
    try {
      const removed = await deleteTask(t.id!);
      if (!removed) return;
      const undo = () => restoreTask(removed);
      const extra = removed.milestoneChanged && removed.milestoneDone ? ` All tasks done: "${milestone.title}" ticked.` : "";
      toast.show(`Deleted "${removed.title}".${extra}`, { undo });
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="task-wrap">
      {ids.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ul className="task-list" aria-label={`Tasks for ${milestone.title}`}>
              {ids.map((id, i) => (
                <TaskRow key={id} t={byId.get(id)!} first={i === 0} last={i === ids.length - 1}
                  onMove={(d) => void save(arrayMove(ids, i, i + d))} onDelete={() => remove(byId.get(id)!)} announce={announce} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <AddTask milestone={milestone} />
    </div>
  );
}

function TaskRow({ t, first, last, onMove, onDelete, announce }: {
  t: Task; first: boolean; last: boolean; onMove: (delta: number) => void; onDelete: () => void;
  announce: (r: TaskResult, undo?: () => Promise<unknown>) => void;
}) {
  const toast = useToast();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: t.id! });
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const editBtn = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editBtn.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  // Keep the optimistic tick until the live query shows it, so the box never flips back for a frame.
  useEffect(() => {
    if (optimistic !== null && t.done === optimistic) setOptimistic(null);
  }, [t.done, optimistic]);
  const done = optimistic ?? t.done;

  const toggle = async (next: boolean) => {
    setOptimistic(next);
    try {
      const r = await updateTask(t.id!, { done: next });
      announce(r, () => updateTask(t.id!, { done: !next }));
    } catch (e) {
      setOptimistic(null);
      toast.error(e);
    }
  };
  const saveTitle = async () => {
    try { await updateTask(t.id!, { title }); setEditing(false); } catch (e) { toast.error(e); }
  };
  const cancel = () => { setEditing(false); setTitle(t.title); };

  return (
    <li ref={setNodeRef} className={`task${done ? " done" : ""}${isDragging ? " dragging" : ""}`} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" className="grip" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Reorder ${t.title}`}>⋮⋮</button>
      <input type="checkbox" id={`task-${t.id}`} checked={done} onChange={(e) => toggle(e.target.checked)} />
      {editing ? (
        <form className="task-edit" onSubmit={(e) => { e.preventDefault(); void saveTitle(); }}>
          <input className="input" aria-label="Task title" value={title} autoFocus onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); cancel(); } }} />
          <button type="submit" className="btn sm">Save</button>
          <button type="button" className="btn ghost sm" onClick={cancel}>Cancel</button>
        </form>
      ) : (
        <>
          <label htmlFor={`task-${t.id}`} className="task-title">{t.title}</label>
          <span className="ms-ctl">
            <button ref={editBtn} type="button" className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => setEditing(true)}>✎</button>
            <button type="button" className="icon-btn move-btn" aria-label={`Move ${t.title} up`} disabled={first} onClick={() => onMove(-1)}>↑</button>
            <button type="button" className="icon-btn move-btn" aria-label={`Move ${t.title} down`} disabled={last} onClick={() => onMove(1)}>↓</button>
            <button type="button" className="icon-btn" aria-label={`Delete ${t.title}`} onClick={onDelete}>×</button>
          </span>
        </>
      )}
    </li>
  );
}

function AddTask({ milestone }: { milestone: Milestone }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const inputId = `task-new-${milestone.id}`;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const wasDone = milestone.done;
    try {
      await addTask(milestone.id!, title);
      setTitle(""); setError("");
      if (wasDone) toast.show(`"${milestone.title}" reopened: it has an open task`);
      document.getElementById(inputId)?.focus();
    } catch (ex) {
      if (ex instanceof ValidationError) setError(Object.values(ex.errors)[0]);
      else toast.error(ex);
    }
  };
  return (
    <form className="task-add" onSubmit={submit} noValidate>
      <input id={inputId} className="input" placeholder="Add a task" aria-label={`New task for ${milestone.title}`} value={title}
        aria-invalid={!!error || undefined} aria-describedby={error ? `${inputId}-err` : undefined}
        onChange={(e) => { setTitle(e.target.value); setError(""); }} />
      <button type="submit" className="btn ghost sm">Add</button>
      {error && <span className="field-error" id={`${inputId}-err`}>{error}</span>}
    </form>
  );
}
