import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useSearchParams } from "react-router-dom";
import { db } from "../db/db";
import { formatDate } from "../lib/format";
import { useToday } from "../lib/useToday";
import { buildTimeline, clampOffset, edgeHint, timelineWindow, WINDOWS, type Show, type TimelineRow, type WindowMonths } from "../lib/timeline";
import { STATUS_LABEL } from "../types";
import { StatusPill } from "../components/StatusPill";
import { EmptyState } from "../components/EmptyState";

const MONTH_PX: Record<WindowMonths, number> = { 3: 220, 6: 128, 12: 76 };

function describe(r: TimelineRow): string {
  const p = r.project;
  const dates = r.kind === "range" ? `${formatDate(p.startDate)} → ${formatDate(p.dueDate)}`
    : r.kind === "noDue" ? `started ${formatDate(p.startDate)}, no due date`
    : `due ${formatDate(p.dueDate)}, no start date`;
  return `${p.code} · ${p.title} · ${dates} · ${STATUS_LABEL[p.status]} · ${p.progress}%`;
}

export default function Timeline() {
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const monthsParam = Number(params.get("months"));
  const months: WindowMonths = (WINDOWS as readonly number[]).includes(monthsParam) ? (monthsParam as WindowMonths) : 6;
  const offset = clampOffset(Number(params.get("offset") ?? 0));
  const show: Show = params.get("show") === "all" ? "all" : "open";
  const set = (patch: Record<string, string | number | null>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || (k === "months" && v === 6) || (k === "offset" && v === 0) || (k === "show" && v === "open")) next.delete(k);
      else next.set(k, String(v));
    }
    return next;
  }, { replace: true });

  const data = useLiveQuery(async () => ({ projects: await db.projects.toArray(), milestones: await db.milestones.toArray() }));
  const win = useMemo(() => timelineWindow(today, months, offset), [today, months, offset]);
  const tl = useMemo(() => (data ? buildTimeline(data.projects, data.milestones, win, today, show) : null), [data, win, today, show]);
  const [hover, setHover] = useState<TimelineRow | null>(null);
  const [focused, setFocused] = useState<TimelineRow | null>(null);
  const focus = hover ?? focused;
  const scroller = useRef<HTMLDivElement>(null);
  const trackPx = months * MONTH_PX[months];

  // Bring today into view on phones, where the chart is wider than the screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || tl?.todayPct == null) return;
    const label = parseFloat(getComputedStyle(el).getPropertyValue("--label")) || 0;
    const track = el.querySelector(".tl-row .tl-track")?.getBoundingClientRect().width ?? trackPx;
    const x = label + (tl.todayPct / 100) * track;
    if (x > el.clientWidth - 40) el.scrollLeft = x - label - (el.clientWidth - label) / 3;
  }, [tl?.todayPct, trackPx, tl && tl.rows.length > 0]);

  if (!data || !tl) return null;
  const totalDays = win.months.reduce((a, m) => a + m.days, 0);
  const rangeLabel = `${win.months[0].label} ${win.months[0].year} – ${win.months.at(-1)!.label} ${win.months.at(-1)!.year}`;

  return (
    <>
      <header className="page-head">
        <h1>Timeline</h1>
        <div className="row-gap">
          <div className="seg" role="group" aria-label="Window length">
            {WINDOWS.map((m) => (
              <button key={m} type="button" aria-pressed={months === m} onClick={() => set({ months: m, offset: 0 })}>{m} months</button>
            ))}
          </div>
        </div>
      </header>

      <div className="tl-controls">
        <div className="row-gap">
          <button type="button" className="btn ghost sm" aria-label="Earlier" onClick={() => set({ offset: clampOffset(offset - 1) })}>‹</button>
          <button type="button" className="btn ghost sm" disabled={offset === 0} onClick={() => set({ offset: 0 })}>Today</button>
          <button type="button" className="btn ghost sm" aria-label="Later" onClick={() => set({ offset: clampOffset(offset + 1) })}>›</button>
          <span className="tl-range" aria-live="polite">{rangeLabel}</span>
        </div>
        <div className="chips" role="group" aria-label="Which projects">
          <button type="button" className="chip" aria-pressed={show === "open"} onClick={() => set({ show: "open" })}>Open projects</button>
          <button type="button" className="chip" aria-pressed={show === "all"} onClick={() => set({ show: "all" })}>All</button>
        </div>
      </div>

      <div className="tl-legend" aria-hidden="true">
        {(["lead", "proposal", "active", "onHold", "completed"] as const).map((s) => <span key={s}><i className={`fill-${s}`} />{STATUS_LABEL[s]}</span>)}
        <span><i className="lg-progress" />done so far</span>
        <span><b className="lg-ms" />milestone</span>
        <span><b className="lg-ms done" />done</span>
        <span><i className="lg-today" />today</span>
      </div>

      {tl.rows.length === 0 && tl.undated.length === 0 ? (
        <EmptyState title={show === "open" ? "No open projects" : "No projects yet"}>
          {show === "open" ? "Switch to All to include completed projects." : "Create a project and give it start and due dates to see it here."}
        </EmptyState>
      ) : (
        <>
          <div className="tl" ref={scroller} onMouseLeave={() => setHover(null)}>
            <div className="tl-inner" style={{ width: `calc(var(--label) + ${trackPx}px)` }}>
              <div className="tl-head" aria-hidden="true">
                <div className="tl-label-cell">Project</div>
                <div className="tl-track">
                  {win.months.map((m, i) => (
                    <div key={m.start} className="tl-month" style={{ width: `${(m.days / totalDays) * 100}%` }}>
                      {m.label}{i === 0 || m.label === "Jan" ? ` ${m.year}` : ""}
                    </div>
                  ))}
                </div>
              </div>

              <ul className="tl-rows" aria-label={`Projects, ${rangeLabel}`}>
                {tl.rows.map((r) => <Row key={r.project.id} r={r} totalDays={totalDays} months={win.months} today={today} onHover={setHover} onFocus={setFocused} />)}
              </ul>

              {tl.todayPct != null && (
                <div className="tl-overlay" aria-hidden="true">
                  <div className="tl-today" style={{ left: `${tl.todayPct}%` }}><span>today</span></div>
                </div>
              )}
            </div>
          </div>
          <p className="tl-detail" aria-hidden="true">{focus ? describe(focus) : "Hover or tab to a bar for details. Click to open the project."}</p>
        </>
      )}

      {tl.undated.length > 0 && (
        <section className="panel">
          <h2>Not on the timeline</h2>
          <p className="muted">These projects have no start or due date yet. Add dates in Edit to place them.</p>
          <ul className="tl-undated">
            {tl.undated.map((p) => (
              <li key={p.id}><Link to={`/projects/${p.id}`}>{p.title}</Link> <span className="mono muted">{p.code}</span> <StatusPill status={p.status} /></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Row({ r, totalDays, months, today, onHover, onFocus }: {
  r: TimelineRow; totalDays: number; months: { start: string; days: number }[]; today: string;
  onHover: (r: TimelineRow | null) => void; onFocus: (r: TimelineRow | null) => void;
}) {
  const p = r.project;
  const label = describe(r);
  const hint = edgeHint(r, formatDate, today);
  const events = { onMouseEnter: () => onHover(r), onMouseLeave: () => onHover(null), onFocus: () => onFocus(r), onBlur: () => onFocus(null) };
  return (
    <li className="tl-row">
      <div className="tl-label-cell">
        {/* The bar is the keyboard stop; when no bar is visible the name takes its place. */}
        <Link to={`/projects/${p.id}`} className="tl-title" tabIndex={r.visible ? -1 : 0} aria-label={r.visible ? undefined : `${p.title}, ${hint ?? ""}`}>{p.title}</Link>
        <span className="mono muted">{p.code}</span>
      </div>
      <div className="tl-track">
        {months.map((m) => <span key={m.start} className="tl-grid" style={{ width: `${(m.days / totalDays) * 100}%` }} aria-hidden="true" />)}
        {hint && <span className={`tl-edge ${r.side === "before" ? "at-start" : "at-end"}`}>{hint}</span>}
        {r.visible && r.kind !== "dueOnly" && (
          <Link to={`/projects/${p.id}`} aria-label={label}
            className={`tl-bar s-${p.status}${r.kind === "noDue" ? " open-ended" : ""}${r.clippedStart ? " cut-start" : ""}${r.clippedEnd ? " cut-end" : ""}`}
            style={{ left: `${r.left}%`, width: `max(${r.width}%, 6px)` }}
            {...events}>
            <span className="tl-progress" style={{ width: `${p.progress}%` }} />
            <span className="tl-bar-text">{p.code}</span>
          </Link>
        )}
        {r.visible && r.kind === "dueOnly" && (
          <Link to={`/projects/${p.id}`} aria-label={label} className={`tl-due s-${p.status}`} style={{ left: `${r.left}%` }}
            {...events}>
            <span aria-hidden="true">⚑</span>
          </Link>
        )}
        {r.milestones.map(({ m, at, overdue }) => (
          <span key={m.id} className={`tl-ms${m.done ? " done" : ""}${overdue ? " overdue" : ""}`} style={{ left: `${at}%` }}
            title={`${m.title} · ${formatDate(m.dueDate)}${m.done ? " · done" : overdue ? " · overdue" : ""}`} aria-hidden="true" />
        ))}
      </div>
    </li>
  );
}
