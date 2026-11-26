import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type KeyboardCoordinateGetter } from "@dnd-kit/core";
import { db } from "../db/db";
import { StatusPill } from "../components/StatusPill";
import { TagList } from "../components/TagList";
import { useStatusChange } from "../components/useStatusChange";
import { byDueDate, formatDate, isProjectOverdue } from "../lib/format";
import { STATUSES, STATUS_LABEL, type Project, type Status } from "../types";

/** Keyboard drag: ← → jump to the previous / next column instead of nudging a few pixels. */
const columnJump: KeyboardCoordinateGetter = (event, { context: { active, over, droppableRects, collisionRect } }) => {
  const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
  if (!step || !collisionRect) return undefined;
  event.preventDefault();
  const from = (over?.id ?? active?.data.current?.status) as Status | undefined;
  const i = from ? STATUSES.indexOf(from) : -1;
  const target = STATUSES[Math.min(STATUSES.length - 1, Math.max(0, i + step))];
  const rect = droppableRects.get(target);
  if (!rect) return undefined;
  return { x: rect.left + rect.width / 2 - collisionRect.width / 2, y: rect.top + 48 };
};

export default function Board() {
  const projects = useLiveQuery(() => db.projects.toArray().then((ps) => ps.sort(byDueDate)));
  const status = useStatusChange();
  const [activeId, setActiveId] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnJump }),
  );
  if (!projects) return null;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    const p = projects.find((x) => x.id === active.id);
    if (p && over && over.id !== p.status) void status.change(p, over.id as Status);
  };
  const active = projects.find((p) => p.id === activeId);

  return (
    <>
      <header className="page-head">
        <h1>Status board</h1>
        <span className="muted">Drag a card, use its "Move to" menu, or focus it and press Space, ← →, Space</span>
      </header>
      <DndContext sensors={sensors} onDragStart={(e) => setActiveId(e.active.id as number)} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}
        accessibility={{ announcements: {
          onDragStart: ({ active }) => `Picked up ${projects.find((p) => p.id === active.id)?.title ?? "project"}.`,
          onDragOver: ({ over }) => (over ? `Over ${STATUS_LABEL[over.id as Status]}.` : "Not over a column."),
          onDragEnd: ({ over }) => (over ? `Dropped in ${STATUS_LABEL[over.id as Status]}.` : "Dropped outside the board."),
          onDragCancel: () => "Move cancelled.",
        } }}>
        <div className="board">
          {STATUSES.map((s) => (
            <Column key={s} status={s} items={projects.filter((p) => p.status === s)} onMove={(p, to) => void status.change(p, to)} />
          ))}
        </div>
        <DragOverlay>{active ? <div className="card is-overlay"><CardBody p={active} /></div> : null}</DragOverlay>
      </DndContext>
      {status.dialog}
    </>
  );
}

function Column({ status, items, onMove }: { status: Status; items: Project[]; onMove: (p: Project, to: Status) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section ref={setNodeRef} className={`column${isOver ? " is-over" : ""}`} aria-label={STATUS_LABEL[status]}>
      <div className="column-head"><StatusPill status={status} /><span className="num">{items.length}</span></div>
      {items.map((p) => <Card key={p.id} p={p} onMove={onMove} />)}
      {items.length === 0 && <p className="column-empty">Drop a card here</p>}
    </section>
  );
}

function Card({ p, onMove }: { p: Project; onMove: (p: Project, to: Status) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: p.id!, data: { status: p.status } });
  // The card is its own activator, so Enter/Space on the title link or menu inside it don't start a drag.
  const ref = (el: HTMLElement | null) => { setNodeRef(el); setActivatorNodeRef(el); };
  return (
    <article ref={ref} className={`card${isDragging ? " is-dragging" : ""}`} {...listeners} {...attributes} aria-roledescription="draggable project" aria-label={p.title}>
      <CardBody p={p} link />
      <div className="card-foot" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <select className="move-select" aria-label={`Move ${p.title} to`} value="" onChange={(e) => e.target.value && onMove(p, e.target.value as Status)}>
          <option value="">Move to…</option>
          {STATUSES.filter((s) => s !== p.status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
    </article>
  );
}

function CardBody({ p, link }: { p: Project; link?: boolean }) {
  return (
    <div className="card-body">
      <small className="mono muted">{p.code}</small>
      {link ? <Link to={`/projects/${p.id}`} className="card-title" onMouseDown={(e) => e.stopPropagation()}>{p.title}</Link> : <b className="card-title">{p.title}</b>}
      <TagList tags={p.techTags} />
      <small className={isProjectOverdue(p) ? "text-danger" : "muted"}>{p.type} · due {formatDate(p.dueDate)}</small>
    </div>
  );
}
