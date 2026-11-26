import { useState } from "react";
import { addLog } from "../db/repo";
import { todayIso } from "../lib/format";
import { ValidationError } from "../lib/validate";
import { useToast } from "./Toast";

export function LogComposer({ projectId }: { projectId: number }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await addLog(projectId, note, date);
      setNote(""); setError(""); setDate(todayIso());
      toast.show("Entry added");
    } catch (e) {
      if (e instanceof ValidationError) setError(Object.values(e.errors)[0]);
      else toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      <textarea
        id="log-note"
        className="input textarea"
        rows={3}
        placeholder="What happened? e.g. Gateway rebooted, tags back online."
        aria-label="New log entry"
        aria-invalid={!!error || undefined}
        aria-describedby={error ? "log-err" : undefined}
        value={note}
        onChange={(e) => { setNote(e.target.value); setError(""); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }}
      />
      {error && <span className="field-error" id="log-err">{error}</span>}
      <div className="composer-foot">
        <input className="input date" type="date" aria-label="Entry date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="submit" className="btn" disabled={saving}>Add entry</button>
        <span className="kbd">Ctrl/⌘ + Enter</span>
      </div>
    </form>
  );
}
