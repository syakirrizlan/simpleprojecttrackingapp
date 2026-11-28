import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { createNote, deleteNote, restoreNote, updateNote } from "../db/repo";
import { renderMarkdown } from "../lib/markdown";
import type { Note } from "../types";
import { useToast } from "./Toast";

type Mode = "write" | "split" | "preview";
const MODES: Mode[] = ["write", "split", "preview"];
const SAVE_DELAY = 600;

/**
 * Crash-safe draft: localStorage writes are synchronous, so the latest keystrokes survive a reload or
 * a killed tab even when the IndexedDB autosave had no time to finish. Cleared once the save lands.
 */
/** `at` is when the draft was written; a save after that time makes the draft stale. */
type Draft = { title: string; body: string; at: number };
const draftKey = (id: number) => `note-draft:${id}`;
const readDraft = (id: number): Draft | null => {
  try { const v = localStorage.getItem(draftKey(id)); return v ? (JSON.parse(v) as Draft) : null; } catch { return null; }
};
const writeDraft = (id: number, d: Draft) => { try { localStorage.setItem(draftKey(id), JSON.stringify(d)); } catch { /* storage full or blocked */ } };
const clearDraft = (id: number) => { try { localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } };

const fmtEdited = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

/** Notes tab on a project page (default export so it can be lazy-loaded with the Markdown libraries). */
export default function NotesTab({ projectId, noteId, onSelect }: { projectId: number; noteId: number | null; onSelect: (id: number | null) => void }) {
  const toast = useToast();
  const notes = useLiveQuery(() => db.notes.where("projectId").equals(projectId).toArray().then((ns) => ns.sort((a, b) => b.updatedAt - a.updatedAt)), [projectId]);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>(() => {
    try { return (localStorage.getItem("notes.mode") as Mode) || (matchMedia("(max-width: 900px)").matches ? "preview" : "split"); } catch { return "split"; }
  });
  const chooseMode = (m: Mode) => { setMode(m); try { localStorage.setItem("notes.mode", m); } catch { /* private mode */ } };

  // A note we just created may not be in the live list yet; wait for it instead of falling back.
  const [justCreated, setJustCreated] = useState<number | null>(null);
  const waiting = justCreated !== null && noteId === justCreated && !notes?.some((n) => n.id === justCreated);
  useEffect(() => {
    if (justCreated !== null && notes?.some((n) => n.id === justCreated)) setJustCreated(null);
  }, [notes, justCreated]);

  // Keep a note selected: the requested one, else the most recently edited.
  const selected = waiting ? undefined : notes?.find((n) => n.id === noteId) ?? notes?.[0];
  useEffect(() => {
    if (!waiting && notes && selected && selected.id !== noteId) onSelect(selected.id!);
  }, [waiting, notes, selected, noteId, onSelect]);

  if (!notes || waiting) return null;
  const q = query.trim().toLowerCase();
  const shown = q ? notes.filter((n) => (n.title + "\n" + n.body).toLowerCase().includes(q)) : notes;

  const add = async () => {
    try {
      const id = await createNote(projectId, "Untitled note", "");
      setJustCreated(id);
      onSelect(id);
      chooseMode(mode === "preview" ? "write" : mode);
      // Focus the new note's title once its editor has mounted.
      const focusTitle = (tries = 20) => {
        const el = document.querySelector<HTMLInputElement>(`[data-note-id="${id}"] #note-title`);
        if (el) el.select();
        else if (tries > 0) requestAnimationFrame(() => focusTitle(tries - 1));
      };
      requestAnimationFrame(() => focusTitle());
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="notes">
      <aside className="note-side">
        <input id="note-search" type="search" className="input" placeholder="Search notes" aria-label="Search this project's notes"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <nav className="note-list" aria-label="Notes">
          {shown.map((n) => (
            <button key={n.id} type="button" className="note-item" aria-current={n.id === selected?.id ? "true" : undefined} onClick={() => onSelect(n.id!)}>
              <b>{n.title || "Untitled note"}</b>
              <small>edited {fmtEdited(n.updatedAt)}{q && n.body.toLowerCase().includes(q) ? " · text match" : ""}</small>
            </button>
          ))}
          {notes.length > 0 && shown.length === 0 && <p className="muted note-empty">No notes match "{query}".</p>}
        </nav>
        <button type="button" className="btn ghost sm" onClick={add}>+ New note</button>
      </aside>

      {selected ? (
        <NoteEditor key={selected.id} note={selected} mode={mode} onMode={chooseMode}
          onDeleted={() => onSelect(notes.find((n) => n.id !== selected.id)?.id ?? null)} />
      ) : (
        <div className="note-pane note-blank">
          <b>No notes yet</b>
          <p className="muted">Keep IP plans, tag lists, wiring and config snippets here. Notes support Markdown: tables, code blocks and checklists.</p>
          <button type="button" className="btn" onClick={add}>+ New note</button>
        </div>
      )}
    </div>
  );
}

function NoteEditor({ note, mode, onMode, onDeleted }: { note: Note; mode: Mode; onMode: (m: Mode) => void; onDeleted: () => void }) {
  const toast = useToast();
  // Restore an unsaved draft from a previous session, but only if the note hasn't changed since it was taken.
  const [initial] = useState(() => {
    const d = readDraft(note.id!);
    if (d && d.at >= note.updatedAt && (d.title !== note.title || d.body !== note.body)) return { title: d.title, body: d.body, restored: true };
    if (d) clearDraft(note.id!);
    return { title: note.title, body: note.body, restored: false };
  });
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [status, setStatus] = useState<"saved" | "saving" | "error">(initial.restored ? "saving" : "saved");
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ title, body });
  latest.current = { title, body };
  const saved = useRef({ title: note.title, body: note.body });

  const toastRef = useRef(toast);
  toastRef.current = toast;

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const { title: t, body: b } = latest.current;
    if (t === saved.current.title && b === saved.current.body) return;
    setStatus("saving");
    try {
      await updateNote(note.id!, { title: t.trim() ? t : "Untitled note", body: b });
      saved.current = { title: t, body: b };
      if (latest.current.title === t && latest.current.body === b) clearDraft(note.id!);
      // Only claim "Saved" if nothing was typed while this write was running.
      const now = latest.current;
      setStatus(now.title === t && now.body === b ? "saved" : "saving");
    } catch (e) {
      // Stay "Not saved" until the next edit or blur tries again; never retry in a loop.
      setStatus("error");
      toastRef.current.error(e);
    }
  }, [note.id]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const schedule = () => {
    writeDraft(note.id!, { ...latest.current, at: Date.now() });
    setStatus("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flushRef.current(), SAVE_DELAY);
  };

  // A restored draft is saved straight away.
  useEffect(() => {
    if (initial.restored) {
      void flushRef.current();
      toastRef.current.show("Restored unsaved changes to this note");
    }
  }, [initial.restored]);

  // Save on leaving the page, hiding the app, or switching notes (unmount). Registered once.
  useEffect(() => {
    const save = () => void flushRef.current();
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, []);

  const html = useMemo(() => (mode === "write" ? "" : renderMarkdown(body)), [body, mode]);

  const remove = async () => {
    window.clearTimeout(timer.current);
    try {
      await flush();
      const removed = await deleteNote(note.id!);
      clearDraft(note.id!);
      if (!removed) return;
      onDeleted();
      toast.show(`Deleted "${removed.title}"`, { undo: () => restoreNote(removed) });
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <section className="note-pane" data-note-id={note.id} aria-label={`Note: ${title || "Untitled note"}`}>
      <div className="note-bar">
        <input id="note-title" className="input note-title" value={title} aria-label="Note title" maxLength={120}
          onChange={(e) => { setTitle(e.target.value); latest.current = { ...latest.current, title: e.target.value }; schedule(); }} onBlur={() => void flush()} />
        <span className={`note-status${status === "error" ? " text-danger" : ""}`} role="status">
          {status === "saving" ? "Saving…" : status === "error" ? "Not saved" : "Saved"}
        </span>
        <div className="seg" role="group" aria-label="View">
          {MODES.map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>
          ))}
        </div>
        <button type="button" className="icon-btn" aria-label={`Delete note ${title || "Untitled note"}`} onClick={remove}>×</button>
      </div>
      <div className={`note-body mode-${mode}`}>
        {mode !== "preview" && (
          <textarea className="note-src" aria-label="Note text (Markdown)" value={body} spellCheck
            placeholder={"# Heading\n\nWrite in Markdown: **bold**, `code`, tables, - [ ] checklists…"}
            onChange={(e) => { setBody(e.target.value); latest.current = { ...latest.current, body: e.target.value }; schedule(); }} onBlur={() => void flush()} />
        )}
        {mode !== "write" && (
          body.trim()
            ? <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
            : <div className="md muted">Nothing to preview yet.</div>
        )}
      </div>
    </section>
  );
}
