import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { clearSamples } from "../db/seed";
import { exportCsv, exportJson, importBackup } from "../lib/exportData";
import { StatusPill } from "../components/StatusPill";
import { STATUSES } from "../types";

type Msg = { tone: "ok" | "error"; text: string } | null;

export default function Settings() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirmImport, setConfirmImport] = useState<File | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!confirmImport) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setConfirmImport(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmImport]);
  const info = useLiveQuery(async () => ({
    total: await db.projects.count(),
    samples: await db.projects.filter((p) => p.sample === true).count(),
    lastBackupAt: (await db.meta.get("lastBackupAt"))?.value as string | undefined,
  }));

  const run = async (fn: () => Promise<string>) => {
    try {
      setMsg({ tone: "ok", text: await fn() });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    }
  };

  return (
    <>
      <header className="page-head"><h1>Settings</h1></header>

      <section className="panel">
        <h2>Your data</h2>
        <p className="muted">
          Projects are saved in this browser only. Export a JSON backup regularly, and before you clear browser data or switch devices.
        </p>
        <p className="muted">
          {info ? `${info.total} projects stored. ` : ""}
          Last backup: {info?.lastBackupAt ? new Date(info.lastBackupAt).toLocaleString("en-MY") : "never"}.
        </p>
        <div className="row-gap">
          <button type="button" className="btn" onClick={() => run(async () => { await exportJson(); return "Backup downloaded."; })}>Export JSON backup</button>
          <button type="button" className="btn ghost" onClick={() => run(async () => { await exportCsv(); return "CSV downloaded."; })}>Export CSV</button>
          <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>Import backup…</button>
          <input id="import-file" ref={fileRef} type="file" accept="application/json,.json" hidden
            onChange={(e) => { setConfirmImport(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        </div>
        {confirmImport && (
          <div className="confirm" role="alertdialog" aria-label="Confirm import">
            <p>Importing <b>{confirmImport.name}</b> replaces all {info?.total ?? 0} current projects. Continue?</p>
            <div className="row-gap">
              <button type="button" className="btn danger" onClick={() => { const f = confirmImport; setConfirmImport(null); run(async () => `Imported ${await importBackup(f)} projects.`); }}>Replace my data</button>
              <button ref={confirmRef} type="button" className="btn ghost" onClick={() => setConfirmImport(null)}>Cancel</button>
            </div>
          </div>
        )}
        {msg && <p className={msg.tone === "error" ? "text-danger" : "text-ok"} role="status">{msg.text}</p>}
      </section>

      {!!info?.samples && (
        <section className="panel">
          <h2>Sample data</h2>
          <p className="muted">{info.samples} example projects were added on first launch so you could see the app working.</p>
          <div><button type="button" className="btn ghost" onClick={() => run(async () => { await clearSamples(); return "Sample projects removed."; })}>Remove sample projects</button></div>
        </section>
      )}

      <section className="panel">
        <h2>Status stages</h2>
        <div className="row-gap">{STATUSES.map((s) => <StatusPill key={s} status={s} />)}</div>
      </section>

      <section className="panel">
        <h2>Cloud sync</h2>
        <p className="muted">Not enabled. Kept in view for a later phase.</p>
      </section>
    </>
  );
}
